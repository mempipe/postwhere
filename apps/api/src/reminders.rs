use std::collections::HashMap;

use axum::Json;
use axum::extract::{Path, Query, State};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{PgConnection, PgExecutor, PgTransaction};
use utoipa::ToSchema;

use crate::AppState;
use crate::access::OrgCaller;
use crate::activity::{Action, Subject, log};
use crate::contents::checked_body;
use crate::error::{ApiError, ErrorBody, JsonBody};
use crate::profiles::checked_name;
use crate::publications::{PAGE_SIZE, checked_time, holds_nul, rfc3339};
use crate::tags::{content_tags, tagged};

macro_rules! columns {
    () => {
        concat!(
            "id, organization_id, content_id, network, account, body, planned_at, state, ",
            content_tags!(),
            ", xmin::text::bigint AS revision"
        )
    };
}

// The names without `old.` are the row as the update left it.
macro_rules! changed_columns {
    () => {
        concat!(
            columns!(),
            ", old.network AS old_network, old.account AS old_account, old.body AS old_body,
             old.planned_at AS old_planned_at, old.state AS old_state"
        )
    };
}

/// Only a member's action changes it. One whose time has passed is `waiting`
/// until then, per 00020 D1.
#[derive(Clone, Copy, Debug, Serialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum ReminderState {
    Waiting,
    /// A member recorded the live post.
    Done,
    Cancelled,
}

/// A post a person plans to publish outside Postwhere. Postwhere never sends
/// it.
#[derive(Serialize, ToSchema, sqlx::FromRow)]
pub struct Reminder {
    id: String,
    organization_id: String,
    /// The content it was made from.
    content_id: String,
    network: String,
    account: String,
    body: String,
    /// When a person means to publish it. Nothing happens by itself then.
    planned_at: DateTime<Utc>,
    state: ReminderState,
    /// The tags of its content, in alphabetical order.
    tags: Vec<String>,
    /// Differs after every change. Send it back as `expected_revision` to act
    /// only on what this answer shows. Its order means nothing.
    revision: i64,
}

/// The fields an action can change, for the activity log.
#[derive(Serialize, sqlx::FromRow)]
struct Fields {
    #[sqlx(rename = "old_network")]
    network: String,
    #[sqlx(rename = "old_account")]
    account: String,
    #[sqlx(rename = "old_body")]
    body: String,
    #[sqlx(rename = "old_planned_at")]
    planned_at: DateTime<Utc>,
    #[sqlx(rename = "old_state")]
    state: ReminderState,
}

impl From<&Reminder> for Fields {
    fn from(reminder: &Reminder) -> Self {
        Self {
            network: reminder.network.clone(),
            account: reminder.account.clone(),
            body: reminder.body.clone(),
            planned_at: reminder.planned_at,
            state: reminder.state,
        }
    }
}

/// What an action's update answers, through `changed_columns!`.
#[derive(sqlx::FromRow)]
struct Changed {
    #[sqlx(flatten)]
    reminder: Reminder,
    #[sqlx(flatten)]
    before: Fields,
}

#[derive(Serialize, ToSchema)]
pub struct Reminders {
    reminders: Vec<Reminder>,
    /// Pass as `cursor` for the next page. Null on the last page.
    #[schema(required = true)]
    next_cursor: Option<String>,
}

/// One place to publish a batch's text by hand, per 00020 D2.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ReminderInput {
    /// Where to publish, such as `Reddit`. It must hold a character other than
    /// whitespace, and no NUL character. Whitespace around it is dropped.
    network: String,
    /// The account to publish from, under the same rules as `network`.
    account: String,
    /// This place's own text, under the same rules as the shared one. The
    /// content does not change.
    body: Option<String>,
    /// When to publish, in a year from 0000 to 9999 in UTC. Defaults to the
    /// time of the request.
    #[serde(default, deserialize_with = "rfc3339")]
    planned_at: Option<DateTime<Utc>>,
}

impl ReminderInput {
    pub(crate) fn checked(self) -> Result<Self, ApiError> {
        Ok(Self {
            network: checked_name(&self.network)?.to_owned(),
            account: checked_name(&self.account)?.to_owned(),
            body: self.body.map(checked_body).transpose()?,
            planned_at: checked_time(self.planned_at)?,
        })
    }
}

