//! Connecting a LinkedIn profile or page, per 00030 D1 to D4. Publishing to it
//! is in [`publish`].

use std::collections::{BTreeSet, HashMap};
use std::num::NonZeroU32;
use std::time::Duration;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use reqwest::{RequestBuilder, Response, Url};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;

use crate::AppState;
use crate::access::OrgCaller;
use crate::channels::{Channel, Provider, read_channel};
use crate::error::{ApiError, ErrorBody, JsonBody};
use crate::ids::new_id;

mod publish;

pub use publish::LinkedInAdapter;

/// LinkedIn supports each monthly version for at least a year, and refuses a
/// request for one it has retired.
const VERSION: &str = "202611";

const PROFILE_SCOPES: &str = "openid profile w_member_social";
const PAGE_SCOPES: &str = "rw_organization_admin w_organization_social";

/// The roles that may post as a page. LinkedIn's guides spell the second in
/// both ways.
const POSTING_ROLES: [&str; 3] = ["ADMINISTRATOR", "CONTENT_ADMINISTRATOR", "CONTENT_ADMIN"];

/// LinkedIn lets a page's name be kept for eight weeks, so its access ends with
/// it and both are renewed together, per 00030 D9.
const PAGE_SECONDS: f64 = 8.0 * 7.0 * 24.0 * 60.0 * 60.0;

/// A LinkedIn app that operators approve when they connect an account.
pub struct LinkedInApp {
    pub id: String,
    pub secret: String,
}

/// Calls LinkedIn. Publishing needs only a channel's token, so Worker holds no
/// app.
pub struct LinkedIn {
    http: reqwest::Client,
    oauth_url: Url,
    api_url: Url,
    profiles: Option<LinkedInApp>,
    pages: Option<LinkedInApp>,
}

impl LinkedIn {
    /// Pages need an app of their own, per 00030 D2.
    pub fn live(profiles: Option<LinkedInApp>, pages: Option<LinkedInApp>) -> Self {
        Self::new(
            Url::parse("https://www.linkedin.com/").expect("a URL"),
            Url::parse("https://api.linkedin.com/").expect("a URL"),
            Duration::from_secs(5),
            profiles,
            pages,
        )
    }

    /// A server on this machine that plays both LinkedIn's approval page and
    /// its API, such as a test's fake.
    pub fn local(base: &Url, profiles: Option<LinkedInApp>, pages: Option<LinkedInApp>) -> Self {
        Self::new(
            base.clone(),
            base.clone(),
            Duration::from_secs(1),
            profiles,
            pages,
        )
    }

