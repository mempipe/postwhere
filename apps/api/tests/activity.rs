//! The activity log, per 00010 D2, D3, and D8 to D10.

mod support;

use std::collections::BTreeSet;

use postwhere_api::ids::new_id;
use reqwest::{Method, Response, StatusCode};
use serde_json::{Value, json};
use support::{Instance, User, ok_json, refusal};

struct Organization {
    id: String,
    owner: User,
    key_id: String,
    token: String,
    key_token: String,
    channels: [String; 2],
}

async fn organization(instance: &Instance) -> Organization {
    let owner = instance.sign_up("owner@example.com").await;
    let id = instance.create_organization(&owner, "company").await;
    let key = instance.create_key(&owner, &id).await;
    let channels = [new_id("channel"), new_id("channel")];
    for channel_id in &channels {
        sqlx::query(
            "INSERT INTO pipewhere.channel (id, organization_id, provider) VALUES ($1, $2, 'mastodon')",
        )
        .bind(channel_id)
        .bind(&id)
        .execute(&instance.api_db)
        .await
        .unwrap();
    }
    Organization {
        token: instance.session_token(&owner).await,
        key_token: instance.key_token(&key).await,
        key_id: key.id,
        id,
        owner,
        channels,
    }
}

impl Organization {
    async fn send(
        &self,
        instance: &Instance,
        method: Method,
        rest: &str,
        token: &str,
        key: &str,
        body: Value,
    ) -> Response {
        instance
            .request(method, &format!("/v1/orgs/{}{rest}", self.id), Some(token))
            .header("idempotency-key", key)
            .json(&body)
            .send()
            .await
            .unwrap()
    }

    /// Sends a member's request that must succeed.
    async fn act(&self, instance: &Instance, method: Method, rest: &str, body: Value) -> Value {
        let sent = self
            .send(instance, method, rest, &self.token, &new_key(), body)
            .await;
        ok_json(sent).await
    }

    async fn create(&self, instance: &Instance, token: &str, body: &str) -> String {
        let body = json!({ "channel_id": self.channels[0], "body": body });
        let created = self
            .send(
                instance,
                Method::POST,
                "/publications",
                token,
                &new_key(),
                body,
            )
            .await;
        ok_json(created).await["id"].as_str().unwrap().to_owned()
    }

    async fn activity(&self, instance: &Instance, query: &str) -> Value {
        let path = format!("/v1/orgs/{}/activity{query}", self.id);
        ok_json(instance.get(&path, Some(&self.token)).await).await
    }

    /// One publication's entries, the oldest first.
    async fn history(&self, instance: &Instance, publication_id: &str) -> Vec<Value> {
        let page = self
            .activity(instance, &format!("?publication_id={publication_id}"))
            .await;
        let mut entries = page["activity"].as_array().unwrap().clone();
        entries.reverse();
        entries
    }
}

fn new_key() -> String {
    uuid::Uuid::now_v7().simple().to_string()
}

fn record() -> Value {
    json!({
        "network": "Reddit",
        "account": "u/acme",
        "body": "We are live!",
        "published_at": "2026-12-01T09:30:00Z",
        "remote_url": "https://www.reddit.com/r/acme/comments/1",
    })
}

/// What Worker does to a publication, which the log leaves out.
async fn worker_leaves(instance: &Instance, publication_id: &str, state: &str) {
    sqlx::query("UPDATE pipewhere.publication SET state = $2 WHERE id = $1")
        .bind(publication_id)
        .bind(state)
        .execute(&instance.api_db)
        .await
        .unwrap();
}

async fn count(instance: &Instance) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM pipewhere.activity")
        .fetch_one(&instance.admin)
        .await
        .unwrap()
}

