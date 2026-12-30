use std::collections::{HashMap, HashSet};

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;

use crate::AppState;
use crate::access::OrgCaller;
use crate::contents::{checked_body, insert_content};
use crate::error::{ApiError, ErrorBody, JsonBody};
use crate::publications::{PAGE_SIZE, checked_time, holds_nul, rfc3339};
use crate::tags::{settled_tags, tagged};

/// Content that has no publication, reminder or manual record yet, with what is
/// planned for it.
/// Nothing goes out until a member publishes it.
#[derive(Serialize, ToSchema)]
pub struct Draft {
    content_id: String,
    organization_id: String,
    /// The text of every channel without its own.
    body: String,
    /// The time of every channel without its own.
    timing: Timing,
    /// Oldest channel first.
    channels: Vec<DraftChannel>,
    /// In the order they were saved.
    reminders: Vec<DraftReminder>,
    /// In alphabetical order.
    tags: Vec<String>,
    /// Differs after every change to the draft. Send it back as
    /// `expected_revision` to act only on what this answer shows. Its order
    /// means nothing.
    revision: i64,
}

#[derive(Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum When {
    #[default]
    Now,
    Later,
}

#[derive(Clone, Copy, Default, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Timing {
    when: When,
    /// Only for `later`, in a year from 0000 to 9999 in UTC. Null until the
    /// writer chooses a time. It may have passed.
    #[serde(default, deserialize_with = "rfc3339")]
    #[schema(required = true)]
    planned_at: Option<DateTime<Utc>>,
}

impl Timing {
    fn stored(later: bool, planned_at: Option<DateTime<Utc>>) -> Self {
        let when = if later { When::Later } else { When::Now };
        Self { when, planned_at }
    }

    fn checked(self) -> Result<Self, ApiError> {
        if self.when == When::Now && self.planned_at.is_some() {
            return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
        }
        checked_time(self.planned_at)?;
        Ok(self)
    }
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DraftChannel {
    channel_id: String,
    /// Whether the draft is meant for this channel. One that is not keeps its
    /// own text and time, for a writer who chooses it again.
    chosen: bool,
    /// This channel's own text. Null follows the draft's.
    #[schema(required = true)]
    body: Option<String>,
    /// This channel's own time. Null follows the draft's.
    #[schema(required = true)]
    timing: Option<Timing>,
}

/// A place to publish the draft by hand, per 00020 D3.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DraftReminder {
    /// It must hold no NUL character, and may be empty until the draft is
    /// published. Whitespace around it is dropped.
    network: String,
    /// Under the same rules as `network`.
    account: String,
    /// This place's own text. Null follows the draft's.
    #[schema(required = true)]
    body: Option<String>,
    /// This place's own time. Null follows the draft's.
    #[schema(required = true)]
    timing: Option<Timing>,
}

impl DraftReminder {
    fn checked(self) -> Result<Self, ApiError> {
        if holds_nul(&self.network) || holds_nul(&self.account) {
            return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
        }
        Ok(Self {
            network: self.network.trim().to_owned(),
            account: self.account.trim().to_owned(),
            body: self.body.map(checked_body).transpose()?,
            timing: self.timing.map(Timing::checked).transpose()?,
        })
    }
}

#[derive(Serialize, ToSchema)]
pub struct Drafts {
    drafts: Vec<Draft>,
    /// Pass as `cursor` for the next page. Null on the last page.
    #[schema(required = true)]
    next_cursor: Option<String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DraftInput {
    /// It must hold a character other than whitespace, and no NUL character.
    body: String,
    /// Defaults to `now`.
    #[serde(default)]
    timing: Timing,
    /// Each channel once. Defaults to none.
    #[serde(default)]
    channels: Vec<DraftChannel>,
    /// Defaults to none.
    #[serde(default)]
    reminders: Vec<DraftReminder>,
    /// Names to find the content by. Each must hold a character other than
    /// whitespace, and no comma or NUL character. Whitespace around it is
    /// dropped, and one already used in the organization keeps its spelling
    /// there. Defaults to none.
    tags: Option<Vec<String>>,
}

/// Replaces the draft's text and its whole plan, and its tags when given.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DraftChange {
    /// It must hold a character other than whitespace, and no NUL character.
    body: String,
    /// Defaults to `now`.
    #[serde(default)]
    timing: Timing,
    /// Each channel once. Defaults to none.
    #[serde(default)]
    channels: Vec<DraftChannel>,
    /// Defaults to none.
    #[serde(default)]
    reminders: Vec<DraftReminder>,
    /// Names to find the content by. Each must hold a character other than
    /// whitespace, and no comma or NUL character. Whitespace around it is
    /// dropped, and one already used in the organization keeps its spelling
    /// there. Defaults to the tags the draft has.
    tags: Option<Vec<String>>,
    /// The `revision` this change was written for.
    expected_revision: i64,
}

