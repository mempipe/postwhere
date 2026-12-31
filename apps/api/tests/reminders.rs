//! Planning a post that a person publishes by hand, and what becomes of it, per
//! 00020 D1 to D5 and D7.

mod support;

use postwhere_api::ids::new_id;
use reqwest::{Method, Response, StatusCode};
use serde_json::{Value, json};
use support::{Instance, User, ok_json, refusal};

struct Team<'a> {
    instance: &'a Instance,
    id: String,
    token: String,
    channel: String,
}

impl<'a> Team<'a> {
    async fn new(instance: &'a Instance, owner: &User, slug: &str) -> Self {
        let id = instance.create_organization(owner, slug).await;
        let channel = new_id("channel");
        sqlx::query(
            "INSERT INTO pipewhere.channel (id, organization_id, provider) VALUES ($1, $2, 'mastodon')",
        )
        .bind(&channel)
        .bind(&id)
        .execute(&instance.api_db)
        .await
        .unwrap();
        Self {
            instance,
            id,
            token: instance.session_token(owner).await,
            channel,
        }
    }

    async fn send(&self, method: Method, rest: &str, key: &str, body: &Value) -> Response {
        self.instance
            .request(
                method,
                &format!("/v1/orgs/{}{rest}", self.id),
                Some(&self.token),
            )
            .header("idempotency-key", key)
            .json(body)
            .send()
            .await
            .unwrap()
    }

    async fn post(&self, rest: &str, body: &Value) -> Response {
        self.send(Method::POST, rest, &new_key(), body).await
    }

    async fn plan(&self, body: &Value) -> Value {
        let response = self.post("/publications/batch", body).await;
        assert_eq!(response.status(), StatusCode::CREATED);
        ok_json(response).await
    }

    /// One reminder and nothing else.
    async fn remind(&self) -> Value {
        self.plan(&by_hand(json!([reddit()]))).await["reminders"][0].take()
    }

    async fn list(&self, name: &str) -> Value {
        let path = format!("/v1/orgs/{}/{name}", self.id);
        ok_json(self.instance.get(&path, Some(&self.token)).await).await
    }

    async fn waiting(&self) -> Value {
        self.list("reminders").await["reminders"].take()
    }
}

fn new_key() -> String {
    uuid::Uuid::now_v7().simple().to_string()
}

fn reddit() -> Value {
    json!({ "network": "Reddit", "account": "u/acme", "planned_at": "2026-01-01T09:00:00Z" })
}

fn by_hand(reminders: Value) -> Value {
    json!({ "body": "We are live!", "publications": [], "reminders": reminders })
}

fn live(reminder_id: &Value) -> Value {
    json!({
        "network": "Reddit",
        "account": "u/acme",
        "body": "We are live, at last!",
        "published_at": "2026-12-01T09:30:00Z",
        "remote_url": "https://www.reddit.com/r/acme/comments/1",
        "reminder_id": reminder_id,
    })
}

fn at(reminder: &Value, action: &str) -> String {
    format!("/reminders/{}{action}", reminder["id"].as_str().unwrap())
}

fn conflict() -> (StatusCode, String) {
    (StatusCode::CONFLICT, "state_conflict".to_owned())
}

fn invalid_body() -> (StatusCode, String) {
    (StatusCode::UNPROCESSABLE_ENTITY, "invalid_body".to_owned())
}