/// 00010 D3's check, and D9's and 00020 D7's: an endpoint added later under one
/// of these paths fails here until it is covered.
#[tokio::test]
async fn every_action_endpoint_writes_exactly_one_row() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let schema = ok_json(instance.get("/v1/openapi.json", None).await).await;
    let mut uncovered: BTreeSet<String> = schema["paths"]
        .as_object()
        .unwrap()
        .iter()
        .filter(|(path, _)| {
            ["/publications", "/manual-records", "/reminders"]
                .iter()
                .any(|subject| path.contains(subject))
        })
        .flat_map(|(path, item)| {
            item.as_object()
                .unwrap()
                .keys()
                .filter(|method| ["post", "put", "patch", "delete"].contains(&method.as_str()))
                .map(move |method| {
                    let (_, rest) = path.split_once("{organization_id}").unwrap();
                    format!("{method} {rest}")
                })
        })
        .collect();

    let publication = "/publications/{publication_id}";
    let create = json!({ "channel_id": org.channels[0], "body": "Hello" });
    let batch = json!({ "body": "Hello", "publications": [{ "channel_id": org.channels[0] }] });
    for (endpoint, from, body, action) in [
        ("post /publications", None, create, "create"),
        ("post /publications/batch", None, batch, "create"),
        (
            &format!("patch {publication}"),
            Some("scheduled"),
            json!({ "body": "Edited" }),
            "edit",
        ),
        (
            &format!("post {publication}/cancel"),
            Some("scheduled"),
            json!({}),
            "cancel",
        ),
        (
            &format!("post {publication}/approve"),
            Some("awaiting_approval"),
            json!({}),
            "approve",
        ),
        (
            &format!("post {publication}/retry"),
            Some("failed"),
            json!({}),
            "retry",
        ),
        (
            &format!("post {publication}/resolve"),
            Some("outcome_unknown"),
            json!({ "outcome": "failed" }),
            "resolve",
        ),
        ("post /manual-records", None, record(), "create"),
        (
            "delete /manual-records/{manual_record_id}",
            None,
            json!({}),
            "remove",
        ),
        (
            "patch /reminders/{reminder_id}",
            None,
            json!({ "body": "Edited" }),
            "edit",
        ),
        (
            "post /reminders/{reminder_id}/cancel",
            None,
            json!({}),
            "cancel",
        ),
    ] {
        let mut rest = endpoint.split_once(' ').unwrap().1.to_owned();
        if let Some(state) = from {
            let id = org.create(&instance, &org.token, "Hello").await;
            worker_leaves(&instance, &id, state).await;
            rest = rest.replace("{publication_id}", &id);
        }
        if action == "remove" {
            let recorded = org
                .act(&instance, Method::POST, "/manual-records", record())
                .await;
            rest = rest.replace("{manual_record_id}", recorded["id"].as_str().unwrap());
        }
        if rest.contains("{reminder_id}") {
            let place = json!({ "network": "Reddit", "account": "u/acme" });
            let batch = json!({ "body": "Hello", "publications": [], "reminders": [place] });
            let planned = org
                .act(&instance, Method::POST, "/publications/batch", batch)
                .await;
            let id = planned["reminders"][0]["id"].as_str().unwrap();
            rest = rest.replace("{reminder_id}", id);
        }
        let method = endpoint.split_once(' ').unwrap().0.to_uppercase();
        let before = count(&instance).await;
        org.act(&instance, method.parse().unwrap(), &rest, body)
            .await;
        assert_eq!(count(&instance).await, before + 1, "{endpoint}");
        let newest = &org.activity(&instance, "").await["activity"][0];
        assert_eq!(newest["action"], action, "{endpoint}");
        assert_eq!(newest["actor_id"], org.owner.id, "{endpoint}");
        assert!(uncovered.remove(endpoint), "{endpoint} is in the schema");
    }
    assert_eq!(uncovered, BTreeSet::new(), "each action has a case above");
    instance.close().await;
}

