use std::collections::{BTreeMap, HashMap};

use axum::Json;
use axum::extract::{Query, State};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgConnection;
use utoipa::ToSchema;

use crate::AppState;
use crate::access::OrgCaller;
use crate::error::{ApiError, ErrorBody};
use crate::ids::new_id;
use crate::publications::{PAGE_SIZE, Publication, holds_nul, publications_by_id};
use crate::reminders::{Reminder, reminders_by_id};

#[derive(Clone, Copy, Debug, Serialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum Action {
    /// A publication or a reminder was created, or a post published by hand was
    /// recorded.
    Create,
    Edit,
    Cancel,
    Approve,
    /// A failed publication was sent again.
    Retry,
    /// A person said what happened to an unknown outcome.
    Resolve,
    /// The record of a post published by hand was removed.
    Remove,
}

/// A field's value before and after an action. Null when it had none.
#[derive(Serialize, Deserialize, ToSchema)]
pub struct Change {
    from: Value,
    to: Value,
}

type Changes = BTreeMap<String, Change>;

/// One action by a member or an API key. What Postwhere did itself, such as
/// sending a publication, is in the publication's attempts.
#[derive(Serialize, ToSchema, sqlx::FromRow)]
pub struct ActivityEntry {
    id: String,
    /// The publication acted on. Null for a manual record or a reminder.
    #[schema(required = true)]
    publication_id: Option<String>,
    /// The manual record acted on, which may be gone.
    #[schema(required = true)]
    manual_record_id: Option<String>,
    /// The reminder acted on, or the one that recording a post finished.
    #[schema(required = true)]
    reminder_id: Option<String>,
    action: Action,
    /// A member's user id, starting `usr_`, or an API key's id, starting `key_`.
    actor_id: String,
    at: DateTime<Utc>,
    /// The fields the action changed, by the names the publication, manual record
    /// or reminder gives them.
    #[sqlx(json)]
    #[schema(value_type = HashMap<String, Change>)]
    changes: Changes,
}

#[derive(Serialize, ToSchema)]
pub struct Activity {
    activity: Vec<ActivityEntry>,
    /// Each publication the entries name, once, as it is now.
    publications: Vec<Publication>,
    /// Each reminder the entries name, once, as it is now.
    reminders: Vec<Reminder>,
    /// Pass as `cursor` for the next page. Null on the last page.
    #[schema(required = true)]
    next_cursor: Option<String>,
}

pub(crate) enum Subject<'a> {
    Publication(&'a str),
    /// With the reminder it finishes, if any.
    ManualRecord(&'a str, Option<&'a str>),
    Reminder(&'a str),
}

/// Writes an action's one row, per 00010 D3 and D9. `before` and `after` hold
/// the subject's fields as JSON objects, or null where it did not exist. An
/// edit that changes no field writes nothing.
pub(crate) async fn log(
    db: &mut PgConnection,
    caller: &OrgCaller,
    action: Action,
    subject: Subject<'_>,
    before: Value,
    after: Value,
) -> Result<(), sqlx::Error> {
    let changes = changes(&before, &after);
    if changes.is_empty() {
        return Ok(());
    }
    let (publication_id, manual_record_id, reminder_id) = match subject {
        Subject::Publication(id) => (Some(id), None, None),
        Subject::ManualRecord(id, reminder_id) => (None, Some(id), reminder_id),
        Subject::Reminder(id) => (None, None, Some(id)),
    };
    sqlx::query(
        "INSERT INTO pipewhere.activity
             (id, organization_id, publication_id, manual_record_id, reminder_id, action,
              actor_id, changes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    )
    .bind(new_id("activity"))
    .bind(&caller.organization_id)
    .bind(publication_id)
    .bind(manual_record_id)
    .bind(reminder_id)
    .bind(action)
    .bind(caller.actor.id())
    .bind(sqlx::types::Json(changes))
    .execute(db)
    .await?;
    Ok(())
}

fn changes(before: &Value, after: &Value) -> Changes {
    [before, after]
        .into_iter()
        .filter_map(Value::as_object)
        .flat_map(|fields| fields.keys())
        // Indexing an object without the field, or null, gives null.
        .filter(|field| before[field.as_str()] != after[field.as_str()])
        .map(|field| {
            let change = Change {
                from: before[field.as_str()].clone(),
                to: after[field.as_str()].clone(),
            };
            (field.clone(), change)
        })
        .collect()
}

#[utoipa::path(
    get,
    path = "/v1/orgs/{organization_id}/activity",
    params(
        ("organization_id" = String, Path),
        ("publication_id" = Option<String>, Query, description = "Lists only the actions on this publication."),
        ("cursor" = Option<String>, Query, description = "The previous page's `next_cursor`. Send the same `publication_id` with it, because the cursor does not carry it."),
    ),
    security(("bearer" = [])),
    responses(
        (status = 200, body = Activity, description = "What members and API keys did to publications, manual records and reminders, newest first, 100 to a page. Actions from before the log existed are missing"),
        (status = 401, body = ErrorBody, description = "No valid access token"),
        (status = 403, body = ErrorBody, description = "Only a member reads the activity log, not an API key"),
        (status = 404, body = ErrorBody, description = "No such organization, or the caller is not in it"),
        (status = 500, body = ErrorBody, description = "A database query failed"),
        (status = 503, body = ErrorBody, description = "Auth's signing keys could not be fetched"),
    )
)]
pub async fn list_activity(
    State(state): State<AppState>,
    caller: OrgCaller,
    // A map cannot fail to deserialize, so no query string answers axum's
    // plain-text rejection.
    Query(query): Query<HashMap<String, String>>,
) -> Result<Json<Activity>, ApiError> {
    caller.require_member()?;
    let (publication_id, cursor) = (query.get("publication_id"), query.get("cursor"));
    if [publication_id, cursor]
        .into_iter()
        .flatten()
        .any(|id| holds_nul(id))
    {
        return Ok(Json(Activity {
            activity: Vec::new(),
            publications: Vec::new(),
            reminders: Vec::new(),
            next_cursor: None,
        }));
    }
    let mut activity: Vec<ActivityEntry> = sqlx::query_as(
        "SELECT id, publication_id, manual_record_id, reminder_id, action, actor_id, at, changes
         FROM pipewhere.activity
         WHERE organization_id = $1 AND ($2::text IS NULL OR publication_id = $2)
             AND ($3::text IS NULL OR id < $3)
         ORDER BY id DESC LIMIT $4",
    )
    .bind(&caller.organization_id)
    .bind(publication_id)
    .bind(cursor)
    .bind(PAGE_SIZE as i64 + 1)
    .fetch_all(&state.db)
    .await?;
    let next_cursor = (activity.len() > PAGE_SIZE).then(|| {
        activity.truncate(PAGE_SIZE);
        activity[PAGE_SIZE - 1].id.clone()
    });
    let named = |id: fn(&ActivityEntry) -> &Option<String>| -> Vec<&str> {
        activity
            .iter()
            .filter_map(|entry| id(entry).as_deref())
            .collect()
    };
    let organization_id = &caller.organization_id;
    let publications = named(|entry| &entry.publication_id);
    let publications = publications_by_id(&state.db, organization_id, &publications).await?;
    let reminders = named(|entry| &entry.reminder_id);
    let reminders = reminders_by_id(&state.db, organization_id, &reminders).await?;
    Ok(Json(Activity {
        activity,
        publications,
        reminders,
        next_cursor,
    }))
}
