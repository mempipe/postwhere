use axum::Json;
use axum::extract::{Path, State};
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::PgExecutor;
use utoipa::ToSchema;

use crate::AppState;
use crate::access::OrgCaller;
use crate::error::{ApiError, ErrorBody};
use crate::profiles::{Profile, read_profiles};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum Provider {
    Mastodon,
    Threads,
    /// A person's own LinkedIn profile.
    LinkedinProfile,
    /// A LinkedIn page, posted to as its company.
    LinkedinPage,
}

/// Whether a channel can publish, and if not, why, per 00004 D2.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum ChannelStatus {
    /// Postwhere holds access to the account and can publish to it.
    Active,
    /// Postwhere holds no access to the account.
    Disconnected,
    /// The provider no longer accepts Postwhere's access to the account.
    /// Connect the account again.
    AccessRevoked,
}

/// One organization's link to one external account.
#[derive(Serialize, ToSchema, sqlx::FromRow)]
pub struct Channel {
    id: String,
    organization_id: String,
    provider: Provider,
    /// The account's name at its provider, such as `@name@mastodon.social`.
    /// Null for a channel that was never connected.
    handle: Option<String>,
    status: ChannelStatus,
    /// When Postwhere's access ends unless a person connects the account again.
    /// Null when it does not end, or Postwhere renews it by itself.
    access_expires_at: Option<DateTime<Utc>>,
}

pub(crate) async fn read_channel(
    db: impl PgExecutor<'_>,
    organization_id: &str,
    channel_id: &str,
) -> Result<Option<Channel>, sqlx::Error> {
    sqlx::query_as(
        "SELECT c.id, c.organization_id, c.provider, c.handle, c.status,
                l.token_expires_at AS access_expires_at
         FROM pipewhere.channel c
         LEFT JOIN pipewhere.linkedin_channel l ON l.channel_id = c.id
         WHERE c.id = $1 AND c.organization_id = $2",
    )
    .bind(channel_id)
    .bind(organization_id)
    .fetch_optional(db)
    .await
}

#[derive(Serialize, ToSchema)]
pub struct Channels {
    channels: Vec<Channel>,
    /// The organization's profiles, by name.
    profiles: Vec<Profile>,
    /// Whether a Threads account can be connected by approving Postwhere at
    /// Threads. A pasted token works either way.
    threads_redirect: bool,
    /// Whether a LinkedIn profile can be connected.
    linkedin_profiles: bool,
    /// Whether a LinkedIn page can be connected.
    linkedin_pages: bool,
}

#[utoipa::path(
    get,
    path = "/v1/orgs/{organization_id}/channels",
    params(("organization_id" = String, Path)),
    security(("bearer" = [])),
    responses(
        (status = 200, body = Channels, description = "The organization's channels, oldest first, and the profiles that group them"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn list_channels(
    State(state): State<AppState>,
    caller: OrgCaller,
) -> Result<Json<Channels>, ApiError> {
    let channels = sqlx::query_as(
        "SELECT c.id, c.organization_id, c.provider, c.handle, c.status,
                l.token_expires_at AS access_expires_at
         FROM pipewhere.channel c
         LEFT JOIN pipewhere.linkedin_channel l ON l.channel_id = c.id
         WHERE c.organization_id = $1 ORDER BY c.id",
    )
    .bind(&caller.organization_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(Channels {
        channels,
        profiles: read_profiles(&state.db, &caller.organization_id).await?,
        threads_redirect: state.threads.can_redirect(&state.web_url),
        linkedin_profiles: state.linkedin.connects_profiles(),
        linkedin_pages: state.linkedin.connects_pages(),
    }))
}

#[utoipa::path(
    get,
    path = "/v1/orgs/{organization_id}/channels/{channel_id}",
    params(("organization_id" = String, Path), ("channel_id" = String, Path)),
    security(("bearer" = [])),
    responses(
        (status = 200, body = Channel, description = "The channel"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 404, body = ErrorBody, description = "No such channel in the organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn get_channel(
    State(state): State<AppState>,
    caller: OrgCaller,
    Path((_, channel_id)): Path<(String, String)>,
) -> Result<Json<Channel>, ApiError> {
    read_channel(&state.db, &caller.organization_id, &channel_id)
        .await?
        .map(Json)
        .ok_or(ApiError::NotFound)
}