#[tokio::test]
async fn a_publications_history_says_who_did_what_and_what_changed() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let teammate = instance.sign_up("teammate@example.com").await;
    instance
        .add_member(
            &org.owner,
            &org.id,
            &teammate,
            "teammate@example.com",
            "member",
        )
        .await;
    let teammate_token = instance.session_token(&teammate).await;

    let request = json!({
        "channel_id": org.channels[0],
        "body": "An agent wrote this",
        "planned_at": "2027-01-05T09:00:00Z",
    });
    let created = org
        .send(
            &instance,
            Method::POST,
            "/publications",
            &org.key_token,
            &new_key(),
            request,
        )
        .await;
    let id = ok_json(created).await["id"].as_str().unwrap().to_owned();
    let path = format!("/publications/{id}");
    let edit = json!({ "body": "A person fixed this", "planned_at": "2027-01-06T09:00:00Z" });
    org.act(&instance, Method::PATCH, &path, edit).await;
    let approved = org
        .send(
            &instance,
            Method::POST,
            &format!("{path}/approve"),
            &teammate_token,
            &new_key(),
            json!({}),
        )
        .await;
    ok_json(approved).await;
    worker_leaves(&instance, &id, "failed").await;
    // Web's "Send again" saves the text first, also when nobody touched it.
    let same = json!({ "body": "A person fixed this" });
    org.act(&instance, Method::PATCH, &path, same).await;
    let later = json!({ "planned_at": "2027-01-07T09:00:00Z" });
    org.act(&instance, Method::POST, &format!("{path}/retry"), later)
        .await;
    worker_leaves(&instance, &id, "outcome_unknown").await;
    let found = json!({ "outcome": "published", "remote_url": "https://example.com/1" });
    let now = org
        .act(&instance, Method::POST, &format!("{path}/resolve"), found)
        .await;

    let history = org.history(&instance, &id).await;
    let told: Vec<Value> = history
        .iter()
        .map(|entry| json!([entry["action"], entry["actor_id"], entry["changes"]]))
        .collect();
    let owner = &org.owner.id;
    assert_eq!(
        Value::from(told),
        json!([
            ["create", org.key_id, {
                "body": { "from": null, "to": "An agent wrote this" },
                "planned_at": { "from": null, "to": "2027-01-05T09:00:00Z" },
                "state": { "from": null, "to": "awaiting_approval" },
                "tolerance_seconds": { "from": null, "to": now["tolerance_seconds"] },
            }],
            ["edit", owner, {
                "body": { "from": "An agent wrote this", "to": "A person fixed this" },
                "planned_at": { "from": "2027-01-05T09:00:00Z", "to": "2027-01-06T09:00:00Z" },
            }],
            ["approve", teammate.id, {
                "state": { "from": "awaiting_approval", "to": "scheduled" },
            }],
            ["retry", owner, {
                "planned_at": { "from": "2027-01-06T09:00:00Z", "to": "2027-01-07T09:00:00Z" },
                "state": { "from": "failed", "to": "scheduled" },
            }],
            ["resolve", owner, {
                "remote_url": { "from": null, "to": "https://example.com/1" },
                "state": { "from": "outcome_unknown", "to": "published" },
            }],
        ])
    );
    for entry in &history {
        assert!(entry["id"].as_str().unwrap().starts_with("act_"));
        assert_eq!(entry["publication_id"], id);
        assert_eq!(entry["manual_record_id"], Value::Null);
    }
    let page = org.activity(&instance, "").await;
    assert_eq!(page["publications"], json!([now]), "once, as it is now");
    instance.close().await;
}

#[tokio::test]
async fn a_batch_logs_each_publication_it_creates() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let batch = json!({
        "body": "Shared",
        "publications": [
            { "channel_id": org.channels[0] },
            { "channel_id": org.channels[1], "body": "Its own" },
        ],
    });
    let created = org
        .act(&instance, Method::POST, "/publications/batch", batch)
        .await;
    assert_eq!(count(&instance).await, 2);
    for (index, body) in ["Shared", "Its own"].into_iter().enumerate() {
        let id = created["publications"][index]["id"].as_str().unwrap();
        let history = org.history(&instance, id).await;
        assert_eq!(history.len(), 1);
        assert_eq!(history[0]["changes"]["body"]["to"], body);
        assert_eq!(history[0]["changes"]["state"]["to"], "scheduled");
    }
    instance.close().await;
}

