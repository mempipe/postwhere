//! LinkedIn on a local port, answering as its documentation describes:
//!
//! - `POST /oauth/v2/accessToken`: an authorization code works once, for the
//!   app and redirect address it was issued to, and answers a 60-day token.
//! - `GET /v2/userinfo`: the token's person.
//! - `GET /rest/organizationAcls`: the person's roles on pages.
//! - `GET /rest/organizations/{id}`: one page, for its administrators alone. An
//!   app that LinkedIn has just approved may not ask for several at once.
//! - `POST /rest/posts`: posts, and names the post in a header.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::extract::{Form, Path, RawQuery, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use postwhere_api::credentials::Credentials;
use postwhere_api::ids::new_id;
use postwhere_api::linkedin::{LinkedIn, LinkedInApp};
use reqwest::Url;
use serde_json::{Value, json};
use sqlx::PgPool;

const SECRET: &str = "app-secret";

/// Seconds a token lasts: 60 days.
pub const LASTS: i64 = 5_184_000;

pub const PERSON: &str = "urn:li:person:stan-1";
pub const ACME: &str = "urn:li:organization:1001";

pub struct FakeLinkedIn {
    pub url: Url,
    state: Arc<Mutex<Fake>>,
}

#[derive(Default)]
struct Fake {
    codes: HashMap<String, Issued>,
    issued: usize,
    tokens: Vec<String>,
    name: String,
    /// Each page's id, name, and the person's role on it. LinkedIn finds no page
    /// without a name.
    pages: Vec<(&'static str, &'static str, &'static str)>,
    /// Pages whose names were asked for.
    named: Vec<String>,
    limited: bool,
    posts: Vec<Value>,
    answer: Answer,
}

struct Issued {
    client_id: String,
    redirect_uri: String,
}

#[derive(Clone, Default)]
enum Answer {
    #[default]
    Post,
    /// Posts, then holds the answer open, as a call whose answer is lost.
    PostThenHold,
    /// Answers this, and posts nothing.
    Respond(StatusCode, String),
}

impl FakeLinkedIn {
    pub async fn start() -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
        let state = Arc::new(Mutex::new(Fake {
            name: "Stan Example".to_owned(),
            pages: vec![
                ("1001", "Acme", "ADMINISTRATOR"),
                ("1002", "Beta", "CONTENT_ADMINISTRATOR"),
                ("1003", "Gamma", "ANALYST"),
            ],
            ..Fake::default()
        }));
        let app = Router::new()
            .route("/oauth/v2/accessToken", post(exchange))
            .route("/v2/userinfo", get(userinfo))
            .route("/rest/organizationAcls", get(roles))
            .route("/rest/organizations/{id}", get(organization))
            .route("/rest/posts", post(create_post))
            .with_state(state.clone());
        tokio::spawn(async move { axum::serve(listener, app).await });
        Self { url, state }
    }

    /// API's client for this fake, with an app for profiles and one for pages.
    pub fn client(&self) -> LinkedIn {
        let app = |id: &str| {
            Some(LinkedInApp {
                id: id.to_owned(),
                secret: SECRET.to_owned(),
            })
        };
        LinkedIn::local(&self.url, app("profiles-app"), app("pages-app"))
    }

    /// What LinkedIn's approval page does when the person approves. Answers the
    /// code and the `state` the redirect hands back.
    pub fn approve(&self, authorize_url: &str) -> (String, String) {
        let url = Url::parse(authorize_url).unwrap();
        assert_eq!(url.path(), "/oauth/v2/authorization");
        let query: HashMap<String, String> = url.query_pairs().into_owned().collect();
        assert_eq!(query["response_type"], "code");
        assert_eq!(
            query["scope"],
            match query["client_id"].as_str() {
                "profiles-app" => "openid profile w_member_social",
                "pages-app" => "rw_organization_admin w_organization_social",
                other => panic!("no app {other}"),
            }
        );
        let mut fake = self.state.lock().unwrap();
        fake.issued += 1;
        let code = format!("code-{}", fake.issued);
        fake.codes.insert(
            code.clone(),
            Issued {
                client_id: query["client_id"].clone(),
                redirect_uri: query["redirect_uri"].clone(),
            },
        );
        (code, query["state"].clone())
    }

    pub fn grant(&self) -> String {
        let mut fake = self.state.lock().unwrap();
        let token = format!("granted-{}", fake.tokens.len());
        fake.tokens.push(token.clone());
        token
    }

    pub fn revoke_all(&self) {
        self.state.lock().unwrap().tokens.clear();
    }

    pub fn rename(&self, name: &str) {
        self.state.lock().unwrap().name = name.to_owned();
    }

