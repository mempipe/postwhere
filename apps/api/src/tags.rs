use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;

use crate::AppState;
use crate::access::OrgCaller;
use crate::contents::Content;
use crate::error::{ApiError, ErrorBody, JsonBody};
use crate::profiles::checked_name;
use crate::publications::holds_nul;

/// The tags of the content a row was made from.
macro_rules! content_tags {
    () => {
        "(SELECT tags FROM pipewhere.content WHERE content.id = content_id) AS tags"
    };
}
pub(crate) use content_tags;

/// Whether a row's content has the tag bound as `$name`, spelled as it is
/// stored. Null asks for no tag. `$content_id` is the row's column.
macro_rules! tagged {
    ($name:literal, $content_id:literal) => {
        concat!(
            "(",
            $name,
            "::text IS NULL OR EXISTS (
                 SELECT 1 FROM pipewhere.content AS labelled
                 WHERE labelled.id = ",
            $content_id,
            " AND ",
            $name,
            " = ANY(labelled.tags)))"
        )
    };
}
pub(crate) use tagged;

// What is equal for two names that differ only in case. `lower()` keeps some
// such pairs apart, such as "ΟΣ" and "ος". The outer collation only sorts.
macro_rules! folded {
    ($name:literal) => {
        concat!(
            "(casefold(",
            $name,
            " COLLATE pg_unicode_fast) COLLATE \"default\")"
        )
    };
}

// Whether some list still shows the content. An ended reminder keeps its row
// and leaves every list, per 00020 D1, so its tags could not be taken off.
macro_rules! listed {
    () => {
        "(NOT EXISTS (SELECT 1 FROM pipewhere.reminder WHERE content_id = content.id)
          OR EXISTS (SELECT 1 FROM pipewhere.reminder
                     WHERE content_id = content.id AND state = 'waiting')
          OR EXISTS (SELECT 1 FROM pipewhere.publication WHERE content_id = content.id)
          OR EXISTS (SELECT 1 FROM pipewhere.manual_record WHERE content_id = content.id))"
    };
}

/// The tags to store on content, each once, or `None` when the request left
/// them out. One that the organization's other content has, whatever its case,
/// takes its spelling there, per 00021 D1.
pub(crate) async fn settled_tags(
    db: &mut PgConnection,
    organization_id: &str,
    content_id: Option<&str>,
    tags: Option<&[String]>,
) -> Result<Option<Vec<String>>, ApiError> {
    let Some(tags) = tags else { return Ok(None) };
    let tags = tags
        .iter()
        .map(|tag| checked_name(tag))
        .collect::<Result<Vec<_>, _>>()?;
    // Web's tag field ends a name at a comma.
    if tags.iter().any(|tag| tag.contains(',')) {
        return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
    }
    if tags.is_empty() {
        return Ok(Some(Vec::new()));
    }
    let settled = sqlx::query_scalar(concat!(
        "SELECT DISTINCT ON (",
        folded!("given"),
        ") COALESCE((
             SELECT used FROM pipewhere.content, unnest(content.tags) AS used
             WHERE organization_id = $1 AND content.id IS DISTINCT FROM $2 AND ",
        folded!("used"),
        " = ",
        folded!("given"),
        " AND ",
        listed!(),
        " ORDER BY content.id LIMIT 1
         ), given)
         FROM unnest($3::text[]) AS given ORDER BY ",
        folded!("given"),
        ", given",
    ))
    .bind(organization_id)
    .bind(content_id)
    .bind(tags)
    .fetch_all(db)
    .await?;
    Ok(Some(settled))
}

#[derive(Serialize, ToSchema)]
pub struct Tags {
    tags: Vec<String>,
}

#[utoipa::path(
    get,
    path = "/v1/orgs/{organization_id}/tags",
    params(("organization_id" = String, Path)),
    security(("bearer" = [])),
    responses(
        (status = 200, body = Tags, description = "Every tag in use in the organization, in alphabetical order. A tag whose last content has left every list is not in use"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn list_tags(
    State(state): State<AppState>,
    caller: OrgCaller,
) -> Result<Json<Tags>, ApiError> {
    let tags = sqlx::query_scalar(concat!(
        "SELECT tag FROM pipewhere.content, unnest(tags) AS tag
         WHERE organization_id = $1 AND ",
        listed!(),
        " GROUP BY tag ORDER BY ",
        folded!("tag"),
        ", tag",
    ))
    .bind(&caller.organization_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(Tags { tags }))
}

/// Adding a tag the content already has, or removing one it lacks, changes
/// nothing.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct TagChange {
    /// Each must hold a character other than whitespace, and no comma or NUL
    /// character. Whitespace around it is dropped. Defaults to none.
    #[serde(default)]
    add: Vec<String>,
    /// Spelled as the content has them. `add` wins for a tag in both. Defaults
    /// to none.
    #[serde(default)]
    remove: Vec<String>,
}

#[utoipa::path(
    patch,
    path = "/v1/orgs/{organization_id}/contents/{content_id}/tags",
    params(("organization_id" = String, Path), ("content_id" = String, Path)),
    request_body = TagChange,
    security(("bearer" = [])),
    responses(
        (status = 200, body = Content, description = "The content with its tags. No publication, reminder or record made from it changed"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "An API key tags only what it submits; only a member can use this"),
        (status = 404, body = ErrorBody, description = "No such content in the organization, or the caller is not in it"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "The request body is not a valid change"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn update_content_tags(
    State(state): State<AppState>,
    caller: OrgCaller,
    Path((_, content_id)): Path<(String, String)>,
    JsonBody(change): JsonBody<TagChange>,
) -> Result<Json<Content>, ApiError> {
    caller.require_member()?;
    if holds_nul(&content_id) {
        return Err(ApiError::NotFound);
    }
    let organization_id = &caller.organization_id;
    let mut db = state.db.acquire().await?;
    let add = settled_tags(
        &mut db,
        organization_id,
        Some(&content_id),
        Some(&change.add),
    )
    .await?;
    if change.remove.iter().any(|tag| holds_nul(tag)) {
        return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
    }
    sqlx::query_as(concat!(
        "UPDATE pipewhere.content SET tags = ARRAY(
             SELECT DISTINCT ON (",
        folded!("tag"),
        ") tag FROM (
                 SELECT tag, false AS added FROM unnest(content.tags) AS tag
                 WHERE tag <> ALL($4)
                 UNION ALL SELECT tag, true FROM unnest($3::text[]) AS tag
             ) AS labels
             ORDER BY ",
        folded!("tag"),
        ", added
         )
         WHERE id = $1 AND organization_id = $2
         RETURNING id, organization_id, body, tags",
    ))
    .bind(&content_id)
    .bind(organization_id)
    .bind(add)
    .bind(change.remove)
    .fetch_optional(&mut *db)
    .await?
    .map(Json)
    .ok_or(ApiError::NotFound)
}