#[tokio::test]
async fn one_request_plans_what_postwhere_sends_and_what_a_person_does() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let body = json!({
        "body": "We are live!",
        "publications": [{ "channel_id": team.channel, "planned_at": "2099-01-01T09:00:00Z" }],
        "reminders": [
            { "network": " Reddit ", "account": " u/acme ", "body": "Hello, r/acme", "planned_at": "2099-01-01T17:30:00+08:00" },
            { "network": "TikTok", "account": "@acme" },
        ],
    });
    let key = new_key();
    let first = team
        .send(Method::POST, "/publications/batch", &key, &body)
        .await;
    assert_eq!(first.status(), StatusCode::CREATED);
    let first = ok_json(first).await;

    let [reddit, tiktok] = &first["reminders"].as_array().unwrap()[..] else {
        panic!("{first}")
    };
    assert_eq!(
        reddit,
        &json!({
            "id": reddit["id"],
            "organization_id": team.id,
            "network": "Reddit",
            "account": "u/acme",
            "body": "Hello, r/acme",
            "planned_at": "2099-01-01T09:30:00Z",
            "state": "waiting",
            "content_id": tiktok["content_id"],
            "tags": [],
            "revision": reddit["revision"],
        })
    );
    assert!(reddit["id"].as_str().unwrap().starts_with("rem_"));
    assert_eq!(tiktok["body"], "We are live!", "it follows the shared text");
    let planned: chrono::DateTime<chrono::Utc> =
        tiktok["planned_at"].as_str().unwrap().parse().unwrap();
    assert!((chrono::Utc::now() - planned).num_seconds().abs() < 60);
    assert_eq!(first["publications"][0]["body"], "We are live!");

    let repeated = team
        .send(Method::POST, "/publications/batch", &key, &body)
        .await;
    assert_eq!(ok_json(repeated).await, first);
    assert_eq!(team.waiting().await, json!([tiktok, reddit]));
    assert_eq!(team.list("drafts").await["drafts"], json!([]));

    let mut other = body.clone();
    other["reminders"][0]["network"] = json!("X");
    let reused = team
        .send(Method::POST, "/publications/batch", &key, &other)
        .await;
    assert_eq!(refusal(reused).await.1, "idempotency_key_reused");
    instance.close().await;
}

#[tokio::test]
async fn a_post_only_a_person_publishes_needs_no_channel_and_is_never_sent() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let key = new_key();
    let body = by_hand(json!([reddit(), reddit()]));
    let mut answers = Vec::new();
    for _ in 0..2 {
        let sent = team
            .send(Method::POST, "/publications/batch", &key, &body)
            .await;
        assert_eq!(sent.status(), StatusCode::CREATED);
        answers.push(ok_json(sent).await);
    }
    assert_eq!(answers[0], answers[1], "a repeat plans nothing more");
    assert_eq!(answers[0]["publications"], json!([]));

    // Planned for a time that is long past, both still wait.
    let waiting = team.waiting().await;
    assert_eq!(waiting.as_array().unwrap().len(), 2);
    assert_eq!(waiting[0]["state"], "waiting");
    for list in ["publications", "drafts"] {
        assert_eq!(team.list(list).await[list], json!([]), "{list}");
    }
    assert_eq!(
        team.list("publications?overdue=true").await["publications"],
        json!([])
    );

    // The key still answers once a reminder has ended.
    let cancelled = team.post(&at(&waiting[0], "/cancel"), &json!({})).await;
    assert_eq!(ok_json(cancelled).await["state"], "cancelled");
    let again = team
        .send(Method::POST, "/publications/batch", &key, &body)
        .await;
    let states: Vec<Value> = ok_json(again).await["reminders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|reminder| reminder["state"].clone())
        .collect();
    assert_eq!(states, ["waiting", "cancelled"]);
    instance.close().await;
}

#[tokio::test]
async fn a_refused_request_plans_nothing() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let with = |field: &str, value: Value| {
        let mut place = reddit();
        place[field] = value;
        by_hand(json!([place]))
    };
    let mut refused = vec![
        by_hand(json!([])),
        with("network", json!(" ")),
        with("account", json!("")),
        with("network", json!("Red\0dit")),
        with("body", json!(" ")),
        with("planned_at", json!("tomorrow")),
        with("planned_at", json!("0000-01-01T00:00:00+01:00")),
        with("channel_id", json!(team.channel)),
    ];
    let mut missing = by_hand(json!([{ "network": "Reddit" }]));
    refused.push(missing.clone());
    missing["body"] = json!(" ");
    refused.push(missing);
    for body in refused {
        let response = team.post("/publications/batch", &body).await;
        assert_eq!(refusal(response).await, invalid_body(), "{body}");
    }
    let mut unknown = by_hand(json!([reddit()]));
    unknown["publications"] = json!([{ "channel_id": new_id("channel") }]);
    let response = team.post("/publications/batch", &unknown).await;
    assert_eq!(refusal(response).await.1, "channel_not_found");
    assert_eq!(team.waiting().await, json!([]));
    let contents: i64 = sqlx::query_scalar("SELECT count(*) FROM pipewhere.content")
        .fetch_one(&instance.api_db)
        .await
        .unwrap();
    assert_eq!(contents, 0);
    instance.close().await;
}