    pub fn set_pages(&self, pages: &[(&'static str, &'static str, &'static str)]) {
        self.state.lock().unwrap().pages = pages.to_vec();
    }

    /// The pages whose names were asked for since the last call.
    pub fn named(&self) -> Vec<String> {
        std::mem::take(&mut self.state.lock().unwrap().named)
    }

    /// Refuses the person's pages, as LinkedIn does past its daily limit.
    pub fn limit(&self) {
        self.state.lock().unwrap().limited = true;
    }

    pub fn posts(&self) -> Vec<Value> {
        self.state.lock().unwrap().posts.clone()
    }

    pub fn post_then_hold(&self) {
        self.state.lock().unwrap().answer = Answer::PostThenHold;
    }

    /// Answers every post with `status` and `body`, and posts nothing.
    pub fn respond(&self, status: StatusCode, body: &str) {
        self.state.lock().unwrap().answer = Answer::Respond(status, body.to_owned());
    }
}

/// Links `author` to the organization as an active channel, as connecting it
/// would, and answers the channel's id.
pub async fn link(
    db: &PgPool,
    organization_id: &str,
    fake: &FakeLinkedIn,
    author: &str,
    name: &str,
) -> String {
    let credentials = Credentials::from_hex(super::CREDENTIALS_KEY).unwrap();
    let channel_id = new_id("channel");
    sqlx::query(
        "INSERT INTO pipewhere.channel (id, organization_id, provider, handle, status)
         VALUES ($1, $2, $3, $4, 'active')",
    )
    .bind(&channel_id)
    .bind(organization_id)
    .bind(if author.contains(":person:") {
        "linkedin_profile"
    } else {
        "linkedin_page"
    })
    .bind(name)
    .execute(db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO pipewhere.linkedin_channel (channel_id, author, access_token, token_expires_at)
         VALUES ($1, $2, $3, now() + interval '60 days')",
    )
    .bind(&channel_id)
    .bind(author)
    .bind(credentials.seal(&channel_id, &fake.grant()))
    .execute(db)
    .await
    .unwrap();
    channel_id
}

fn error(status: StatusCode, message: &str) -> Response {
    let body = json!({ "message": message, "serviceErrorCode": 1, "status": status.as_u16() });
    (status, Json(body)).into_response()
}

fn allowed(fake: &Fake, headers: &HeaderMap) -> Result<(), Box<Response>> {
    let token = headers
        .get("authorization")
        .and_then(|value| value.to_str().ok()?.strip_prefix("Bearer "));
    if token.is_some_and(|token| fake.tokens.iter().any(|held| held == token)) {
        Ok(())
    } else {
        Err(Box::new(error(
            StatusCode::UNAUTHORIZED,
            "The token used in the request has been revoked by the user",
        )))
    }
}

/// The versioned API answers only a request that names its version.
fn versioned(headers: &HeaderMap) {
    let version = headers["linkedin-version"].to_str().unwrap();
    assert!(
        version.len() == 6 && version.parse::<u32>().is_ok(),
        "{version}"
    );
    assert_eq!(headers["x-restli-protocol-version"], "2.0.0");
}

async fn exchange(
    State(state): State<Arc<Mutex<Fake>>>,
    Form(form): Form<HashMap<String, String>>,
) -> Response {
    let mut fake = state.lock().unwrap();
    let valid = fake.codes.get(&form["code"]).is_some_and(|issued| {
        form["grant_type"] == "authorization_code"
            && form["client_id"] == issued.client_id
            && form["client_secret"] == SECRET
            && form["redirect_uri"] == issued.redirect_uri
    });
    if !valid {
        return error(StatusCode::BAD_REQUEST, "authorization code not found");
    }
    fake.codes.remove(&form["code"]);
    let token = form["code"].replace("code-", "token-");
    fake.tokens.push(token.clone());
    Json(json!({ "access_token": token, "expires_in": LASTS, "scope": "" })).into_response()
}

async fn userinfo(State(state): State<Arc<Mutex<Fake>>>, headers: HeaderMap) -> Response {
    let fake = state.lock().unwrap();
    if let Err(refused) = allowed(&fake, &headers) {
        return *refused;
    }
    Json(json!({ "sub": "stan-1", "name": fake.name })).into_response()
}

async fn roles(
    State(state): State<Arc<Mutex<Fake>>>,
    RawQuery(query): RawQuery,
    headers: HeaderMap,
) -> Response {
    versioned(&headers);
    let query = query.unwrap();
    assert!(query.contains("q=roleAssignee") && query.contains("state=APPROVED"));
    let fake = state.lock().unwrap();
    if let Err(refused) = allowed(&fake, &headers) {
        return *refused;
    }
    if fake.limited {
        return error(
            StatusCode::TOO_MANY_REQUESTS,
            "Resource level throttle DAY limit for calls to this resource is reached.",
        );
    }
    let elements: Vec<_> = fake
        .pages
        .iter()
        .map(|(id, _, role)| {
            json!({
                "role": role,
                "state": "APPROVED",
                "roleAssignee": PERSON,
                "organization": format!("urn:li:organization:{id}"),
            })
        })
        .collect();
    Json(json!({ "elements": elements })).into_response()
}

async fn organization(
    State(state): State<Arc<Mutex<Fake>>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    versioned(&headers);
    let mut fake = state.lock().unwrap();
    if let Err(refused) = allowed(&fake, &headers) {
        return *refused;
    }
    fake.named.push(id.clone());
    match fake.pages.iter().find(|page| page.0 == id) {
        Some((_, "", _)) => error(StatusCode::NOT_FOUND, "Could not find entity"),
        Some((_, name, "ADMINISTRATOR")) => {
            Json(json!({ "id": id.parse::<u64>().unwrap(), "localizedName": name })).into_response()
        }
        _ => error(
            StatusCode::FORBIDDEN,
            "Viewer is not authorized to access organization",
        ),
    }
}

async fn create_post(
    State(state): State<Arc<Mutex<Fake>>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    versioned(&headers);
    let (answer, urn) = {
        let mut fake = state.lock().unwrap();
        if let Err(refused) = allowed(&fake, &headers) {
            return *refused;
        }
        if let Answer::Respond(status, body) = &fake.answer {
            return (*status, body.clone()).into_response();
        }
        fake.posts.push(body);
        let urn = format!("urn:li:share:70{}", fake.posts.len());
        (fake.answer.clone(), urn)
    };
    if matches!(answer, Answer::PostThenHold) {
        std::future::pending::<()>().await;
    }
    (StatusCode::CREATED, [("x-restli-id", urn)]).into_response()
}
