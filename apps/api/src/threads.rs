//! Connecting a Threads account, per 00008 D3, D4 and D8. Publishing to it is in
//! [`publish`], and keeping its access in [`refresh`].

use std::num::NonZeroU32;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;

use crate::AppState;
use crate::access::OrgCaller;
use crate::channels::{Channel, read_channel};
use crate::error::{ApiError, ErrorBody, JsonBody};
use crate::ids::new_id;

mod publish;
mod refresh;

pub use publish::ThreadsAdapter;

const SCOPES: &str = "threads_basic,threads_content_publish";

/// The shortest a pasted token may still last, in seconds. Meta's other tools
/// issue tokens that last an hour.
const SHORTEST_TOKEN: i64 = 24 * 60 * 60;

/// The Meta app that operators approve when they connect a Threads account.
pub struct ThreadsApp {
    pub id: String,
    pub secret: String,
}

/// Calls Threads' API. Publishing needs only a channel's token, so Worker
/// holds no app.
pub struct Threads {
    http: reqwest::Client,
    authorize_url: Url,
    graph_url: Url,
    app: Option<ThreadsApp>,
}

impl Threads {
    pub fn meta(app: Option<ThreadsApp>) -> Self {
        Self::new(
            Url::parse("https://threads.com/oauth/authorize").expect("a URL"),
            Url::parse("https://graph.threads.com/").expect("a URL"),
            Duration::from_secs(5),
            app,
        )
    }

    /// A server on this machine that plays both Threads' approval page and its
    /// API, such as a test's fake.
    pub fn local(base: &Url, app: Option<ThreadsApp>) -> Self {
        Self::new(
            base.join("oauth/authorize")
                .expect("a path joins any http URL"),
            base.clone(),
            Duration::from_secs(1),
            app,
        )
    }

    // The limits are Mastodon's, per 00004 D10.
    fn new(
        authorize_url: Url,
        graph_url: Url,
        connect_limit: Duration,
        app: Option<ThreadsApp>,
    ) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .connect_timeout(connect_limit)
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .expect("the client builds"),
            authorize_url,
            graph_url,
            app,
        }
    }

    fn graph(&self, path: &str) -> Url {
        self.graph_url
            .join(path)
            .expect("a path joins any http URL")
    }

    async fn exchange(
        &self,
        app: &ThreadsApp,
        redirect_uri: &str,
        code: &str,
    ) -> Result<String, ThreadsError> {
        let response = self
            .http
            .post(self.graph("oauth/access_token"))
            .form(&[
                ("client_id", app.id.as_str()),
                ("client_secret", &app.secret),
                ("grant_type", "authorization_code"),
                ("redirect_uri", redirect_uri),
                ("code", code),
            ])
            .send()
            .await;
        let token: ShortToken = read("exchanging the code", response).await?;
        Ok(token.access_token)
    }

    /// Trades the hour-long token the code gave for one that lasts 60 days.
    async fn long_lived(&self, app: &ThreadsApp, token: &str) -> Result<LongToken, ThreadsError> {
        let response = self
            .http
            .get(self.graph("access_token"))
            .query(&[
                ("grant_type", "th_exchange_token"),
                ("client_secret", &app.secret),
                ("access_token", token),
            ])
            .send()
            .await;
        read("exchanging for a long-lived token", response).await
    }

    /// What Threads knows about a pasted token. The token asks about itself, so
    /// this needs no app.
    async fn inspect(&self, token: &str) -> Result<Inspected, ThreadsError> {
        let response = self
            .http
            .get(self.graph("v1.0/debug_token"))
            .query(&[("access_token", token), ("input_token", token)])
            .send()
            .await;
        let answer: Answered<Inspected> = read("inspecting the token", response).await?;
        Ok(answer.data)
    }

    /// Whether the redirect can connect an account. It needs an app, and Meta
    /// sends the browser back only to an HTTPS address that is not `localhost`.
    pub(crate) fn can_redirect(&self, web_url: &Url) -> bool {
        self.app.is_some() && web_url.scheme() == "https" && web_url.host_str() != Some("localhost")
    }

    async fn profile(&self, token: &str) -> Result<Profile, ThreadsError> {
        let response = self
            .http
            .get(self.graph("v1.0/me"))
            .query(&[("fields", "id,username")])
            .bearer_auth(token)
            .send()
            .await;
        read("reading the profile", response).await
    }
}