impl DraftInput {
    fn checked(self) -> Result<Self, ApiError> {
        let mut seen = HashSet::new();
        let mut channels = Vec::new();
        for channel in self.channels {
            if !seen.insert(channel.channel_id.clone()) {
                return Err(ApiError::InvalidBody(StatusCode::UNPROCESSABLE_ENTITY));
            }
            channels.push(DraftChannel {
                body: channel.body.map(checked_body).transpose()?,
                timing: channel.timing.map(Timing::checked).transpose()?,
                ..channel
            });
        }
        channels.sort_by(|a, b| a.channel_id.cmp(&b.channel_id));
        Ok(Self {
            body: checked_body(self.body)?,
            timing: self.timing.checked()?,
            channels,
            reminders: self
                .reminders
                .into_iter()
                .map(DraftReminder::checked)
                .collect::<Result<_, _>>()?,
            tags: self.tags,
        })
    }
}

// Content that nothing was made from. The clause goes after a condition.
macro_rules! nothing_made {
    () => {
        " AND NOT EXISTS (SELECT 1 FROM pipewhere.publication WHERE content_id = content.id)
          AND NOT EXISTS (SELECT 1 FROM pipewhere.reminder WHERE content_id = content.id)
          AND NOT EXISTS (SELECT 1 FROM pipewhere.manual_record WHERE content_id = content.id)"
    };
}
pub(crate) use nothing_made;

/// Stores a draft's text, and its tags when given, and ends its revision, per
/// 00017 D4. Refuses content that changed since `expected_revision` or that
/// something was already made from.
pub(crate) async fn claim_draft(
    db: &mut PgConnection,
    organization_id: &str,
    content_id: &str,
    expected_revision: i64,
    body: &str,
    tags: Option<&[String]>,
) -> Result<(), ApiError> {
    if holds_nul(content_id) {
        return Err(ApiError::NotFound);
    }
    // A claim that waited for another one finds the row's version changed.
    let claimed = sqlx::query(concat!(
        "UPDATE pipewhere.content SET body = $4, tags = COALESCE($5, tags)
         WHERE id = $1 AND organization_id = $2 AND xmin::text::bigint = $3",
        nothing_made!()
    ))
    .bind(content_id)
    .bind(organization_id)
    .bind(expected_revision)
    .bind(body)
    .bind(tags)
    .execute(&mut *db)
    .await?
    .rows_affected()
        == 1;
    if claimed {
        return Ok(());
    }
    sqlx::query("SELECT 1 FROM pipewhere.content WHERE id = $1 AND organization_id = $2")
        .bind(content_id)
        .bind(organization_id)
        .fetch_optional(db)
        .await?
        .ok_or(ApiError::NotFound)?;
    Err(ApiError::StateConflict)
}