    // The limits are Mastodon's, per 00004 D10.
    fn new(
        oauth_url: Url,
        api_url: Url,
        connect_limit: Duration,
        profiles: Option<LinkedInApp>,
        pages: Option<LinkedInApp>,
    ) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .connect_timeout(connect_limit)
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .expect("the client builds"),
            oauth_url,
            api_url,
            profiles,
            pages,
        }
    }

    pub(crate) fn connects_profiles(&self) -> bool {
        self.profiles.is_some()
    }

    pub(crate) fn connects_pages(&self) -> bool {
        self.pages.is_some()
    }

    fn api(&self, path: &str) -> Url {
        self.api_url.join(path).expect("a path joins any http URL")
    }

    async fn exchange(
        &self,
        app: &LinkedInApp,
        redirect_uri: &str,
        code: &str,
    ) -> Result<Token, ApiError> {
        let url = self.oauth_url.join("oauth/v2/accessToken");
        let request = self
            .http
            .post(url.expect("a path joins any http URL"))
            .form(&[
                ("grant_type", "authorization_code"),
                ("code", code),
                ("client_id", &app.id),
                ("client_secret", &app.secret),
                ("redirect_uri", redirect_uri),
            ]);
        read("exchanging the code", request).await
    }

    async fn member(&self, token: &str) -> Result<Account, ApiError> {
        let request = self.http.get(self.api("v2/userinfo")).bearer_auth(token);
        let member: Member = read("reading the profile", request).await?;
        if !readable_text(&member.sub) || !readable_text(&member.name) {
            return Err(ApiError::InstanceUnavailable(
                "LinkedIn answered a profile without an id or a name".to_owned(),
            ));
        }
        Ok(Account {
            author: format!("urn:li:person:{}", member.sub),
            name: member.name,
        })
    }

    /// The ids of the pages the token's owner may post to.
    async fn postable_pages(&self, token: &str) -> Result<BTreeSet<String>, ApiError> {
        let request = versioned(self.http.get(self.api("rest/organizationAcls")))
            .query(&[
                ("q", "roleAssignee"),
                ("state", "APPROVED"),
                ("count", "100"),
            ])
            .bearer_auth(token);
        let held: Elements<Role> = read("reading the person's pages", request).await?;
        Ok(held
            .elements
            .into_iter()
            .filter(|held| POSTING_ROLES.contains(&held.role.as_str()))
            .filter_map(|held| {
                let id = held.organization.strip_prefix(PAGE_URN)?;
                (!id.is_empty() && id.bytes().all(|byte| byte.is_ascii_digit()))
                    .then(|| id.to_owned())
            })
            .collect())
    }

    /// The pages by name, or by number when LinkedIn does not tell it.
    async fn named(
        &self,
        token: &str,
        ids: BTreeSet<String>,
    ) -> Result<Vec<ManageablePage>, ApiError> {
        let mut pages = Vec::with_capacity(ids.len());
        for id in ids {
            let name = self.page_name(token, &id).await?;
            let name = name.unwrap_or_else(|| format!("Page {id}"));
            pages.push(ManageablePage { id, name });
        }
        pages.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(pages)
    }

    /// LinkedIn promises the name only to the page's administrators, and others
    /// may post too.
    async fn page_name(&self, token: &str, id: &str) -> Result<Option<String>, ApiError> {
        // LinkedIn refuses a request for several pages from an app in its
        // Development tier.
        let url = self.api(&format!("rest/organizations/{id}"));
        let request = versioned(self.http.get(url)).bearer_auth(token);
        let doing = "reading a page's name";
        let response = send(doing, request).await?;
        if matches!(
            response.status(),
            StatusCode::FORBIDDEN | StatusCode::NOT_FOUND
        ) {
            return Ok(None);
        }
        let page: Organization = decode(doing, response).await?;
        Ok(Some(page.localized_name).filter(|name| readable_text(name)))
    }
}

const PAGE_URN: &str = "urn:li:organization:";

fn versioned(request: RequestBuilder) -> RequestBuilder {
    request
        .header("LinkedIn-Version", VERSION)
        .header("X-Restli-Protocol-Version", "2.0.0")
}

async fn read<T: serde::de::DeserializeOwned>(
    doing: &str,
    request: RequestBuilder,
) -> Result<T, ApiError> {
    decode(doing, send(doing, request).await?).await
}

async fn send(doing: &str, request: RequestBuilder) -> Result<Response, ApiError> {
    request
        .send()
        .await
        .map_err(|error| ApiError::InstanceUnavailable(format!("LinkedIn, {doing}: {error}")))
}

async fn decode<T: serde::de::DeserializeOwned>(
    doing: &str,
    response: Response,
) -> Result<T, ApiError> {
    let status = response.status();
    // Past LinkedIn's daily limit the approval still stands.
    if status.is_client_error() && status != StatusCode::TOO_MANY_REQUESTS {
        return Err(ApiError::AuthorizationRefused);
    }
    if !status.is_success() {
        return Err(ApiError::InstanceUnavailable(format!(
            "LinkedIn answered {status} {doing}"
        )));
    }
    response.json().await.map_err(|error| {
        ApiError::InstanceUnavailable(format!(
            "LinkedIn answered {status} {doing} with a body Postwhere cannot read: {error}"
        ))
    })
}

#[derive(Deserialize)]
struct Token {
    access_token: String,
    /// Seconds until it expires.
    expires_in: NonZeroU32,
}

#[derive(Deserialize)]
struct Member {
    sub: String,
    name: String,
}