#[tokio::test]
async fn a_member_changes_or_cancels_what_still_waits() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let reminder = team.remind().await;
    let change = json!({
        "network": "X",
        "account": " @acme ",
        "body": "Shorter",
        "planned_at": "2099-01-01T09:00:00Z",
        "expected_revision": reminder["revision"],
    });
    let patch = |body: Value| {
        let rest = at(&reminder, "");
        let team = &team;
        async move { team.send(Method::PATCH, &rest, &new_key(), &body).await }
    };
    let changed = ok_json(patch(change.clone()).await).await;
    let mut expected = reminder.clone();
    expected["network"] = json!("X");
    expected["account"] = json!("@acme");
    expected["body"] = json!("Shorter");
    expected["planned_at"] = json!("2099-01-01T09:00:00Z");
    expected["revision"] = changed["revision"].clone();
    assert_eq!(changed, expected);
    assert_ne!(changed["revision"], reminder["revision"]);

    assert_eq!(
        refusal(patch(change).await).await,
        conflict(),
        "it is stale"
    );
    let moved = ok_json(patch(json!({ "planned_at": "2099-02-01T09:00:00Z" })).await).await;
    assert_eq!(moved["body"], "Shorter", "what is left out stays");
    for bad in [
        json!({ "network": " " }),
        json!({ "account": "a\0" }),
        json!({ "body": "" }),
        json!({ "state": "done" }),
    ] {
        assert_eq!(refusal(patch(bad).await).await, invalid_body());
    }

    let cancelled = team.post(&at(&reminder, "/cancel"), &json!({})).await;
    assert_eq!(ok_json(cancelled).await["state"], "cancelled");
    assert_eq!(team.waiting().await, json!([]));
    assert_eq!(team.list("drafts").await["drafts"], json!([]));
    let again = team.post(&at(&reminder, "/cancel"), &json!({})).await;
    assert_eq!(refusal(again).await, conflict());
    assert_eq!(
        refusal(patch(json!({ "body": "Late" })).await).await,
        conflict()
    );
    let finish = team.post("/manual-records", &live(&reminder["id"])).await;
    assert_eq!(refusal(finish).await, conflict());
    assert_eq!(
        team.list("manual-records").await["manual_records"],
        json!([])
    );
    for id in [new_id("reminder"), "%00".to_owned()] {
        let path = format!("/reminders/{id}");
        let gone = team
            .send(Method::PATCH, &path, &new_key(), &json!({ "body": "x" }))
            .await;
        assert_eq!(gone.status(), StatusCode::NOT_FOUND);
        let gone = team.post(&format!("{path}/cancel"), &json!({})).await;
        assert_eq!(gone.status(), StatusCode::NOT_FOUND);
    }
    instance.close().await;
}

#[tokio::test]
async fn recording_the_live_post_finishes_its_reminder_once() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let reminder = team.remind().await;

    let mut wrong = live(&reminder["id"]);
    wrong["remote_url"] = json!("not a link");
    let refused = team.post("/manual-records", &wrong).await;
    assert_eq!(refusal(refused).await, invalid_body());
    for id in [json!(new_id("reminder")), json!("rem_\0")] {
        let refused = team.post("/manual-records", &live(&id)).await;
        assert_eq!(
            refusal(refused).await,
            (
                StatusCode::UNPROCESSABLE_ENTITY,
                "reminder_not_found".to_owned()
            )
        );
    }
    assert_eq!(team.waiting().await, json!([reminder]), "it still waits");

    let body = live(&reminder["id"]);
    let (one, other) = tokio::join!(
        team.post("/manual-records", &body),
        team.post("/manual-records", &body)
    );
    let mut statuses = [one.status().as_u16(), other.status().as_u16()];
    statuses.sort_unstable();
    assert_eq!(statuses, [201, 409]);

    assert_eq!(team.waiting().await, json!([]));
    let records = team.list("manual-records").await["manual_records"].take();
    assert_eq!(records.as_array().unwrap().len(), 1);
    assert_eq!(records[0]["body"], "We are live, at last!");
    assert_eq!(team.list("drafts").await["drafts"], json!([]));

    // Removing the record does not bring the reminder back.
    let path = format!("/manual-records/{}", records[0]["id"].as_str().unwrap());
    let removed = team
        .send(Method::DELETE, &path, &new_key(), &json!({}))
        .await;
    assert_eq!(removed.status(), StatusCode::OK);
    assert_eq!(team.waiting().await, json!([]));
    instance.close().await;
}