#[tokio::test]
async fn a_removed_record_can_still_be_read_in_the_log() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let recorded = org
        .act(&instance, Method::POST, "/manual-records", record())
        .await;
    let rest = format!("/manual-records/{}", recorded["id"].as_str().unwrap());
    org.act(&instance, Method::DELETE, &rest, json!({})).await;

    let page = org.activity(&instance, "").await;
    assert_eq!(page["publications"], json!([]));
    let (removed, created) = (&page["activity"][0], &page["activity"][1]);
    assert_eq!(
        (&removed["action"], &created["action"]),
        (&json!("remove"), &json!("create"))
    );
    let mut fields = record();
    fields["reported_by"] = json!(org.owner.id);
    for (field, value) in fields.as_object().unwrap() {
        assert_eq!(
            created["changes"][field],
            json!({ "from": null, "to": value })
        );
        assert_eq!(
            removed["changes"][field],
            json!({ "from": value, "to": null })
        );
    }
    for entry in [removed, created] {
        assert_eq!(entry["changes"].as_object().unwrap().len(), 6);
        assert_eq!(entry["manual_record_id"], recorded["id"]);
        assert_eq!(entry["publication_id"], Value::Null);
    }
    instance.close().await;
}

#[tokio::test]
async fn a_refused_or_repeated_request_logs_nothing() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let key = new_key();
    let create = json!({ "channel_id": org.channels[0], "body": "Hello" });
    let batch = json!({ "body": "Hello", "publications": [{ "channel_id": org.channels[1] }] });
    let batch_key = new_key();
    let mut ids = Vec::new();
    for _ in 0..2 {
        let created = org
            .send(
                &instance,
                Method::POST,
                "/publications",
                &org.key_token,
                &key,
                create.clone(),
            )
            .await;
        ids.push(ok_json(created).await["id"].as_str().unwrap().to_owned());
        let created = org
            .send(
                &instance,
                Method::POST,
                "/publications/batch",
                &org.token,
                &batch_key,
                batch.clone(),
            )
            .await;
        ok_json(created).await;
    }
    assert_eq!(count(&instance).await, 2, "a repeat creates nothing");
    let path = format!("/publications/{}", ids[0]);

    let stale = json!({ "body": "Late", "expected_revision": 1 });
    let missing = format!("/publications/{}", new_id("publication"));
    let unknown_channel = json!({ "channel_id": new_id("channel"), "body": "Hello" });
    let gone = format!("/manual-records/{}", new_id("manual_record"));
    for (method, rest, token, body, status) in [
        (Method::PATCH, path.clone(), &org.token, stale, 409),
        (
            Method::POST,
            format!("{path}/approve"),
            &org.key_token,
            json!({}),
            403,
        ),
        (
            Method::POST,
            format!("{path}/retry"),
            &org.token,
            json!({}),
            409,
        ),
        (
            Method::POST,
            format!("{missing}/cancel"),
            &org.token,
            json!({}),
            404,
        ),
        (
            Method::POST,
            "/publications".into(),
            &org.token,
            unknown_channel,
            422,
        ),
        (Method::DELETE, gone, &org.token, json!({}), 404),
    ] {
        let refused = org
            .send(&instance, method, &rest, token, &new_key(), body)
            .await;
        assert_eq!(refused.status(), status, "{rest}");
    }
    assert_eq!(count(&instance).await, 2, "a refusal changes nothing");

    worker_leaves(&instance, &ids[0], "failed").await;
    let key = new_key();
    for _ in 0..2 {
        let retried = org
            .send(
                &instance,
                Method::POST,
                &format!("{path}/retry"),
                &org.token,
                &key,
                json!({}),
            )
            .await;
        ok_json(retried).await;
    }
    assert_eq!(count(&instance).await, 3, "a repeated retry is one retry");
    instance.close().await;
}