#[derive(Deserialize)]
struct Elements<T> {
    elements: Vec<T>,
}

#[derive(Deserialize)]
struct Role {
    role: String,
    // LinkedIn's guide shows both names.
    #[serde(alias = "organizationTarget")]
    organization: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Organization {
    localized_name: String,
}

struct ManageablePage {
    id: String,
    name: String,
}

/// What a channel posts as.
struct Account {
    author: String,
    name: String,
}

// PostgreSQL text cannot hold U+0000.
fn readable_text(text: &str) -> bool {
    !text.trim().is_empty() && !text.contains('\0')
}

fn redirect_uri(web_url: &Url, provider: Provider) -> String {
    let path = match provider {
        Provider::LinkedinPage => "connect/linkedin-page",
        _ => "connect/linkedin-profile",
    };
    web_url
        .join(path)
        .expect("a path joins any http URL")
        .to_string()
}

#[derive(Serialize, ToSchema)]
pub struct LinkedInAuthorization {
    /// Send it back, as `authorization_id`, to finish connecting. It works
    /// within an hour.
    id: String,
    /// Where the operator approves Postwhere at LinkedIn. LinkedIn then sends
    /// the browser to Web's `/connect/linkedin-profile` or
    /// `/connect/linkedin-page`, with `code` and, as `state`, this
    /// authorization's id.
    authorize_url: String,
}

async fn start(
    state: &AppState,
    caller: &OrgCaller,
    provider: Provider,
    app: &LinkedInApp,
    scopes: &str,
) -> Result<(StatusCode, Json<LinkedInAuthorization>), ApiError> {
    sqlx::query(
        "DELETE FROM pipewhere.linkedin_authorization WHERE created_at < now() - interval '1 hour'",
    )
    .execute(&state.db)
    .await?;
    let id = new_id("linkedin_authorization");
    sqlx::query(
        "INSERT INTO pipewhere.linkedin_authorization (id, organization_id, provider)
         VALUES ($1, $2, $3)",
    )
    .bind(&id)
    .bind(&caller.organization_id)
    .bind(provider)
    .execute(&state.db)
    .await?;

    let mut authorize_url = state
        .linkedin
        .oauth_url
        .join("oauth/v2/authorization")
        .expect("a path joins any http URL");
    authorize_url
        .query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", &app.id)
        .append_pair("redirect_uri", &redirect_uri(&state.web_url, provider))
        .append_pair("scope", scopes)
        .append_pair("state", &id);
    Ok((
        StatusCode::CREATED,
        Json(LinkedInAuthorization {
            id,
            authorize_url: authorize_url.into(),
        }),
    ))
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/channels/linkedin-profile/authorizations",
    params(("organization_id" = String, Path)),
    security(("bearer" = [])),
    responses(
        (status = 201, body = LinkedInAuthorization, description = "Where to send the operator to approve Postwhere for their own profile"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "`linkedin_not_configured`: API has no LinkedIn app for profiles, set by LINKEDIN_APP_ID and LINKEDIN_APP_SECRET. Otherwise Auth's signing keys could not be fetched"),
    )
)]
pub async fn authorize_profile(
    State(state): State<AppState>,
    caller: OrgCaller,
) -> Result<(StatusCode, Json<LinkedInAuthorization>), ApiError> {
    caller.require_manager()?;
    let app = configured(&state.linkedin.profiles)?;
    let provider = Provider::LinkedinProfile;
    start(&state, &caller, provider, app, PROFILE_SCOPES).await
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/channels/linkedin-page/authorizations",
    params(("organization_id" = String, Path)),
    security(("bearer" = [])),
    responses(
        (status = 201, body = LinkedInAuthorization, description = "Where to send the operator to approve Postwhere for the pages they manage"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "`linkedin_not_configured`: API has no LinkedIn app for pages, set by LINKEDIN_PAGES_APP_ID and LINKEDIN_PAGES_APP_SECRET. Otherwise Auth's signing keys could not be fetched"),
    )
)]
pub async fn authorize_page(
    State(state): State<AppState>,
    caller: OrgCaller,
) -> Result<(StatusCode, Json<LinkedInAuthorization>), ApiError> {
    caller.require_manager()?;
    let app = configured(&state.linkedin.pages)?;
    start(&state, &caller, Provider::LinkedinPage, app, PAGE_SCOPES).await
}

