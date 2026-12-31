//! Saving, finding, changing and publishing drafts, per 00017 D3 and D4.

mod support;

use postwhere_api::ids::new_id;
use reqwest::{Method, Response, StatusCode};
use serde_json::{Value, json};
use support::{Instance, User, ok_json, refusal};

struct Team<'a> {
    instance: &'a Instance,
    id: String,
    token: String,
}

impl<'a> Team<'a> {
    async fn new(instance: &'a Instance, owner: &User, slug: &str) -> Self {
        Self {
            instance,
            id: instance.create_organization(owner, slug).await,
            token: instance.session_token(owner).await,
        }
    }

    fn path(&self, rest: &str) -> String {
        format!("/v1/orgs/{}{rest}", self.id)
    }

    async fn channel(&self) -> String {
        let id = new_id("channel");
        sqlx::query(
            "INSERT INTO pipewhere.channel (id, organization_id, provider) VALUES ($1, $2, 'mastodon')",
        )
        .bind(&id)
        .bind(&self.id)
        .execute(&self.instance.api_db)
        .await
        .unwrap();
        id
    }

    async fn save(&self, body: Value) -> Response {
        self.instance
            .post(&self.path("/drafts"), Some(&self.token), body)
            .await
    }

    async fn saved(&self, body: Value) -> Value {
        let response = self.save(body).await;
        assert_eq!(response.status(), StatusCode::CREATED);
        ok_json(response).await
    }

    async fn change(&self, content_id: &Value, body: Value) -> Response {
        let path = self.path(&format!("/drafts/{}", content_id.as_str().unwrap()));
        self.instance.patch(&path, Some(&self.token), body).await
    }

    async fn drafts(&self) -> Vec<Value> {
        let mut page = ok_json(
            self.instance
                .get(&self.path("/drafts"), Some(&self.token))
                .await,
        )
        .await;
        assert_eq!(page["next_cursor"], Value::Null);
        serde_json::from_value(page["drafts"].take()).unwrap()
    }

    async fn publish(&self, key: &str, body: &Value) -> Response {
        self.instance
            .request(
                Method::POST,
                &self.path("/publications/batch"),
                Some(&self.token),
            )
            .header("idempotency-key", key)
            .json(body)
            .send()
            .await
            .unwrap()
    }

    async fn publish_one(&self, body: Value) -> Response {
        self.instance
            .request(Method::POST, &self.path("/publications"), Some(&self.token))
            .header("idempotency-key", new_key())
            .json(&body)
            .send()
            .await
            .unwrap()
    }

    async fn publications(&self) -> Vec<Value> {
        let mut page = ok_json(
            self.instance
                .get(&self.path("/publications"), Some(&self.token))
                .await,
        )
        .await;
        serde_json::from_value(page["publications"].take()).unwrap()
    }
}

fn new_key() -> String {
    uuid::Uuid::now_v7().simple().to_string()
}

fn conflict() -> (StatusCode, String) {
    (StatusCode::CONFLICT, "state_conflict".to_owned())
}

#[tokio::test]
async fn a_draft_keeps_its_channels_texts_and_times() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let (first, second) = (team.channel().await, team.channel().await);
    let now = json!({ "when": "now", "planned_at": null });

    let idea = team.saved(json!({ "body": "Only an idea" })).await;
    assert_eq!(
        idea,
        json!({
            "content_id": idea["content_id"],
            "organization_id": team.id,
            "body": "Only an idea",
            "timing": now,
            "channels": [],
            "reminders": [],
            "tags": [],
            "revision": idea["revision"],
        })
    );
    let planned = team
        .saved(json!({
            "body": "News",
            "timing": { "when": "later", "planned_at": "2099-01-01T17:00:00+08:00" },
            "channels": [
                { "channel_id": second, "chosen": false, "body": "Shorter", "timing": { "when": "now" } },
                { "channel_id": first, "chosen": true, "timing": { "when": "later" } },
            ],
        }))
        .await;
    assert_eq!(
        (&planned["timing"], &planned["channels"]),
        (
            &json!({ "when": "later", "planned_at": "2099-01-01T09:00:00Z" }),
            &json!([
                { "channel_id": first, "chosen": true, "body": null, "timing": { "when": "later", "planned_at": null } },
                { "channel_id": second, "chosen": false, "body": "Shorter", "timing": now },
            ])
        ),
        "oldest channel first, with what an unticked one had, and a time not chosen yet"
    );
    assert_eq!(team.drafts().await, [planned.clone(), idea.clone()]);

    // A draft planned for a time that has passed can still be saved.
    let changed = team
        .change(
            &planned["content_id"],
            json!({
                "body": "Better news",
                "timing": { "when": "later", "planned_at": "2020-01-01T09:00:00Z" },
                "channels": [{ "channel_id": second, "chosen": true }],
                "expected_revision": planned["revision"],
            }),
        )
        .await;
    let changed = ok_json(changed).await;
    assert_eq!(changed["body"], "Better news");
    assert_eq!(changed["timing"]["planned_at"], "2020-01-01T09:00:00Z");
    assert_eq!(
        changed["channels"],
        json!([{ "channel_id": second, "chosen": true, "body": null, "timing": null }]),
        "the whole plan is replaced"
    );
    assert_ne!(changed["revision"], planned["revision"]);
    assert_eq!(team.drafts().await, [changed, idea]);
    assert!(
        team.publications().await.is_empty(),
        "saving queues nothing"
    );
    instance.close().await;
}