/// The value an entry says was replaced is the one the action replaced, also
/// when another change commits while the action waits for the row.
#[tokio::test]
async fn an_entry_starts_from_what_the_action_replaced() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let id = org.create(&instance, &org.token, "First").await;
    let mut held = instance.api_db.begin().await.unwrap();
    sqlx::query("UPDATE pipewhere.publication SET body = 'Second' WHERE id = $1")
        .bind(&id)
        .execute(&mut *held)
        .await
        .unwrap();
    let rest = format!("/publications/{id}");
    let edit = org.act(&instance, Method::PATCH, &rest, json!({ "body": "Third" }));
    let commit = async {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        held.commit().await.unwrap();
    };
    tokio::join!(edit, commit);
    assert_eq!(
        org.history(&instance, &id).await[1]["changes"],
        json!({ "body": { "from": "Second", "to": "Third" } })
    );
    instance.close().await;
}

#[tokio::test]
async fn only_the_organizations_members_read_its_log() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let id = org.create(&instance, &org.token, "Private").await;
    let stranger = instance.sign_up("stranger@example.com").await;
    let other = instance.create_organization(&stranger, "other").await;
    let stranger_token = instance.session_token(&stranger).await;

    let path = format!("/v1/orgs/{}/activity", org.id);
    for (token, status, code) in [
        (None, StatusCode::UNAUTHORIZED, "unauthorized"),
        (Some(&org.key_token), StatusCode::FORBIDDEN, "forbidden"),
        (Some(&stranger_token), StatusCode::NOT_FOUND, "not_found"),
    ] {
        let response = instance.get(&path, token.map(String::as_str)).await;
        assert_eq!(refusal(response).await, (status, code.to_owned()));
    }
    let empty = json!({ "activity": [], "publications": [], "reminders": [], "next_cursor": null });
    for query in ["".to_owned(), format!("?publication_id={id}")] {
        let path = format!("/v1/orgs/{other}/activity{query}");
        let page = ok_json(instance.get(&path, Some(&stranger_token)).await).await;
        assert_eq!(page, empty, "{query}");
    }
    for query in ["?publication_id=%00", "?cursor=%00"] {
        assert_eq!(org.activity(&instance, query).await, empty, "{query}");
    }
    instance.close().await;
}

#[tokio::test]
async fn the_log_is_read_newest_first_a_page_at_a_time() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let id = org.create(&instance, &org.token, "Hello").await;
    let other = org.create(&instance, &org.token, "Another").await;
    for number in 0..100 {
        sqlx::query(
            "INSERT INTO pipewhere.activity
                 (id, organization_id, publication_id, action, actor_id, changes)
             VALUES ($1, $2, $3, 'edit', $4, jsonb_build_object('number', jsonb_build_object('from', null, 'to', $5::int)))",
        )
        .bind(new_id("activity"))
        .bind(&org.id)
        .bind(&id)
        .bind(&org.owner.id)
        .bind(number)
        .execute(&instance.api_db)
        .await
        .unwrap();
    }
    for (query, last) in [
        ("?".to_owned(), vec![json!(other), json!(id)]),
        (format!("?publication_id={id}&"), vec![json!(id)]),
    ] {
        let page = org.activity(&instance, &query).await;
        let entries = page["activity"].as_array().unwrap();
        assert_eq!(entries.len(), 100);
        assert_eq!(entries[0]["changes"]["number"]["to"], 99);
        assert_eq!(entries[99]["changes"]["number"]["to"], 0);
        assert_eq!(page["publications"].as_array().unwrap().len(), 1);
        let cursor = page["next_cursor"].as_str().unwrap();
        assert_eq!(cursor, entries[99]["id"]);
        let page = org
            .activity(&instance, &format!("{query}cursor={cursor}"))
            .await;
        let named: Vec<Value> = page["activity"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["publication_id"].clone())
            .collect();
        assert_eq!(named, last);
        assert_eq!(page["next_cursor"], Value::Null);
    }
    instance.close().await;
}