enum ThreadsError {
    /// Threads answered 4xx: it refused the code or the token.
    Refused,
    Unavailable(String),
}

impl From<ThreadsError> for ApiError {
    fn from(error: ThreadsError) -> Self {
        match error {
            ThreadsError::Refused => Self::AuthorizationRefused,
            ThreadsError::Unavailable(reason) => Self::InstanceUnavailable(reason),
        }
    }
}

// Some of these requests carry the app's secret or a token in the query, and
// reqwest's error text includes the URL, so it is dropped.
async fn read<T: serde::de::DeserializeOwned>(
    doing: &str,
    response: Result<reqwest::Response, reqwest::Error>,
) -> Result<T, ThreadsError> {
    let response = response.map_err(|error| {
        ThreadsError::Unavailable(format!("Threads, {doing}: {}", error.without_url()))
    })?;
    let status = response.status();
    if status.is_client_error() {
        return Err(ThreadsError::Refused);
    }
    if !status.is_success() {
        return Err(ThreadsError::Unavailable(format!(
            "Threads answered {status} {doing}"
        )));
    }
    response.json().await.map_err(|error| {
        ThreadsError::Unavailable(format!(
            "Threads answered {status} {doing} with a body Postwhere cannot read: {}",
            error.without_url()
        ))
    })
}

#[derive(Deserialize)]
struct ShortToken {
    access_token: String,
}

#[derive(Deserialize)]
struct LongToken {
    access_token: String,
    /// Seconds until it expires.
    expires_in: NonZeroU32,
}

#[derive(Deserialize)]
struct Answered<T> {
    data: T,
}

#[derive(Deserialize)]
struct Inspected {
    /// In seconds since 1970.
    expires_at: i64,
    scopes: Vec<String>,
}

#[derive(Deserialize)]
struct Profile {
    id: String,
    username: String,
}

fn redirect_uri(web_url: &Url) -> String {
    web_url
        .join("connect/threads")
        .expect("a path joins any http URL")
        .to_string()
}

// PostgreSQL text cannot hold U+0000.
fn readable_text(text: &str) -> bool {
    !text.trim().is_empty() && !text.contains('\0')
}

