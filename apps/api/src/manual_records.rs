use std::collections::HashMap;

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Value, json};
use utoipa::ToSchema;

use crate::AppState;
use crate::access::{Actor, OrgCaller};
use crate::activity::{Action, Subject, log};
use crate::contents::{checked_body, insert_content};
use crate::drafts::nothing_made;
use crate::error::{ApiError, ErrorBody, JsonBody};
use crate::ids::new_id;
use crate::profiles::checked_name;
use crate::publications::{PAGE_SIZE, checked_remote_url, checked_time, holds_nul, rfc3339};
use crate::reminders::finish_reminder;
use crate::tags::{content_tags, settled_tags, tagged};

/// A member's report of a post made outside Postwhere. Postwhere did not send
/// the post and has not checked that it exists.
#[derive(Serialize, ToSchema, sqlx::FromRow)]
pub struct ManualRecord {
    id: String,
    organization_id: String,
    /// The content its tags are on, per 00021 D2.
    content_id: String,
    network: String,
    account: String,
    body: String,
    /// When the post went live, as the member reported it.
    published_at: DateTime<Utc>,
    remote_url: String,
    /// The user id of the member who reported it. They may have left since.
    reported_by: String,
    /// The tags of its content, in alphabetical order.
    tags: Vec<String>,
}

impl ManualRecord {
    /// What the activity log keeps of it.
    fn fields(&self) -> Value {
        json!({
            "network": self.network,
            "account": self.account,
            "body": self.body,
            "published_at": self.published_at,
            "remote_url": self.remote_url,
            "reported_by": self.reported_by,
        })
    }
}