#[tokio::test]
async fn the_list_holds_only_the_organizations_unpublished_content() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let other = Team::new(&instance, &owner, "other").await;
    let channel = team.channel().await;
    other.saved(json!({ "body": "Private" })).await;

    let content = instance
        .post(
            &team.path("/contents"),
            Some(&team.token),
            json!({ "body": "Saved through the contents endpoint" }),
        )
        .await;
    let content = ok_json(content).await;
    let drafts = team.drafts().await;
    assert_eq!(drafts.len(), 1, "{drafts:?}");
    assert_eq!(drafts[0]["content_id"], content["id"]);
    assert_eq!(drafts[0]["channels"], json!([]));

    // A draft from before `draft` had a row takes a plan like any other.
    let planned = team
        .change(
            &content["id"],
            json!({
                "body": "Finished by a member",
                "channels": [{ "channel_id": channel, "chosen": true }],
                "expected_revision": drafts[0]["revision"],
            }),
        )
        .await;
    assert_eq!(
        ok_json(planned).await["channels"][0]["channel_id"],
        channel.as_str()
    );

    let published = team
        .publish_one(json!({ "channel_id": channel, "content_id": content["id"] }))
        .await;
    assert_eq!(published.status(), StatusCode::CREATED);
    team.publish_one(json!({ "channel_id": channel, "body": "Straight out" }))
        .await;
    assert!(team.drafts().await.is_empty());

    // Cancelled, the publication still holds the text.
    for publication in team.publications().await {
        let cancel = team.path(&format!(
            "/publications/{}/cancel",
            publication["id"].as_str().unwrap()
        ));
        let cancelled = instance
            .request(Method::POST, &cancel, Some(&team.token))
            .send()
            .await
            .unwrap();
        assert_eq!(cancelled.status(), StatusCode::OK);
    }
    assert!(team.drafts().await.is_empty());
    instance.close().await;
}

#[tokio::test]
async fn the_list_pages_newest_first() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    for number in 0..101 {
        sqlx::query(
            "INSERT INTO pipewhere.content (id, organization_id, body) VALUES ($1, $2, $3)",
        )
        .bind(new_id("content"))
        .bind(&team.id)
        .bind(number.to_string())
        .execute(&instance.api_db)
        .await
        .unwrap();
    }

    let first = ok_json(instance.get(&team.path("/drafts"), Some(&team.token)).await).await;
    let drafts = first["drafts"].as_array().unwrap();
    assert_eq!(drafts.len(), 100);
    assert_eq!(
        (&drafts[0]["body"], &drafts[99]["body"]),
        (&json!("100"), &json!("1"))
    );
    let next = |cursor: &str| team.path(&format!("/drafts?cursor={cursor}"));
    let cursor = first["next_cursor"].as_str().unwrap();
    let last = ok_json(instance.get(&next(cursor), Some(&team.token)).await).await;
    assert_eq!(last["drafts"][0]["body"], "0");
    assert_eq!(last["next_cursor"], Value::Null);
    let nul = ok_json(instance.get(&next("%00"), Some(&team.token)).await).await;
    assert_eq!(nul, json!({ "drafts": [], "next_cursor": null }));
    instance.close().await;
}