pub(crate) async fn insert_reminder(
    db: &mut PgConnection,
    caller: &OrgCaller,
    id: &str,
    content_id: &str,
    shared: &str,
    input: &ReminderInput,
) -> Result<Reminder, ApiError> {
    let reminder: Reminder = sqlx::query_as(concat!(
        "INSERT INTO pipewhere.reminder
             (id, organization_id, content_id, network, account, body, planned_at, state)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, now()), 'waiting')
         RETURNING ",
        columns!()
    ))
    .bind(id)
    .bind(&caller.organization_id)
    .bind(content_id)
    .bind(&input.network)
    .bind(&input.account)
    .bind(input.body.as_deref().unwrap_or(shared))
    .bind(input.planned_at)
    .fetch_one(&mut *db)
    .await?;
    let fields = json!(Fields::from(&reminder));
    let subject = Subject::Reminder(id);
    log(db, caller, Action::Create, subject, Value::Null, fields).await?;
    Ok(reminder)
}

/// The reminders made from a content, in their request's order.
pub(crate) async fn reminders_of(
    db: impl PgExecutor<'_>,
    content_id: &str,
) -> Result<Vec<Reminder>, sqlx::Error> {
    sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM pipewhere.reminder WHERE content_id = $1 ORDER BY id"
    ))
    .bind(content_id)
    .fetch_all(db)
    .await
}

/// The organization's reminders with these ids, in no order.
pub(crate) async fn reminders_by_id(
    db: impl PgExecutor<'_>,
    organization_id: &str,
    ids: &[&str],
) -> Result<Vec<Reminder>, sqlx::Error> {
    sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM pipewhere.reminder WHERE organization_id = $1 AND id = ANY($2)"
    ))
    .bind(organization_id)
    .bind(ids)
    .fetch_all(db)
    .await
}

/// Ends a reminder whose post a member is recording, and answers its content.
/// Only one record can end it, per 00020 D4.
pub(crate) async fn finish_reminder(
    db: &mut PgConnection,
    organization_id: &str,
    reminder_id: &str,
) -> Result<String, ApiError> {
    if holds_nul(reminder_id) {
        return Err(ApiError::ReminderNotFound);
    }
    let finished = sqlx::query_scalar(
        "UPDATE pipewhere.reminder SET state = 'done'
         WHERE id = $1 AND organization_id = $2 AND state = 'waiting'
         RETURNING content_id",
    )
    .bind(reminder_id)
    .bind(organization_id)
    .fetch_optional(&mut *db)
    .await?;
    if let Some(content_id) = finished {
        return Ok(content_id);
    }
    Err(match exists(db, organization_id, reminder_id).await? {
        true => ApiError::StateConflict,
        false => ApiError::ReminderNotFound,
    })
}

async fn exists(
    db: &mut PgConnection,
    organization_id: &str,
    reminder_id: &str,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM pipewhere.reminder WHERE id = $1 AND organization_id = $2)",
    )
    .bind(reminder_id)
    .bind(organization_id)
    .fetch_one(db)
    .await
}

/// Ends an action: logs what its conditional update changed, and commits both.
async fn commit(
    mut tx: PgTransaction<'_>,
    caller: &OrgCaller,
    action: Action,
    reminder_id: &str,
    changed: Option<Changed>,
) -> Result<Json<Reminder>, ApiError> {
    let Some(Changed { reminder, before }) = changed else {
        return Err(
            match exists(&mut tx, &caller.organization_id, reminder_id).await? {
                true => ApiError::StateConflict,
                false => ApiError::NotFound,
            },
        );
    };
    let subject = Subject::Reminder(reminder_id);
    let after = json!(Fields::from(&reminder));
    log(&mut tx, caller, action, subject, json!(before), after).await?;
    tx.commit().await?;
    Ok(Json(reminder))
}

#[utoipa::path(
    get,
    path = "/v1/orgs/{organization_id}/reminders",
    params(
        ("organization_id" = String, Path),
        ("cursor" = Option<String>, Query, description = "The previous page's `next_cursor`. Send the same `tag` with it, because the cursor does not carry it."),
        ("tag" = Option<String>, Query, description = "Lists only what was made from content with this tag, spelled as `GET …/tags` lists it."),
    ),
    security(("bearer" = [])),
    responses(
        (status = 200, body = Reminders, description = "The `waiting` reminders, however late, the latest created first, 100 to a page"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member uses reminders, not an API key"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn list_reminders(
    State(state): State<AppState>,
    caller: OrgCaller,
    // A map cannot fail to deserialize, so no query string answers axum's
    // plain-text rejection.
    Query(query): Query<HashMap<String, String>>,
) -> Result<Json<Reminders>, ApiError> {
    caller.require_member()?;
    let (cursor, tag) = (query.get("cursor"), query.get("tag"));
    if [cursor, tag]
        .into_iter()
        .flatten()
        .any(|text| holds_nul(text))
    {
        return Ok(Json(Reminders {
            reminders: Vec::new(),
            next_cursor: None,
        }));
    }
    let mut reminders: Vec<Reminder> = sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM pipewhere.reminder
         WHERE organization_id = $1 AND state = 'waiting' AND ($2::text IS NULL OR id < $2)
             AND ",
        tagged!("$3", "content_id"),
        " ORDER BY id DESC LIMIT $4"
    ))
    .bind(&caller.organization_id)
    .bind(cursor)
    .bind(tag)
    .bind(PAGE_SIZE as i64 + 1)
    .fetch_all(&state.db)
    .await?;
    let next_cursor = (reminders.len() > PAGE_SIZE).then(|| {
        reminders.truncate(PAGE_SIZE);
        reminders[PAGE_SIZE - 1].id.clone()
    });
    Ok(Json(Reminders {
        reminders,
        next_cursor,
    }))
}

