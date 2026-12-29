use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgExecutor};
use utoipa::ToSchema;

use crate::AppState;
use crate::access::OrgCaller;
use crate::error::{ApiError, ErrorBody, JsonBody};
use crate::ids::new_id;

/// A publishing identity that groups an organization's channels. It grants no
/// access: any member may publish to any channel.
#[derive(Serialize, ToSchema, sqlx::FromRow)]
pub struct Profile {
    id: String,
    organization_id: String,
    name: String,
    /// The profile's channels, oldest first. A channel can be in several
    /// profiles.
    channel_ids: Vec<String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ProfileInput {
    /// It must hold a character other than whitespace, and no NUL character.
    /// Whitespace around it is dropped.
    name: String,
    /// Every channel the profile holds. A change replaces the whole set.
    channel_ids: Vec<String>,
}

/// A name without the whitespace around it. Refuses one that holds nothing else
/// or a NUL character.
pub(crate) fn checked_name(name: &str) -> Result<&str, ApiError> {
    let name = name.trim();
    if name.is_empty() || name.contains('\0') {
        return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
    }
    Ok(name)
}

pub(crate) async fn read_profiles(
    db: impl PgExecutor<'_>,
    organization_id: &str,
) -> Result<Vec<Profile>, sqlx::Error> {
    sqlx::query_as(
        "SELECT id, organization_id, name, ARRAY(
             SELECT channel_id FROM pipewhere.profile_channel
             WHERE profile_id = profile.id ORDER BY channel_id
         ) AS channel_ids
         FROM pipewhere.profile WHERE organization_id = $1 ORDER BY name, id",
    )
    .bind(organization_id)
    .fetch_all(db)
    .await
}

/// Adds the channels to a profile that holds none, and answers their ids.
async fn add_channels(
    db: &mut PgConnection,
    organization_id: &str,
    profile_id: &str,
    mut channel_ids: Vec<String>,
) -> Result<Vec<String>, ApiError> {
    channel_ids.sort();
    channel_ids.dedup();
    // PostgreSQL text cannot hold U+0000, so no channel has such an id.
    if channel_ids.iter().any(|id| id.contains('\0')) {
        return Err(ApiError::ChannelNotFound);
    }
    let added = sqlx::query(
        "INSERT INTO pipewhere.profile_channel (profile_id, channel_id)
         SELECT $1, id FROM pipewhere.channel WHERE organization_id = $2 AND id = ANY($3)",
    )
    .bind(profile_id)
    .bind(organization_id)
    .bind(&channel_ids)
    .execute(db)
    .await?
    .rows_affected();
    if added != channel_ids.len() as u64 {
        return Err(ApiError::ChannelNotFound);
    }
    Ok(channel_ids)
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/profiles",
    params(("organization_id" = String, Path)),
    request_body = ProfileInput,
    security(("bearer" = [])),
    responses(
        (status = 201, body = Profile, description = "The profile was created"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "The request body is not a valid profile, or names a channel that is not in the organization"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn create_profile(
    State(state): State<AppState>,
    caller: OrgCaller,
    JsonBody(input): JsonBody<ProfileInput>,
) -> Result<(StatusCode, Json<Profile>), ApiError> {
    caller.require_manager()?;
    let name = checked_name(&input.name)?.to_owned();
    let id = new_id("profile");
    let mut tx = state.db.begin().await?;
    sqlx::query("INSERT INTO pipewhere.profile (id, organization_id, name) VALUES ($1, $2, $3)")
        .bind(&id)
        .bind(&caller.organization_id)
        .bind(&name)
        .execute(&mut *tx)
        .await?;
    let channel_ids =
        add_channels(&mut tx, &caller.organization_id, &id, input.channel_ids).await?;
    tx.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(Profile {
            id,
            organization_id: caller.organization_id,
            name,
            channel_ids,
        }),
    ))
}

#[utoipa::path(
    patch,
    path = "/v1/orgs/{organization_id}/profiles/{profile_id}",
    params(("organization_id" = String, Path), ("profile_id" = String, Path)),
    request_body = ProfileInput,
    security(("bearer" = [])),
    responses(
        (status = 200, body = Profile, description = "The changed profile. Existing publications keep their channels"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such profile in the organization, or the caller is not in it"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "The request body is not a valid profile, or names a channel that is not in the organization"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn update_profile(
    State(state): State<AppState>,
    caller: OrgCaller,
    Path((_, profile_id)): Path<(String, String)>,
    JsonBody(input): JsonBody<ProfileInput>,
) -> Result<Json<Profile>, ApiError> {
    caller.require_manager()?;
    let name = checked_name(&input.name)?.to_owned();
    if profile_id.contains('\0') {
        return Err(ApiError::NotFound);
    }
    let mut tx = state.db.begin().await?;
    // The update locks the row, so two changes to one profile run in turn.
    let updated = sqlx::query(
        "UPDATE pipewhere.profile SET name = $3 WHERE id = $1 AND organization_id = $2",
    )
    .bind(&profile_id)
    .bind(&caller.organization_id)
    .bind(&name)
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    sqlx::query("DELETE FROM pipewhere.profile_channel WHERE profile_id = $1")
        .bind(&profile_id)
        .execute(&mut *tx)
        .await?;
    let channel_ids = add_channels(
        &mut tx,
        &caller.organization_id,
        &profile_id,
        input.channel_ids,
    )
    .await?;
    tx.commit().await?;
    Ok(Json(Profile {
        id: profile_id,
        organization_id: caller.organization_id,
        name,
        channel_ids,
    }))
}

#[utoipa::path(
    delete,
    path = "/v1/orgs/{organization_id}/profiles/{profile_id}",
    params(("organization_id" = String, Path), ("profile_id" = String, Path)),
    security(("bearer" = [])),
    responses(
        (status = 200, body = Profile, description = "The profile as it was. Its channels and their publications stay"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only an owner or admin may take this action. A member or an API key cannot"),
        (status = 404, body = ErrorBody, description = "No such profile in the organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn delete_profile(
    State(state): State<AppState>,
    caller: OrgCaller,
    Path((_, profile_id)): Path<(String, String)>,
) -> Result<Json<Profile>, ApiError> {
    caller.require_manager()?;
    if profile_id.contains('\0') {
        return Err(ApiError::NotFound);
    }
    // The subquery reads the rows as they were before the cascade.
    sqlx::query_as(
        "DELETE FROM pipewhere.profile WHERE id = $1 AND organization_id = $2
         RETURNING id, organization_id, name, ARRAY(
             SELECT channel_id FROM pipewhere.profile_channel
             WHERE profile_id = profile.id ORDER BY channel_id
         ) AS channel_ids",
    )
    .bind(&profile_id)
    .bind(&caller.organization_id)
    .fetch_optional(&state.db)
    .await?
    .map(Json)
    .ok_or(ApiError::NotFound)
}