#[tokio::test]
async fn a_draft_keeps_its_places_until_it_is_published() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let places = json!([
        { "network": "Reddit", "account": "", "body": "Its own", "timing": { "when": "later", "planned_at": null } },
        { "network": "", "account": "@acme", "body": null, "timing": null },
    ]);
    let input = json!({ "body": "The news", "reminders": places });
    let saved = team.post("/drafts", &input).await;
    assert_eq!(saved.status(), StatusCode::CREATED);
    let saved = ok_json(saved).await;
    assert_eq!(saved["reminders"], places);
    assert_eq!(team.list("drafts").await["drafts"], json!([saved]));

    let path = format!("/drafts/{}", saved["content_id"].as_str().unwrap());
    let change = json!({
        "body": "The news",
        "reminders": [places[1]],
        "expected_revision": saved["revision"],
    });
    let changed = ok_json(team.send(Method::PATCH, &path, &new_key(), &change).await).await;
    assert_eq!(changed["reminders"], json!([places[1]]));
    assert_eq!(team.list("drafts").await["drafts"], json!([changed]));

    for (field, value) in [
        ("network", json!("a\0")),
        ("body", json!(" ")),
        (
            "timing",
            json!({ "when": "now", "planned_at": "2099-01-01T09:00:00Z" }),
        ),
    ] {
        let mut place = places[0].clone();
        place[field] = value;
        let refused = team
            .post("/drafts", &json!({ "body": "x", "reminders": [place] }))
            .await;
        assert_eq!(refusal(refused).await, invalid_body(), "{field}");
    }

    let mut publish = by_hand(json!([reddit()]));
    publish["draft"] = json!({
        "content_id": changed["content_id"],
        "expected_revision": changed["revision"],
    });
    team.plan(&publish).await;
    assert_eq!(team.list("drafts").await["drafts"], json!([]));

    // The content is planned now, even for a request that knows its revision.
    let revision: i64 =
        sqlx::query_scalar("SELECT xmin::text::bigint FROM pipewhere.content WHERE id = $1")
            .bind(changed["content_id"].as_str())
            .fetch_one(&instance.api_db)
            .await
            .unwrap();
    publish["draft"]["expected_revision"] = json!(revision);
    let refused = team.post("/publications/batch", &publish).await;
    assert_eq!(refusal(refused).await, conflict());
    instance.close().await;
}