/// Omit a field to keep it as it is.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ReminderEdit {
    /// It must hold a character other than whitespace, and no NUL character.
    /// Whitespace around it is dropped.
    network: Option<String>,
    /// Under the same rules as `network`.
    account: Option<String>,
    /// It must hold a character other than whitespace, and no NUL character.
    body: Option<String>,
    /// In a year from 0000 to 9999 in UTC.
    #[serde(default, deserialize_with = "rfc3339")]
    planned_at: Option<DateTime<Utc>>,
    /// The `revision` the edit was written for. If the reminder has changed
    /// since, the answer is 409 and nothing is edited.
    expected_revision: Option<i64>,
}

#[utoipa::path(
    patch,
    path = "/v1/orgs/{organization_id}/reminders/{reminder_id}",
    params(("organization_id" = String, Path), ("reminder_id" = String, Path)),
    request_body = ReminderEdit,
    security(("bearer" = [])),
    responses(
        (status = 200, body = Reminder, description = "The edited reminder"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member uses reminders, not an API key"),
        (status = 404, body = ErrorBody, description = "No such reminder in the organization, or the caller is not in it"),
        (status = 409, body = ErrorBody, description = "The reminder is not `waiting`, or is not at the `expected_revision`"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "The request body is not a valid edit"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn update_reminder(
    State(state): State<AppState>,
    caller: OrgCaller,
    Path((_, reminder_id)): Path<(String, String)>,
    JsonBody(edit): JsonBody<ReminderEdit>,
) -> Result<Json<Reminder>, ApiError> {
    caller.require_member()?;
    let network = edit.network.as_deref().map(checked_name).transpose()?;
    let account = edit.account.as_deref().map(checked_name).transpose()?;
    let body = edit.body.map(checked_body).transpose()?;
    let planned_at = checked_time(edit.planned_at)?;
    if holds_nul(&reminder_id) {
        return Err(ApiError::NotFound);
    }
    let mut tx = state.db.begin().await?;
    let edited = sqlx::query_as(concat!(
        "UPDATE pipewhere.reminder
         SET network = COALESCE($3, network), account = COALESCE($4, account),
             body = COALESCE($5, body), planned_at = COALESCE($6, planned_at)
         WHERE id = $1 AND organization_id = $2 AND state = 'waiting'
             AND ($7::bigint IS NULL OR xmin::text::bigint = $7)
         RETURNING ",
        changed_columns!()
    ))
    .bind(&reminder_id)
    .bind(&caller.organization_id)
    .bind(network)
    .bind(account)
    .bind(body)
    .bind(planned_at)
    .bind(edit.expected_revision)
    .fetch_optional(&mut *tx)
    .await?;
    commit(tx, &caller, Action::Edit, &reminder_id, edited).await
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/reminders/{reminder_id}/cancel",
    params(("organization_id" = String, Path), ("reminder_id" = String, Path)),
    security(("bearer" = [])),
    responses(
        (status = 200, body = Reminder, description = "The cancelled reminder"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member uses reminders, not an API key"),
        (status = 404, body = ErrorBody, description = "No such reminder in the organization, or the caller is not in it"),
        (status = 409, body = ErrorBody, description = "The reminder is not `waiting`"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn cancel_reminder(
    State(state): State<AppState>,
    caller: OrgCaller,
    Path((_, reminder_id)): Path<(String, String)>,
) -> Result<Json<Reminder>, ApiError> {
    caller.require_member()?;
    if holds_nul(&reminder_id) {
        return Err(ApiError::NotFound);
    }
    let mut tx = state.db.begin().await?;
    let cancelled = sqlx::query_as(concat!(
        "UPDATE pipewhere.reminder SET state = 'cancelled'
         WHERE id = $1 AND organization_id = $2 AND state = 'waiting'
         RETURNING ",
        changed_columns!()
    ))
    .bind(&reminder_id)
    .bind(&caller.organization_id)
    .fetch_optional(&mut *tx)
    .await?;
    commit(tx, &caller, Action::Cancel, &reminder_id, cancelled).await
}