#[derive(Serialize, ToSchema)]
pub struct ManualRecords {
    manual_records: Vec<ManualRecord>,
    /// Pass as `cursor` for the next page. Null on the last page.
    #[schema(required = true)]
    next_cursor: Option<String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ManualRecordInput {
    /// Where the post is, such as `Reddit`. It must hold a character other than
    /// whitespace, and no NUL character. Whitespace around it is dropped.
    network: String,
    /// The account that posted, under the same rules as `network`.
    account: String,
    /// What was published. It must hold a character other than whitespace, and
    /// no NUL character.
    body: String,
    /// When the post went live: no later than now, and no earlier than the year
    /// 0000 in UTC.
    #[serde(deserialize_with = "time")]
    published_at: DateTime<Utc>,
    /// The post's address: an absolute `http` or `https` URL. It is stored as
    /// parsed.
    remote_url: String,
    /// The `waiting` reminder that this post finishes, per 00020 D4.
    reminder_id: Option<String>,
    /// Names to find the post by, under the same rules as `network` and with no
    /// comma. One already used in the organization keeps its spelling there. Not
    /// sent with `reminder_id`: the record then has the reminder's tags.
    tags: Option<Vec<String>>,
}

fn time<'de, D: Deserializer<'de>>(deserializer: D) -> Result<DateTime<Utc>, D::Error> {
    rfc3339(deserializer)?.ok_or_else(|| serde::de::Error::custom("a time is required"))
}

macro_rules! columns {
    () => {
        concat!(
            "id, organization_id, content_id, network, account, body, published_at, remote_url,
             reported_by, ",
            content_tags!()
        )
    };
}

#[utoipa::path(
    get,
    path = "/v1/orgs/{organization_id}/manual-records",
    params(
        ("organization_id" = String, Path),
        ("cursor" = Option<String>, Query, description = "The previous page's `next_cursor`. Send the same `tag` with it, because the cursor does not carry it."),
        ("tag" = Option<String>, Query, description = "Lists only what was made from content with this tag, spelled as `GET …/tags` lists it."),
    ),
    security(("bearer" = [])),
    responses(
        (status = 200, body = ManualRecords, description = "The posts members recorded by hand, the latest recorded first, 100 to a page"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member uses manual records, not an API key"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn list_manual_records(
    State(state): State<AppState>,
    caller: OrgCaller,
    // A map cannot fail to deserialize, so no query string answers axum's
    // plain-text rejection.
    Query(query): Query<HashMap<String, String>>,
) -> Result<Json<ManualRecords>, ApiError> {
    caller.require_member()?;
    let (cursor, tag) = (query.get("cursor"), query.get("tag"));
    if [cursor, tag]
        .into_iter()
        .flatten()
        .any(|text| holds_nul(text))
    {
        return Ok(Json(ManualRecords {
            manual_records: Vec::new(),
            next_cursor: None,
        }));
    }
    let mut manual_records: Vec<ManualRecord> = sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM pipewhere.manual_record
         WHERE organization_id = $1 AND ($2::text IS NULL OR id < $2) AND ",
        tagged!("$3", "content_id"),
        " ORDER BY id DESC LIMIT $4"
    ))
    .bind(&caller.organization_id)
    .bind(cursor)
    .bind(tag)
    .bind(PAGE_SIZE as i64 + 1)
    .fetch_all(&state.db)
    .await?;
    let next_cursor = (manual_records.len() > PAGE_SIZE).then(|| {
        manual_records.truncate(PAGE_SIZE);
        manual_records[PAGE_SIZE - 1].id.clone()
    });
    Ok(Json(ManualRecords {
        manual_records,
        next_cursor,
    }))
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/manual-records",
    params(("organization_id" = String, Path)),
    request_body = ManualRecordInput,
    security(("bearer" = [])),
    responses(
        (status = 201, body = ManualRecord, description = "The post was recorded. Nothing was sent"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member uses manual records, not an API key"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 409, body = ErrorBody, description = "Nothing was recorded. The reminder is no longer `waiting`"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "Nothing was recorded. The request body is not a valid record, or names a reminder not in the organization"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn create_manual_record(
    State(state): State<AppState>,
    caller: OrgCaller,
    JsonBody(input): JsonBody<ManualRecordInput>,
) -> Result<(StatusCode, Json<ManualRecord>), ApiError> {
    let Actor::User { id: reporter, .. } = &caller.actor else {
        return Err(ApiError::Forbidden);
    };
    // Content that exists already keeps its tags, per 00021 D3.
    let both = input.reminder_id.is_some() && input.tags.is_some();
    if both || input.published_at > Utc::now() {
        return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
    }
    let organization_id = &caller.organization_id;
    let body = checked_body(input.body)?;
    let mut tx = state.db.begin().await?;
    let content_id = match &input.reminder_id {
        Some(reminder_id) => finish_reminder(&mut tx, organization_id, reminder_id).await?,
        None => {
            let tags = settled_tags(&mut tx, organization_id, None, input.tags.as_deref()).await?;
            insert_content(&mut tx, organization_id, &body, &tags.unwrap_or_default()).await?
        }
    };
    let record: ManualRecord = sqlx::query_as(concat!(
        "INSERT INTO pipewhere.manual_record
             (id, organization_id, content_id, network, account, body, published_at, remote_url,
              reported_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ",
        columns!()
    ))
    .bind(new_id("manual_record"))
    .bind(organization_id)
    .bind(&content_id)
    .bind(checked_name(&input.network)?)
    .bind(checked_name(&input.account)?)
    .bind(body)
    .bind(checked_time(Some(input.published_at))?)
    .bind(checked_remote_url(&input.remote_url)?)
    .bind(reporter)
    .fetch_one(&mut *tx)
    .await?;
    let subject = Subject::ManualRecord(&record.id, input.reminder_id.as_deref());
    let fields = record.fields();
    log(
        &mut tx,
        &caller,
        Action::Create,
        subject,
        Value::Null,
        fields,
    )
    .await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(record)))
}

#[utoipa::path(
    delete,
    path = "/v1/orgs/{organization_id}/manual-records/{manual_record_id}",
    params(("organization_id" = String, Path), ("manual_record_id" = String, Path)),
    security(("bearer" = [])),
    responses(
        (status = 200, body = ManualRecord, description = "The record as it was. The post itself is untouched"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member uses manual records, not an API key"),
        (status = 404, body = ErrorBody, description = "No such record in the organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn delete_manual_record(
    State(state): State<AppState>,
    caller: OrgCaller,
    Path((_, manual_record_id)): Path<(String, String)>,
) -> Result<Json<ManualRecord>, ApiError> {
    caller.require_member()?;
    if holds_nul(&manual_record_id) {
        return Err(ApiError::NotFound);
    }
    let mut tx = state.db.begin().await?;
    let record: ManualRecord = sqlx::query_as(concat!(
        "DELETE FROM pipewhere.manual_record WHERE id = $1 AND organization_id = $2 RETURNING ",
        columns!()
    ))
    .bind(&manual_record_id)
    .bind(&caller.organization_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound)?;
    // Left alone, it would turn up among the drafts, per 00021 D2.
    sqlx::query(concat!(
        "DELETE FROM pipewhere.content WHERE id = $1",
        nothing_made!()
    ))
    .bind(&record.content_id)
    .execute(&mut *tx)
    .await?;
    let subject = Subject::ManualRecord(&record.id, None);
    let fields = record.fields();
    log(
        &mut tx,
        &caller,
        Action::Remove,
        subject,
        fields,
        Value::Null,
    )
    .await?;
    tx.commit().await?;
    Ok(Json(record))
}