#[tokio::test]
async fn any_member_uses_reminders_and_a_key_or_an_outsider_cannot() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let mut team = Team::new(&instance, &owner, "team").await;
    let reminder = team.remind().await;
    let stranger = instance.sign_up("stranger@example.com").await;
    let mut other = Team::new(&instance, &stranger, "other").await;

    assert_eq!(other.waiting().await, json!([]));
    let gone = other.post(&at(&reminder, "/cancel"), &json!({})).await;
    assert_eq!(gone.status(), StatusCode::NOT_FOUND);
    let refused = other.post("/manual-records", &live(&reminder["id"])).await;
    assert_eq!(refusal(refused).await.1, "reminder_not_found");

    let key = instance.create_key(&owner, &team.id).await;
    let key = instance.key_token(&key).await;
    other.id = team.id.clone();
    let teammate = instance.sign_up("teammate@example.com").await;
    instance
        .add_member(
            &owner,
            &team.id,
            &teammate,
            "teammate@example.com",
            "member",
        )
        .await;
    for (token, status) in [
        (key, StatusCode::FORBIDDEN),
        (other.token.clone(), StatusCode::NOT_FOUND),
    ] {
        let path = format!("/v1/orgs/{}/reminders", team.id);
        let listed = instance.get(&path, Some(&token)).await;
        assert_eq!(listed.status(), status);
        let refused = Team {
            instance: &instance,
            id: team.id.clone(),
            token,
            channel: String::new(),
        };
        for (method, rest, body) in [
            (
                Method::POST,
                "/publications/batch".to_owned(),
                by_hand(json!([reddit()])),
            ),
            (Method::PATCH, at(&reminder, ""), json!({ "body": "x" })),
            (Method::POST, at(&reminder, "/cancel"), json!({})),
            (
                Method::POST,
                "/manual-records".to_owned(),
                live(&reminder["id"]),
            ),
        ] {
            let sent = refused.send(method, &rest, &new_key(), &body).await;
            assert_eq!(sent.status(), status, "{rest}");
        }
    }
    team.token = instance.session_token(&teammate).await;
    assert_eq!(team.waiting().await, json!([reminder]));
    let cancelled = team.post(&at(&reminder, "/cancel"), &json!({})).await;
    assert_eq!(cancelled.status(), StatusCode::OK);
    instance.close().await;
}

#[tokio::test]
async fn the_log_says_what_became_of_a_reminder() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let reminder = team.remind().await;
    let change = json!({ "planned_at": "2099-01-01T09:00:00Z", "body": "We are live!" });
    for change in [&change, &change] {
        let changed = team
            .send(Method::PATCH, &at(&reminder, ""), &new_key(), change)
            .await;
        assert_eq!(changed.status(), StatusCode::OK);
    }
    let recorded = team.post("/manual-records", &live(&reminder["id"])).await;
    let recorded = ok_json(recorded).await;

    let page = team.list("activity").await;
    let entries: Vec<Value> = page["activity"]
        .as_array()
        .unwrap()
        .iter()
        .rev()
        .map(|entry| {
            json!([
                entry["action"],
                entry["reminder_id"],
                entry["manual_record_id"]
            ])
        })
        .collect();
    let id = &reminder["id"];
    assert_eq!(
        entries,
        [
            json!(["create", id, null]),
            json!(["edit", id, null]),
            json!(["create", id, recorded["id"]]),
        ],
        "an edit that changes nothing is not logged"
    );
    assert_eq!(
        page["activity"][2]["changes"],
        json!({
            "network": { "from": null, "to": "Reddit" },
            "account": { "from": null, "to": "u/acme" },
            "body": { "from": null, "to": "We are live!" },
            "planned_at": { "from": null, "to": "2026-01-01T09:00:00Z" },
            "state": { "from": null, "to": "waiting" },
        })
    );
    assert_eq!(
        page["activity"][1]["changes"],
        json!({ "planned_at": { "from": "2026-01-01T09:00:00Z", "to": "2099-01-01T09:00:00Z" } })
    );
    assert_eq!(page["publications"], json!([]));
    assert_eq!(page["reminders"].as_array().unwrap().len(), 1);
    assert_eq!(page["reminders"][0]["state"], "done");
    instance.close().await;
}

#[tokio::test]
async fn the_list_pages_newest_first() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let planned = team.plan(&by_hand(Value::Array(vec![reddit(); 101]))).await;
    let planned = planned["reminders"].as_array().unwrap();
    let page = team.list("reminders").await;
    assert_eq!(page["reminders"].as_array().unwrap().len(), 100);
    assert_eq!(page["reminders"][0], planned[100]);
    assert_eq!(page["next_cursor"], planned[1]["id"]);
    let cursor = page["next_cursor"].as_str().unwrap();
    let last = team.list(&format!("reminders?cursor={cursor}")).await;
    assert_eq!(
        last,
        json!({ "reminders": [planned[0]], "next_cursor": null })
    );
    let empty = json!({ "reminders": [], "next_cursor": null });
    assert_eq!(team.list("reminders?cursor=%00").await, empty);
    instance.close().await;
}