#[tokio::test]
async fn a_refused_draft_saves_nothing() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let other = Team::new(&instance, &owner, "other").await;
    let channel = team.channel().await;
    let others_channel = other.channel().await;
    let draft = team
        .saved(json!({ "body": "Kept", "channels": [{ "channel_id": channel, "chosen": true }] }))
        .await;

    for (case, body, code) in [
        ("blank text", json!({ "body": " " }), "invalid_body"),
        (
            "blank text for a channel",
            json!({ "body": "News", "channels": [{ "channel_id": channel, "chosen": true, "body": " " }] }),
            "invalid_body",
        ),
        (
            "one channel twice",
            json!({ "body": "News", "channels": [{ "channel_id": channel, "chosen": true }, { "channel_id": channel, "chosen": true }] }),
            "invalid_body",
        ),
        (
            "a channel neither chosen nor left out",
            json!({ "body": "News", "channels": [{ "channel_id": channel }] }),
            "invalid_body",
        ),
        (
            "a time for now",
            json!({ "body": "News", "timing": { "when": "now", "planned_at": "2099-01-01T09:00:00Z" } }),
            "invalid_body",
        ),
        (
            "a year past 9999",
            json!({ "body": "News", "timing": { "when": "later", "planned_at": "9999-12-31T23:00:00-08:00" } }),
            "invalid_body",
        ),
        (
            "a misspelt field",
            json!({ "body": "News", "channel": [] }),
            "invalid_body",
        ),
        (
            "an unknown channel",
            json!({ "body": "News", "channels": [{ "channel_id": new_id("channel"), "chosen": true }] }),
            "channel_not_found",
        ),
        (
            "another organization's channel",
            json!({ "body": "News", "channels": [{ "channel_id": others_channel, "chosen": true }] }),
            "channel_not_found",
        ),
        (
            "an id holding NUL",
            json!({ "body": "News", "channels": [{ "channel_id": "bad\u{0}channel", "chosen": true }] }),
            "channel_not_found",
        ),
    ] {
        let refused = (StatusCode::UNPROCESSABLE_ENTITY, code.to_owned());
        let mut change = body.clone();
        change["expected_revision"] = draft["revision"].clone();
        assert_eq!(
            refusal(team.save(body).await).await,
            refused,
            "saving {case}"
        );
        assert_eq!(
            refusal(team.change(&draft["content_id"], change).await).await,
            refused,
            "changing to {case}"
        );
    }
    assert_eq!(
        refusal(
            team.change(&draft["content_id"], json!({ "body": "No revision" }))
                .await
        )
        .await,
        (StatusCode::UNPROCESSABLE_ENTITY, "invalid_body".to_owned())
    );

    let change = json!({ "body": "Overwritten", "expected_revision": draft["revision"] });
    let not_found = (StatusCode::NOT_FOUND, "not_found".to_owned());
    for missing in [draft["content_id"].clone(), json!(new_id("content"))] {
        assert_eq!(
            refusal(other.change(&missing, change.clone()).await).await,
            not_found
        );
    }
    assert_eq!(
        refusal(team.change(&json!("bad%00id"), change).await).await,
        not_found
    );
    assert_eq!(team.drafts().await, [draft]);
    instance.close().await;
}

#[tokio::test]
async fn any_member_uses_drafts_and_a_key_or_an_outsider_cannot() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let mut team = Team::new(&instance, &owner, "team").await;
    let user = instance.sign_up("member@example.com").await;
    instance
        .add_member(&owner, &team.id, &user, "member@example.com", "member")
        .await;
    team.token = instance.session_token(&user).await;
    let draft = team.saved(json!({ "body": "A member's idea" })).await;
    let change = json!({ "body": "Taken over", "expected_revision": draft["revision"] });

    let outsider = instance.sign_up("outsider@example.com").await;
    let key = instance.create_key(&owner, &team.id).await;
    for (token, status, code) in [
        (
            instance.key_token(&key).await,
            StatusCode::FORBIDDEN,
            "forbidden",
        ),
        (
            instance.session_token(&outsider).await,
            StatusCode::NOT_FOUND,
            "not_found",
        ),
    ] {
        let refused = (status, code.to_owned());
        let drafts = team.path("/drafts");
        let one = team.path(&format!(
            "/drafts/{}",
            draft["content_id"].as_str().unwrap()
        ));
        assert_eq!(
            refusal(instance.get(&drafts, Some(&token)).await).await,
            refused
        );
        let saved = instance
            .post(&drafts, Some(&token), json!({ "body": "x" }))
            .await;
        assert_eq!(refusal(saved).await, refused);
        let changed = instance.patch(&one, Some(&token), change.clone()).await;
        assert_eq!(refusal(changed).await, refused);
    }
    assert_eq!(team.drafts().await, [draft]);
    instance.close().await;
}