/// Replaces what is planned for content the caller just wrote, and answers the
/// draft.
async fn store_plan(
    db: &mut PgConnection,
    organization_id: String,
    content_id: String,
    input: DraftInput,
) -> Result<Draft, ApiError> {
    sqlx::query(
        "INSERT INTO pipewhere.draft (content_id, later, planned_at) VALUES ($1, $2, $3)
         ON CONFLICT (content_id) DO UPDATE
         SET later = excluded.later, planned_at = excluded.planned_at",
    )
    .bind(&content_id)
    .bind(input.timing.when == When::Later)
    .bind(input.timing.planned_at)
    .execute(&mut *db)
    .await?;
    sqlx::query("DELETE FROM pipewhere.draft_channel WHERE content_id = $1")
        .bind(&content_id)
        .execute(&mut *db)
        .await?;
    for channel in &input.channels {
        if holds_nul(&channel.channel_id) {
            return Err(ApiError::ChannelNotFound);
        }
        let added = sqlx::query(
            "INSERT INTO pipewhere.draft_channel
                 (content_id, channel_id, chosen, body, later, planned_at)
             SELECT $1, id, $4, $5, $6, $7 FROM pipewhere.channel
             WHERE id = $2 AND organization_id = $3",
        )
        .bind(&content_id)
        .bind(&channel.channel_id)
        .bind(&organization_id)
        .bind(channel.chosen)
        .bind(&channel.body)
        .bind(channel.timing.map(|timing| timing.when == When::Later))
        .bind(channel.timing.and_then(|timing| timing.planned_at))
        .execute(&mut *db)
        .await?
        .rows_affected();
        if added == 0 {
            return Err(ApiError::ChannelNotFound);
        }
    }
    sqlx::query("DELETE FROM pipewhere.draft_reminder WHERE content_id = $1")
        .bind(&content_id)
        .execute(&mut *db)
        .await?;
    for (position, place) in (0i32..).zip(&input.reminders) {
        sqlx::query(
            "INSERT INTO pipewhere.draft_reminder
                 (content_id, position, network, account, body, later, planned_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(&content_id)
        .bind(position)
        .bind(&place.network)
        .bind(&place.account)
        .bind(&place.body)
        .bind(place.timing.map(|timing| timing.when == When::Later))
        .bind(place.timing.and_then(|timing| timing.planned_at))
        .execute(&mut *db)
        .await?;
    }
    let (tags, revision) =
        sqlx::query_as("SELECT tags, xmin::text::bigint FROM pipewhere.content WHERE id = $1")
            .bind(&content_id)
            .fetch_one(db)
            .await?;
    Ok(Draft {
        content_id,
        organization_id,
        body: input.body,
        timing: input.timing,
        channels: input.channels,
        reminders: input.reminders,
        tags,
        revision,
    })
}

#[derive(sqlx::FromRow)]
struct DraftRow {
    content_id: String,
    body: String,
    tags: Vec<String>,
    later: bool,
    planned_at: Option<DateTime<Utc>>,
    revision: i64,
}

#[derive(sqlx::FromRow)]
struct ChannelRow {
    content_id: String,
    channel_id: String,
    chosen: bool,
    body: Option<String>,
    later: Option<bool>,
    planned_at: Option<DateTime<Utc>>,
}

#[derive(sqlx::FromRow)]
struct ReminderRow {
    content_id: String,
    network: String,
    account: String,
    body: Option<String>,
    later: Option<bool>,
    planned_at: Option<DateTime<Utc>>,
}

#[utoipa::path(
    get,
    path = "/v1/orgs/{organization_id}/drafts",
    params(
        ("organization_id" = String, Path),
        ("cursor" = Option<String>, Query, description = "The previous page's `next_cursor`. Send the same `tag` with it, because the cursor does not carry it."),
        ("tag" = Option<String>, Query, description = "Lists only what was made from content with this tag, spelled as `GET …/tags` lists it."),
    ),
    security(("bearer" = [])),
    responses(
        (status = 200, body = Drafts, description = "The organization's content that has no publication, reminder or manual record yet, newest first, 100 to a page"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member uses drafts, not an API key"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn list_drafts(
    State(state): State<AppState>,
    caller: OrgCaller,
    // A map cannot fail to deserialize, so no query string answers axum's
    // plain-text rejection.
    Query(query): Query<HashMap<String, String>>,
) -> Result<Json<Drafts>, ApiError> {
    caller.require_member()?;
    let (cursor, tag) = (query.get("cursor"), query.get("tag"));
    if [cursor, tag]
        .into_iter()
        .flatten()
        .any(|text| holds_nul(text))
    {
        return Ok(Json(Drafts {
            drafts: Vec::new(),
            next_cursor: None,
        }));
    }
    // One snapshot, so a plan is never listed under another version's revision.
    let mut tx = state
        .db
        .begin_with("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .await?;
    let mut rows: Vec<DraftRow> = sqlx::query_as(concat!(
        "SELECT content.id AS content_id, content.body, content.tags, COALESCE(draft.later, false) AS later,
             draft.planned_at, content.xmin::text::bigint AS revision
         FROM pipewhere.content LEFT JOIN pipewhere.draft ON draft.content_id = content.id
         WHERE content.organization_id = $1 AND ($2::text IS NULL OR content.id < $2) AND ",
        tagged!("$3", "content.id"),
        nothing_made!(),
        " ORDER BY content.id DESC LIMIT $4",
    ))
    .bind(&caller.organization_id)
    .bind(cursor)
    .bind(tag)
    .bind(PAGE_SIZE as i64 + 1)
    .fetch_all(&mut *tx)
    .await?;
    let next_cursor = (rows.len() > PAGE_SIZE).then(|| {
        rows.truncate(PAGE_SIZE);
        rows[PAGE_SIZE - 1].content_id.clone()
    });
    let ids: Vec<&str> = rows.iter().map(|row| row.content_id.as_str()).collect();
    let planned: Vec<ChannelRow> = sqlx::query_as(
        "SELECT content_id, channel_id, chosen, body, later, planned_at FROM pipewhere.draft_channel
         WHERE content_id = ANY($1) ORDER BY channel_id",
    )
    .bind(&ids)
    .fetch_all(&mut *tx)
    .await?;
    let mut channels: HashMap<String, Vec<DraftChannel>> = HashMap::new();
    for row in planned {
        channels
            .entry(row.content_id)
            .or_default()
            .push(DraftChannel {
                channel_id: row.channel_id,
                chosen: row.chosen,
                body: row.body,
                timing: row.later.map(|later| Timing::stored(later, row.planned_at)),
            });
    }
    let places: Vec<ReminderRow> = sqlx::query_as(
        "SELECT content_id, network, account, body, later, planned_at
         FROM pipewhere.draft_reminder WHERE content_id = ANY($1) ORDER BY position",
    )
    .bind(ids)
    .fetch_all(&mut *tx)
    .await?;
    let mut reminders: HashMap<String, Vec<DraftReminder>> = HashMap::new();
    for row in places {
        reminders
            .entry(row.content_id)
            .or_default()
            .push(DraftReminder {
                network: row.network,
                account: row.account,
                body: row.body,
                timing: row.later.map(|later| Timing::stored(later, row.planned_at)),
            });
    }
    let drafts = rows
        .into_iter()
        .map(|row| Draft {
            channels: channels.remove(&row.content_id).unwrap_or_default(),
            reminders: reminders.remove(&row.content_id).unwrap_or_default(),
            content_id: row.content_id,
            organization_id: caller.organization_id.clone(),
            body: row.body,
            tags: row.tags,
            timing: Timing::stored(row.later, row.planned_at),
            revision: row.revision,
        })
        .collect();
    Ok(Json(Drafts {
        drafts,
        next_cursor,
    }))
}

#[utoipa::path(
    post,
    path = "/v1/orgs/{organization_id}/drafts",
    params(("organization_id" = String, Path)),
    request_body = DraftInput,
    security(("bearer" = [])),
    responses(
        (status = 201, body = Draft, description = "The draft was saved as new content"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member uses drafts, not an API key"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "Nothing was saved. The request body is not a valid draft, or names a channel not in the organization"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn create_draft(
    State(state): State<AppState>,
    caller: OrgCaller,
    JsonBody(input): JsonBody<DraftInput>,
) -> Result<(StatusCode, Json<Draft>), ApiError> {
    caller.require_member()?;
    let input = input.checked()?;
    let organization_id = &caller.organization_id;
    let mut tx = state.db.begin().await?;
    let tags = settled_tags(&mut tx, organization_id, None, input.tags.as_deref()).await?;
    let tags = tags.unwrap_or_default();
    let content_id = insert_content(&mut tx, organization_id, &input.body, &tags).await?;
    let draft = store_plan(&mut tx, caller.organization_id, content_id, input).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(draft)))
}

#[utoipa::path(
    patch,
    path = "/v1/orgs/{organization_id}/drafts/{content_id}",
    params(("organization_id" = String, Path), ("content_id" = String, Path)),
    request_body = DraftChange,
    security(("bearer" = [])),
    responses(
        (status = 200, body = Draft, description = "The draft as saved"),
        (status = 400, body = ErrorBody, description = "The request body is not JSON"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member uses drafts, not an API key"),
        (status = 404, body = ErrorBody, description = "No such content in the organization, or the caller is not in it"),
        (status = 409, body = ErrorBody, description = "The draft is not at the `expected_revision`, or was already published, planned or recorded"),
        (status = 413, body = ErrorBody, description = "The request body is over 2 MB"),
        (status = 415, body = ErrorBody, description = "The request body is not sent as application/json"),
        (status = 422, body = ErrorBody, description = "Nothing was saved. The request body is not a valid draft, or names a channel not in the organization"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn update_draft(
    State(state): State<AppState>,
    caller: OrgCaller,
    Path((_, content_id)): Path<(String, String)>,
    JsonBody(change): JsonBody<DraftChange>,
) -> Result<Json<Draft>, ApiError> {
    caller.require_member()?;
    let input = DraftInput {
        body: change.body,
        timing: change.timing,
        channels: change.channels,
        reminders: change.reminders,
        tags: change.tags,
    }
    .checked()?;
    let organization_id = &caller.organization_id;
    if holds_nul(&content_id) {
        return Err(ApiError::NotFound);
    }
    let mut tx = state.db.begin().await?;
    let open = Some(content_id.as_str());
    let tags = settled_tags(&mut tx, organization_id, open, input.tags.as_deref()).await?;
    claim_draft(
        &mut tx,
        organization_id,
        &content_id,
        change.expected_revision,
        &input.body,
        tags.as_deref(),
    )
    .await?;
    let draft = store_plan(&mut tx, caller.organization_id, content_id, input).await?;
    tx.commit().await?;
    Ok(Json(draft))
}