fn configured(app: &Option<LinkedInApp>) -> Result<&LinkedInApp, ApiError> {
    app.as_ref().ok_or(ApiError::LinkedinNotConfigured)
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct LinkedInConnection {
    /// The id of the authorization that sent the operator to LinkedIn. LinkedIn
    /// hands it back as `state`.
    authorization_id: String,
    /// The `code` LinkedIn handed back.
    code: String,
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/channels/linkedin-profile",
    params(("organization_id" = String, Path)),
    request_body = LinkedInConnection,
    security(("bearer" = [])),
    responses(
        (status = 200, body = Channel, description = "The organization already linked the profile. The channel holds the new access, and keeps its id and history"),
        (status = 201, body = Channel, description = "The new channel"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "`invalid_body`: the request is not valid. `authorization_not_found`: no authorization in the organization has this id, or it was used or is over an hour old. `authorization_refused`: LinkedIn refused the code or the access it gave"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 502, body = ErrorBody, description = "`instance_unavailable`: LinkedIn could not be reached, did not answer as it does, or allows no more requests today"),
        (status = 503, body = ErrorBody, description = "`linkedin_not_configured`: API has no LinkedIn app for profiles. Otherwise Auth's signing keys could not be fetched"),
    )
)]
pub async fn connect_profile(
    State(state): State<AppState>,
    caller: OrgCaller,
    JsonBody(input): JsonBody<LinkedInConnection>,
) -> Result<(StatusCode, Json<Channel>), ApiError> {
    caller.require_manager()?;
    let app = configured(&state.linkedin.profiles)?;
    let code = given(&input)?;
    let provider = Provider::LinkedinProfile;
    // Using it up first means a code handed back twice connects once.
    if !end(&state.db, &caller, &input.authorization_id, provider).await? {
        return Err(ApiError::AuthorizationNotFound);
    }
    let redirect_uri = redirect_uri(&state.web_url, provider);
    let token = state.linkedin.exchange(app, &redirect_uri, code).await?;
    let account = state.linkedin.member(&token.access_token).await?;
    let access = Access {
        token: &token.access_token,
        expires_in: f64::from(token.expires_in.get()),
    };

    let mut tx = state.db.begin().await?;
    let (status, channel) = save(&state, &mut tx, &caller, provider, &account, &access).await?;
    tx.commit().await?;
    Ok((status, Json(channel)))
}

fn given(input: &LinkedInConnection) -> Result<&str, ApiError> {
    let code = input.code.trim();
    if code.is_empty() {
        return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
    }
    if input.authorization_id.contains('\0') {
        return Err(ApiError::AuthorizationNotFound);
    }
    Ok(code)
}

/// Uses up an authorization. Answers whether it was there to use.
async fn end(
    db: impl sqlx::PgExecutor<'_>,
    caller: &OrgCaller,
    authorization_id: &str,
    provider: Provider,
) -> Result<bool, sqlx::Error> {
    let ended = sqlx::query(
        "DELETE FROM pipewhere.linkedin_authorization
         WHERE id = $1 AND organization_id = $2 AND provider = $3
           AND created_at >= now() - interval '1 hour'",
    )
    .bind(authorization_id)
    .bind(&caller.organization_id)
    .bind(provider)
    .execute(db)
    .await?;
    Ok(ended.rows_affected() == 1)
}