#[tokio::test]
async fn publishing_a_draft_uses_its_content_and_takes_it_off_the_list() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let (first, second) = (team.channel().await, team.channel().await);
    let draft = team
        .saved(json!({ "body": "Saved", "channels": [{ "channel_id": first, "chosen": true }] }))
        .await;
    let batch = json!({
        "body": "Changed since the last save",
        "publications": [{ "channel_id": first }, { "channel_id": second, "body": "Its own" }],
        "draft": { "content_id": draft["content_id"], "expected_revision": draft["revision"] },
    });

    let key = new_key();
    let published = team.publish(&key, &batch).await;
    assert_eq!(published.status(), StatusCode::CREATED);
    let published = ok_json(published).await;
    let publications = published["publications"].as_array().unwrap();
    assert_eq!(publications[0]["body"], "Changed since the last save");
    assert_eq!(publications[1]["body"], "Its own");
    for publication in publications {
        assert_eq!(publication["content_id"], draft["content_id"]);
    }
    assert!(team.drafts().await.is_empty());
    let content = team.path(&format!(
        "/contents/{}",
        draft["content_id"].as_str().unwrap()
    ));
    assert_eq!(
        ok_json(instance.get(&content, Some(&team.token)).await).await["body"],
        "Changed since the last save",
        "the content keeps what went out"
    );

    let repeated = team.publish(&key, &batch).await;
    assert_eq!(repeated.status(), StatusCode::CREATED);
    assert_eq!(ok_json(repeated).await, published);
    let mut without = batch.clone();
    without.as_object_mut().unwrap().remove("draft");
    assert_eq!(
        refusal(team.publish(&key, &without).await).await,
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            "idempotency_key_reused".to_owned()
        )
    );

    assert_eq!(
        refusal(team.publish(&new_key(), &batch).await).await,
        conflict(),
        "a colleague who still has it open cannot publish it again"
    );
    let change = json!({ "body": "Too late", "expected_revision": draft["revision"] });
    assert_eq!(
        refusal(team.change(&draft["content_id"], change).await).await,
        conflict()
    );
    // Editing the source leaves what was made from it alone, per 00002 D2.
    let edited = instance
        .patch(&content, Some(&team.token), json!({ "body": "Rewritten" }))
        .await;
    assert_eq!(edited.status(), StatusCode::OK);
    let mut stored = team.publications().await;
    stored.reverse();
    assert_eq!(&stored, publications);
    instance.close().await;
}

#[tokio::test]
async fn a_draft_acts_only_on_the_revision_it_was_opened_at() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let other = Team::new(&instance, &owner, "other").await;
    let channel = team.channel().await;
    let opened = team.saved(json!({ "body": "First" })).await;
    let content_id = &opened["content_id"];
    let change =
        |body: &str, revision: &Value| json!({ "body": body, "expected_revision": revision });
    let batch = |content_id: &Value, revision: &Value| {
        json!({
            "body": "Mine",
            "publications": [{ "channel_id": channel }],
            "draft": { "content_id": content_id, "expected_revision": revision },
        })
    };

    // The same text again is still a new revision, so a change to only the plan is one.
    let theirs = team
        .change(content_id, change("First", &opened["revision"]))
        .await;
    let theirs = ok_json(theirs).await;
    let stale = &opened["revision"];
    assert_eq!(
        refusal(team.change(content_id, change("Mine", stale)).await).await,
        conflict()
    );
    assert_eq!(
        refusal(team.publish(&new_key(), &batch(content_id, stale)).await).await,
        conflict()
    );
    assert_eq!(team.drafts().await, std::slice::from_ref(&theirs));

    let missing = (
        StatusCode::UNPROCESSABLE_ENTITY,
        "content_not_found".to_owned(),
    );
    let others = other.saved(json!({ "body": "Private" })).await;
    for content_id in [
        &others["content_id"],
        &json!(new_id("content")),
        &json!("a\u{0}"),
    ] {
        let refused = team
            .publish(&new_key(), &batch(content_id, &others["revision"]))
            .await;
        assert_eq!(refusal(refused).await, missing, "{content_id}");
    }

    // One publication made another way ends the draft, even at its own revision.
    team.publish_one(json!({ "channel_id": channel, "content_id": content_id }))
        .await;
    let current = &theirs["revision"];
    assert_eq!(
        refusal(team.publish(&new_key(), &batch(content_id, current)).await).await,
        conflict()
    );
    assert_eq!(
        refusal(team.change(content_id, change("Mine", current)).await).await,
        conflict()
    );
    assert_eq!(team.publications().await.len(), 1);
    instance.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn one_of_several_members_publishes_a_draft() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let channel = team.channel().await;
    let draft = team.saved(json!({ "body": "Once" })).await;
    let batch = json!({
        "body": "Once",
        "publications": [{ "channel_id": channel }],
        "draft": { "content_id": draft["content_id"], "expected_revision": draft["revision"] },
    });
    let requests: Vec<_> = (0..10)
        .map(|_| {
            tokio::spawn(
                instance
                    .request(
                        Method::POST,
                        &team.path("/publications/batch"),
                        Some(&team.token),
                    )
                    .header("idempotency-key", new_key())
                    .json(&batch)
                    .send(),
            )
        })
        .collect();
    let mut created = 0;
    for request in requests {
        let response = request.await.unwrap().unwrap();
        if response.status() == StatusCode::CREATED {
            created += 1;
        } else {
            assert_eq!(refusal(response).await, conflict());
        }
    }
    assert_eq!(created, 1);
    assert_eq!(team.publications().await.len(), 1);
    instance.close().await;
}