#[derive(Serialize, ToSchema)]
pub struct ThreadsAuthorization {
    /// Send it back, as `authorization_id`, to finish connecting. It works
    /// once, within an hour.
    id: String,
    /// Where the operator approves Postwhere at Threads. Threads then sends
    /// the browser to Web's `/connect/threads`, with `code` and, as `state`,
    /// this authorization's id.
    authorize_url: String,
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/channels/threads/authorizations",
    params(("organization_id" = String, Path)),
    security(("bearer" = [])),
    responses(
        (status = 201, body = ThreadsAuthorization, description = "Where to send the operator to approve Postwhere"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "`threads_not_configured`: API has no Meta app, set by THREADS_APP_ID and THREADS_APP_SECRET. Otherwise Auth's signing keys could not be fetched"),
    )
)]
pub async fn authorize(
    State(state): State<AppState>,
    caller: OrgCaller,
) -> Result<(StatusCode, Json<ThreadsAuthorization>), ApiError> {
    caller.require_manager()?;
    let app = state
        .threads
        .app
        .as_ref()
        .ok_or(ApiError::ThreadsNotConfigured)?;

    sqlx::query(
        "DELETE FROM pipewhere.threads_authorization WHERE created_at < now() - interval '1 hour'",
    )
    .execute(&state.db)
    .await?;
    let id = new_id("threads_authorization");
    sqlx::query(
        "INSERT INTO pipewhere.threads_authorization (id, organization_id) VALUES ($1, $2)",
    )
    .bind(&id)
    .bind(&caller.organization_id)
    .execute(&state.db)
    .await?;

    let mut authorize_url = state.threads.authorize_url.clone();
    authorize_url
        .query_pairs_mut()
        .append_pair("client_id", &app.id)
        .append_pair("redirect_uri", &redirect_uri(&state.web_url))
        .append_pair("scope", SCOPES)
        .append_pair("response_type", "code")
        .append_pair("state", &id);
    Ok((
        StatusCode::CREATED,
        Json(ThreadsAuthorization {
            id,
            authorize_url: authorize_url.into(),
        }),
    ))
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ThreadsConnection {
    /// The id of the authorization that sent the operator to Threads. Threads
    /// hands it back as `state`.
    authorization_id: String,
    /// The `code` Threads handed back.
    code: String,
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/channels/threads",
    params(("organization_id" = String, Path)),
    request_body = ThreadsConnection,
    security(("bearer" = [])),
    responses(
        (status = 200, body = Channel, description = "The organization already linked the account. The channel holds the new access, and keeps its id and history"),
        (status = 201, body = Channel, description = "The new channel"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "`invalid_body`: the request is not valid. `authorization_not_found`: no authorization in the organization has this id, or it was used or is over an hour old. `authorization_refused`: Threads refused the code or the token"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 502, body = ErrorBody, description = "`instance_unavailable`: Threads could not be reached, or did not answer as it does"),
        (status = 503, body = ErrorBody, description = "`threads_not_configured`: API has no Meta app. Otherwise Auth's signing keys could not be fetched"),
    )
)]
pub async fn connect(
    State(state): State<AppState>,
    caller: OrgCaller,
    JsonBody(input): JsonBody<ThreadsConnection>,
) -> Result<(StatusCode, Json<Channel>), ApiError> {
    caller.require_manager()?;
    let app = state
        .threads
        .app
        .as_ref()
        .ok_or(ApiError::ThreadsNotConfigured)?;
    // Threads appends `#_` to the redirect. A browser keeps it out of the
    // query, but a code pasted from the address bar can carry it.
    let code = input.code.trim().trim_end_matches("#_");
    if code.is_empty() {
        return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
    }
    if input.authorization_id.contains('\0') {
        return Err(ApiError::AuthorizationNotFound);
    }
    // Using it up first means a code handed back twice connects once.
    sqlx::query_scalar::<_, String>(
        "DELETE FROM pipewhere.threads_authorization
         WHERE id = $1 AND organization_id = $2 AND created_at >= now() - interval '1 hour'
         RETURNING id",
    )
    .bind(&input.authorization_id)
    .bind(&caller.organization_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::AuthorizationNotFound)?;

    let short = state
        .threads
        .exchange(app, &redirect_uri(&state.web_url), code)
        .await?;
    let token = state.threads.long_lived(app, &short).await?;
    let expires_at = unix_now() + i64::from(token.expires_in.get());
    save(&state, &caller, &token.access_token, expires_at).await
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ThreadsToken {
    /// A long-lived token from the User Token Generator in Meta's dashboard.
    access_token: String,
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/channels/threads/token",
    params(("organization_id" = String, Path)),
    request_body = ThreadsToken,
    security(("bearer" = [])),
    responses(
        (status = 200, body = Channel, description = "The organization already linked the account. The channel holds the new access, and keeps its id and history"),
        (status = 201, body = Channel, description = "The new channel"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "`invalid_body`: the request is not valid. `authorization_refused`: Threads does not accept the token. `token_not_usable`: the token lacks `threads_basic` or `threads_content_publish`, or expires within a day"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 502, body = ErrorBody, description = "`instance_unavailable`: Threads could not be reached, or did not answer as it does"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn connect_with_token(
    State(state): State<AppState>,
    caller: OrgCaller,
    JsonBody(input): JsonBody<ThreadsToken>,
) -> Result<(StatusCode, Json<Channel>), ApiError> {
    caller.require_manager()?;
    let access_token = input.access_token.trim();
    if access_token.is_empty() {
        return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
    }
    let inspected = state.threads.inspect(access_token).await?;
    let permitted = SCOPES
        .split(',')
        .all(|scope| inspected.scopes.iter().any(|held| held == scope));
    if !permitted || inspected.expires_at < unix_now() + SHORTEST_TOKEN {
        return Err(ApiError::TokenNotUsable);
    }
    save(&state, &caller, access_token, inspected.expires_at).await
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("the clock is past 1970")
        .as_secs() as i64
}

/// Links the token's account to the organization, or gives the channel that
/// already links it the new token, per 00008 D4. `expires_at` is in seconds
/// since 1970.
async fn save(
    state: &AppState,
    caller: &OrgCaller,
    access_token: &str,
    expires_at: i64,
) -> Result<(StatusCode, Json<Channel>), ApiError> {
    let profile = state.threads.profile(access_token).await?;
    if !readable_text(&profile.id) || !readable_text(&profile.username) {
        return Err(ApiError::InstanceUnavailable(
            "Threads answered a profile without an id or a username".to_owned(),
        ));
    }
    let handle = format!("@{}", profile.username);

    let mut tx = state.db.begin().await?;
    let linked: Option<String> = sqlx::query_scalar(
        "SELECT c.id FROM pipewhere.channel c
         JOIN pipewhere.threads_channel t ON t.channel_id = c.id
         WHERE c.organization_id = $1 AND t.user_id = $2
         FOR UPDATE OF c",
    )
    .bind(&caller.organization_id)
    .bind(&profile.id)
    .fetch_optional(&mut *tx)
    .await?;
    let (status, channel_id) = match linked {
        Some(channel_id) => {
            sqlx::query("UPDATE pipewhere.channel SET handle = $2 WHERE id = $1")
                .bind(&channel_id)
                .bind(&handle)
                .execute(&mut *tx)
                .await?;
            let sealed = state.credentials.seal(&channel_id, access_token);
            replace_token(&mut tx, &channel_id, &sealed, expires_at).await?;
            (StatusCode::OK, channel_id)
        }
        None => {
            let channel_id = new_id("channel");
            sqlx::query(
                "INSERT INTO pipewhere.channel (id, organization_id, provider, handle, status)
                 VALUES ($1, $2, 'threads', $3, 'active')",
            )
            .bind(&channel_id)
            .bind(&caller.organization_id)
            .bind(&handle)
            .execute(&mut *tx)
            .await?;
            sqlx::query(
                "INSERT INTO pipewhere.threads_channel (channel_id, user_id, access_token, token_expires_at)
                 VALUES ($1, $2, $3, to_timestamp($4::bigint))",
            )
            .bind(&channel_id)
            .bind(&profile.id)
            .bind(state.credentials.seal(&channel_id, access_token))
            .bind(expires_at)
            .execute(&mut *tx)
            .await?;
            (StatusCode::CREATED, channel_id)
        }
    };
    let channel = read_channel(&mut *tx, &caller.organization_id, &channel_id)
        .await?
        .expect("the channel was written in this transaction");
    tx.commit().await?;
    Ok((status, Json(channel)))
}

/// Gives a channel a new token, and makes it active, because its status says
/// what the token it holds can do. `expires_at` is in seconds since 1970.
async fn replace_token(
    tx: &mut PgConnection,
    channel_id: &str,
    sealed: &[u8],
    expires_at: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE pipewhere.channel SET status = 'active' WHERE id = $1")
        .bind(channel_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE pipewhere.threads_channel
         SET access_token = $2, token_expires_at = to_timestamp($3::bigint)
         WHERE channel_id = $1",
    )
    .bind(channel_id)
    .bind(sealed)
    .bind(expires_at)
    .execute(&mut *tx)
    .await?;
    Ok(())
}

/// Locks the channel, as connecting does, and answers whether it still holds
/// `sealed`, the token an answer from Threads is about. The lock comes first,
/// in a statement of its own, so the check reads a token stored while it waited.
async fn still_holds(
    tx: &mut PgConnection,
    channel_id: &str,
    sealed: &[u8],
) -> Result<bool, sqlx::Error> {
    sqlx::query("SELECT FROM pipewhere.channel WHERE id = $1 FOR UPDATE")
        .bind(channel_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM pipewhere.threads_channel
                        WHERE channel_id = $1 AND access_token = $2)",
    )
    .bind(channel_id)
    .bind(sealed)
    .fetch_one(&mut *tx)
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_redirect_address_is_on_web() {
        let web = Url::parse("https://app.example.com/").unwrap();
        assert_eq!(
            redirect_uri(&web),
            "https://app.example.com/connect/threads"
        );
    }

    #[test]
    fn the_redirect_needs_an_app_and_an_https_address_that_is_not_localhost() {
        let _ = rustls::crypto::ring::default_provider().install_default();
        let app = || {
            Some(ThreadsApp {
                id: "id".to_owned(),
                secret: "secret".to_owned(),
            })
        };
        for (app, web_url, expected) in [
            (app(), "https://app.example.com", true),
            (None, "https://app.example.com", false),
            (app(), "http://app.example.com", false),
            (app(), "http://localhost:4380", false),
            (app(), "https://localhost:4380", false),
        ] {
            let web_url = Url::parse(web_url).unwrap();
            assert_eq!(
                Threads::meta(app).can_redirect(&web_url),
                expected,
                "{web_url}"
            );
        }
    }
}