#[derive(Serialize, ToSchema)]
pub struct LinkedInPage {
    id: String,
    /// "Page" and its id, when LinkedIn does not tell the operator its name.
    name: String,
    /// The organization's channel for this page, if it has one.
    channel_id: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub struct LinkedInPages {
    /// The pages the operator may post to, by name.
    pages: Vec<LinkedInPage>,
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/channels/linkedin-page/pages",
    params(("organization_id" = String, Path)),
    request_body = LinkedInConnection,
    security(("bearer" = [])),
    responses(
        (status = 200, body = LinkedInPages, description = "The pages to choose from. The authorization holds the access until pages are connected with it"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "`invalid_body`: the request is not valid. `authorization_not_found`: no authorization in the organization has this id, or it was used or is over an hour old. `authorization_refused`: LinkedIn refused the code or the access it gave"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 502, body = ErrorBody, description = "`instance_unavailable`: LinkedIn could not be reached, did not answer as it does, or allows no more requests today"),
        (status = 503, body = ErrorBody, description = "`linkedin_not_configured`: API has no LinkedIn app for pages. Otherwise Auth's signing keys could not be fetched"),
    )
)]
pub async fn list_pages(
    State(state): State<AppState>,
    caller: OrgCaller,
    JsonBody(input): JsonBody<LinkedInConnection>,
) -> Result<Json<LinkedInPages>, ApiError> {
    caller.require_manager()?;
    let app = configured(&state.linkedin.pages)?;
    let code = given(&input)?;
    let waiting: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM pipewhere.linkedin_authorization
                        WHERE id = $1 AND organization_id = $2 AND provider = 'linkedin_page'
                          AND access_token IS NULL AND created_at >= now() - interval '1 hour')",
    )
    .bind(&input.authorization_id)
    .bind(&caller.organization_id)
    .fetch_one(&state.db)
    .await?;
    if !waiting {
        return Err(ApiError::AuthorizationNotFound);
    }
    let redirect_uri = redirect_uri(&state.web_url, Provider::LinkedinPage);
    let token = state.linkedin.exchange(app, &redirect_uri, code).await?;
    let ids = state.linkedin.postable_pages(&token.access_token).await?;
    let pages = state.linkedin.named(&token.access_token, ids).await?;

    sqlx::query(
        "UPDATE pipewhere.linkedin_authorization
         SET access_token = $2, token_expires_at = now() + make_interval(secs => $3)
         WHERE id = $1",
    )
    .bind(&input.authorization_id)
    .bind(
        state
            .credentials
            .seal(&input.authorization_id, &token.access_token),
    )
    .bind(f64::from(token.expires_in.get()).min(PAGE_SECONDS))
    .execute(&state.db)
    .await?;
    let linked: HashMap<String, String> = sqlx::query_as(
        "SELECT l.author, c.id FROM pipewhere.channel c
         JOIN pipewhere.linkedin_channel l ON l.channel_id = c.id
         WHERE c.organization_id = $1",
    )
    .bind(&caller.organization_id)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .collect();
    Ok(Json(LinkedInPages {
        pages: pages
            .into_iter()
            .map(|ManageablePage { id, name }| LinkedInPage {
                channel_id: linked.get(&format!("{PAGE_URN}{id}")).cloned(),
                id,
                name,
            })
            .collect(),
    }))
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct LinkedInPageChoice {
    /// The id of the authorization that listed the pages.
    authorization_id: String,
    /// The `id` of each page to connect.
    #[schema(min_items = 1)]
    page_ids: Vec<String>,
}

#[derive(Serialize, ToSchema)]
pub struct LinkedInChannels {
    /// The channels of the chosen pages, new and reconnected.
    channels: Vec<Channel>,
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/channels/linkedin-page",
    params(("organization_id" = String, Path)),
    request_body = LinkedInPageChoice,
    security(("bearer" = [])),
    responses(
        (status = 200, body = LinkedInChannels, description = "A channel for each page. A page the organization already linked keeps its channel's id and history"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "`invalid_body`: no page is named, or the operator may not post to one of them. `authorization_not_found`: no authorization in the organization with this id has listed pages, or it was used or is over an hour old. `authorization_refused`: LinkedIn no longer accepts the access"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 502, body = ErrorBody, description = "`instance_unavailable`: LinkedIn could not be reached, did not answer as it does, or allows no more requests today"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn connect_pages(
    State(state): State<AppState>,
    caller: OrgCaller,
    JsonBody(input): JsonBody<LinkedInPageChoice>,
) -> Result<Json<LinkedInChannels>, ApiError> {
    caller.require_manager()?;
    let authorization_id = &input.authorization_id;
    if authorization_id.contains('\0') {
        return Err(ApiError::AuthorizationNotFound);
    }
    let (sealed, expires_in): (Vec<u8>, f64) = sqlx::query_as(
        "SELECT access_token, extract(epoch FROM token_expires_at - now())::float8
         FROM pipewhere.linkedin_authorization
         WHERE id = $1 AND organization_id = $2 AND provider = 'linkedin_page'
           AND access_token IS NOT NULL AND created_at >= now() - interval '1 hour'",
    )
    .bind(authorization_id)
    .bind(&caller.organization_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::AuthorizationNotFound)?;
    let token = state
        .credentials
        .open(authorization_id, &sealed)
        .map_err(|_| ApiError::Unreadable("a LinkedIn authorization's token".to_owned()))?;
    let access = Access {
        token: &token,
        expires_in,
    };

    // The request names the pages, so LinkedIn says again which may be posted to.
    let postable = state.linkedin.postable_pages(&token).await?;
    let chosen = BTreeSet::from_iter(input.page_ids);
    if chosen.is_empty() || !chosen.is_subset(&postable) {
        return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
    }
    let pages = state.linkedin.named(&token, chosen).await?;

    let provider = Provider::LinkedinPage;
    let mut tx = state.db.begin().await?;
    if !end(&mut *tx, &caller, authorization_id, provider).await? {
        return Err(ApiError::AuthorizationNotFound);
    }
    let mut channels = Vec::with_capacity(pages.len());
    for ManageablePage { id, name } in pages {
        let account = Account {
            author: format!("{PAGE_URN}{id}"),
            name,
        };
        let (_, channel) = save(&state, &mut tx, &caller, provider, &account, &access).await?;
        channels.push(channel);
    }
    tx.commit().await?;
    Ok(Json(LinkedInChannels { channels }))
}

struct Access<'a> {
    token: &'a str,
    /// In seconds.
    expires_in: f64,
}

/// Links the account to the organization, or gives the channel that already
/// links it the new access, per 00030 D4.
async fn save(
    state: &AppState,
    tx: &mut PgConnection,
    caller: &OrgCaller,
    provider: Provider,
    account: &Account,
    access: &Access<'_>,
) -> Result<(StatusCode, Channel), ApiError> {
    let linked: Option<String> = sqlx::query_scalar(
        "SELECT c.id FROM pipewhere.channel c
         JOIN pipewhere.linkedin_channel l ON l.channel_id = c.id
         WHERE c.organization_id = $1 AND l.author = $2
         FOR UPDATE OF c",
    )
    .bind(&caller.organization_id)
    .bind(&account.author)
    .fetch_optional(&mut *tx)
    .await?;
    let (status, channel_id) = match linked {
        Some(channel_id) => (StatusCode::OK, channel_id),
        None => (StatusCode::CREATED, new_id("channel")),
    };
    sqlx::query(
        "INSERT INTO pipewhere.channel (id, organization_id, provider, handle, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (id) DO UPDATE SET handle = excluded.handle, status = excluded.status",
    )
    .bind(&channel_id)
    .bind(&caller.organization_id)
    .bind(provider)
    .bind(&account.name)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "INSERT INTO pipewhere.linkedin_channel (channel_id, author, access_token, token_expires_at)
         VALUES ($1, $2, $3, now() + make_interval(secs => $4))
         ON CONFLICT (channel_id) DO UPDATE
         SET access_token = excluded.access_token, token_expires_at = excluded.token_expires_at",
    )
    .bind(&channel_id)
    .bind(&account.author)
    .bind(state.credentials.seal(&channel_id, access.token))
    .bind(access.expires_in)
    .execute(&mut *tx)
    .await?;
    let channel = read_channel(&mut *tx, &caller.organization_id, &channel_id)
        .await?
        .expect("the channel was written in this transaction");
    Ok((status, channel))
}
