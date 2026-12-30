//! Labelling content and finding what was made from it, per 00021 D1 to D4.

mod support;

use postwhere_api::ids::new_id;
use reqwest::{Method, Response, StatusCode};
use serde_json::{Value, json};
use support::{Instance, User, ok_json, refusal};

const LISTS: [(&str, &str); 4] = [
    ("publications", "publications"),
    ("drafts", "drafts"),
    ("reminders", "reminders"),
    ("manual-records", "manual_records"),
];

struct Team<'a> {
    instance: &'a Instance,
    id: String,
    token: String,
    channels: [String; 2],
}

impl<'a> Team<'a> {
    async fn new(instance: &'a Instance, owner: &User, slug: &str) -> Self {
        let id = instance.create_organization(owner, slug).await;
        let channels = [new_id("channel"), new_id("channel")];
        for channel in &channels {
            sqlx::query(
                "INSERT INTO pipewhere.channel (id, organization_id, provider) VALUES ($1, $2, 'mastodon')",
            )
            .bind(channel)
            .bind(&id)
            .execute(&instance.api_db)
            .await
            .unwrap();
        }
        Self {
            instance,
            id,
            token: instance.session_token(owner).await,
            channels,
        }
    }

    async fn send_as(
        &self,
        token: &str,
        method: Method,
        rest: &str,
        key: &str,
        body: &Value,
    ) -> Response {
        self.instance
            .request(method, &format!("/v1/orgs/{}{rest}", self.id), Some(token))
            .header("idempotency-key", key)
            .json(body)
            .send()
            .await
            .unwrap()
    }

    async fn post(&self, rest: &str, body: &Value) -> Response {
        self.send_as(&self.token, Method::POST, rest, &new_key(), body)
            .await
    }

    async fn created(&self, rest: &str, body: &Value) -> Value {
        let response = self.post(rest, body).await;
        assert_eq!(response.status(), StatusCode::CREATED, "{rest} {body}");
        ok_json(response).await
    }

    async fn get(&self, rest: &str) -> Value {
        let path = format!("/v1/orgs/{}{rest}", self.id);
        ok_json(self.instance.get(&path, Some(&self.token)).await).await
    }

    async fn tags(&self) -> Value {
        self.get("/tags").await["tags"].take()
    }

    async fn change_tags(&self, content_id: &Value, change: Value) -> Response {
        let rest = format!("/contents/{}/tags", content_id.as_str().unwrap());
        self.send_as(&self.token, Method::PATCH, &rest, &new_key(), &change)
            .await
    }

    /// The texts each list shows for a tag.
    async fn found(&self, tag: &str) -> Vec<(&'static str, Vec<String>)> {
        let mut found = Vec::new();
        for (list, field) in LISTS {
            let page = self.get(&format!("/{list}?tag={tag}")).await;
            let mut bodies: Vec<String> = page[field]
                .as_array()
                .unwrap()
                .iter()
                .map(|item| item["body"].as_str().unwrap().to_owned())
                .collect();
            bodies.sort();
            if !bodies.is_empty() {
                found.push((list, bodies));
            }
        }
        found
    }

    async fn publish(&self, body: &str, tags: Value) -> Value {
        self.created(
            "/publications/batch",
            &json!({
                "body": body,
                "tags": tags,
                "publications": self.channels.iter()
                    .map(|id| json!({ "channel_id": id, "planned_at": "2099-01-01T09:00:00Z" }))
                    .collect::<Vec<_>>(),
            }),
        )
        .await["publications"]
            .take()
    }
}

fn new_key() -> String {
    uuid::Uuid::now_v7().simple().to_string()
}

fn reddit() -> Value {
    json!({ "network": "Reddit", "account": "u/acme" })
}

fn live(body: &str) -> Value {
    json!({
        "network": "Reddit",
        "account": "u/acme",
        "body": body,
        "published_at": "2026-12-01T09:30:00Z",
        "remote_url": "https://www.reddit.com/r/acme/comments/1",
    })
}

fn invalid_body() -> (StatusCode, String) {
    (StatusCode::UNPROCESSABLE_ENTITY, "invalid_body".to_owned())
}

#[tokio::test]
async fn either_tag_finds_the_content_in_every_list_and_removing_one_leaves_the_other() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let publications = team
        .publish("First project", json!(["Tutorial", " Onboarding "]))
        .await;
    assert_eq!(publications[0]["tags"], json!(["Onboarding", "Tutorial"]));
    team.publish("Shortcuts", json!(["Tutorial"])).await;
    team.publish("Untagged", json!([])).await;
    team.created(
        "/drafts",
        &json!({ "body": "Next steps", "tags": ["Onboarding"] }),
    )
    .await;
    team.created(
        "/publications/batch",
        &json!({ "body": "Ask Reddit", "tags": ["Onboarding"], "publications": [], "reminders": [reddit()] }),
    )
    .await;
    let mut record = live("Said hello");
    record["tags"] = json!(["Onboarding"]);
    let record = team.created("/manual-records", &record).await;
    assert_eq!(record["tags"], json!(["Onboarding"]));

    let texts = |texts: &[&str]| {
        texts
            .iter()
            .map(|text| text.to_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        team.found("Onboarding").await,
        [
            ("publications", texts(&["First project", "First project"])),
            ("drafts", texts(&["Next steps"])),
            ("reminders", texts(&["Ask Reddit"])),
            ("manual-records", texts(&["Said hello"])),
        ]
    );
    let tutorials = [(
        "publications",
        texts(&["First project", "First project", "Shortcuts", "Shortcuts"]),
    )];
    assert_eq!(team.found("Tutorial").await, tutorials);
    assert_eq!(team.found("Nothing").await, []);
    assert_eq!(team.found("%00").await, []);
    assert_eq!(team.tags().await, json!(["Onboarding", "Tutorial"]));

    let content_id = &publications[0]["content_id"];
    let changed = team
        .change_tags(content_id, json!({ "remove": ["Onboarding"] }))
        .await;
    assert_eq!(changed.status(), StatusCode::OK);
    assert_eq!(ok_json(changed).await["tags"], json!(["Tutorial"]));
    assert_eq!(team.found("Tutorial").await, tutorials);
    assert_eq!(team.found("Onboarding").await[0].0, "drafts");
    instance.close().await;
}

#[tokio::test]
async fn a_change_leaves_every_publication_as_it_was_apart_from_its_tags() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let before = team.publish("First project", json!(["Tutorial"])).await;
    let log = team.get("/activity").await["activity"].take();
    let changed = team
        .change_tags(&before[0]["content_id"], json!({ "add": ["Onboarding"] }))
        .await;
    assert_eq!(changed.status(), StatusCode::OK);

    let mut expected = before.clone();
    for publication in expected.as_array_mut().unwrap() {
        publication["tags"] = json!(["Onboarding", "Tutorial"]);
    }
    for publication in expected.as_array().unwrap() {
        let path = format!("/publications/{}", publication["id"].as_str().unwrap());
        assert_eq!(&team.get(&path).await, publication);
    }
    assert_eq!(team.get("/activity").await["activity"], log);
    instance.close().await;
}

#[tokio::test]
async fn one_tag_has_one_spelling_and_goes_with_its_last_use() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let first = team.publish("One", json!(["onbording"])).await;
    let content_id = &first[0]["content_id"];
    let fix = json!({ "add": ["onboarding", "ONBOARDING"], "remove": ["onbording"] });
    team.change_tags(content_id, fix).await;
    assert_eq!(team.tags().await, json!(["onboarding"]));

    // Alone in using it, this content can also change its case.
    let fix = json!({ "add": ["Onboarding"], "remove": ["onboarding"] });
    let changed = ok_json(team.change_tags(content_id, fix).await).await;
    assert_eq!(changed["tags"], json!(["Onboarding"]));
    let second = team.publish("Two", json!(["ONBOARDING", "über"])).await;
    assert_eq!(second[0]["tags"], json!(["Onboarding", "über"]));
    let draft = json!({ "body": "Three", "tags": ["onboarding"] });
    let draft = team.created("/drafts", &draft).await;
    assert_eq!(draft["tags"], json!(["Onboarding"]));

    // Pairs that differ only in case, which lower-casing alone keeps apart.
    for (first, second) in [("ΟΣ", "ος"), ("Straße", "STRASSE")] {
        let tag = |tag: &str| json!({ "body": "Four", "tags": [tag] });
        team.created("/drafts", &tag(first)).await;
        let second = team.created("/drafts", &tag(second)).await;
        assert_eq!(second["tags"], json!([first]));
        let both = json!({ "add": [first.to_uppercase()] });
        let changed = team.change_tags(&second["content_id"], both).await;
        assert_eq!(ok_json(changed).await["tags"], json!([first]));
    }

    for tags in [json!([" "]), json!(["a\0b"]), json!(["Launch, Q1"])] {
        let refused = team
            .change_tags(content_id, json!({ "add": tags.clone() }))
            .await;
        assert_eq!(refusal(refused).await, invalid_body());
        let refused = team
            .post("/drafts", &json!({ "body": "Four", "tags": tags }))
            .await;
        assert_eq!(refusal(refused).await, invalid_body());
    }
    instance.close().await;
}

#[tokio::test]
async fn people_who_tag_the_same_content_at_once_both_succeed() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let content_id = team.publish("One", json!([])).await[0]["content_id"].take();
    let add = |name: &str| team.change_tags(&content_id, json!({ "add": [name] }));
    let (a, b, c, d) = tokio::join!(add("A"), add("B"), add("C"), add("D"));
    for changed in [a, b, c, d] {
        assert_eq!(changed.status(), StatusCode::OK);
    }
    assert_eq!(team.tags().await, json!(["A", "B", "C", "D"]));
    instance.close().await;
}

#[tokio::test]
async fn a_draft_keeps_its_tags_and_publishes_with_them() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let saved = team
        .created("/drafts", &json!({ "body": "One", "tags": ["A"] }))
        .await;
    let path = format!("/drafts/{}", saved["content_id"].as_str().unwrap());
    let save = async |body: Value| {
        team.send_as(&team.token, Method::PATCH, &path, &new_key(), &body)
            .await
    };
    team.change_tags(&saved["content_id"], json!({ "add": ["B"] }))
        .await;
    let stale =
        save(json!({ "body": "One", "tags": ["A"], "expected_revision": saved["revision"] })).await;
    assert_eq!(refusal(stale).await.0, StatusCode::CONFLICT);

    let listed = team.get("/drafts").await["drafts"][0].take();
    assert_eq!(listed["tags"], json!(["A", "B"]));
    let change =
        json!({ "body": "One", "tags": ["C", "B"], "expected_revision": listed["revision"] });
    let changed = ok_json(save(change).await).await;
    assert_eq!(changed["tags"], json!(["B", "C"]));

    let kept =
        save(json!({ "body": "One, again", "expected_revision": changed["revision"] })).await;
    let changed = ok_json(kept).await;
    assert_eq!(changed["tags"], json!(["B", "C"]), "left out, they stay");

    let publish = |draft: &Value, tags: Option<Value>| {
        let mut body = json!({
            "body": "One",
            "publications": [{ "channel_id": team.channels[0], "planned_at": "2099-01-01T09:00:00Z" }],
            "draft": { "content_id": draft["content_id"], "expected_revision": draft["revision"] },
        });
        if let Some(tags) = tags {
            body["tags"] = tags;
        }
        body
    };
    let kept = team
        .created("/publications/batch", &publish(&changed, None))
        .await;
    assert_eq!(kept["publications"][0]["tags"], json!(["B", "C"]));

    let other = json!({ "body": "Two", "tags": ["A"] });
    let other = team.created("/drafts", &other).await;
    let cleared = team
        .created("/publications/batch", &publish(&other, Some(json!([]))))
        .await;
    assert_eq!(cleared["publications"][0]["tags"], json!([]));
    instance.close().await;
}

#[tokio::test]
async fn a_recorded_post_shares_its_reminders_tags_and_is_never_a_draft() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let planned = team
        .created(
            "/publications/batch",
            &json!({
                "body": "One",
                "tags": ["Tutorial"],
                "publications": [{ "channel_id": team.channels[0] }],
                "reminders": [reddit()],
            }),
        )
        .await;
    let reminder = &planned["reminders"][0];
    assert_eq!(reminder["tags"], json!(["Tutorial"]));
    let mut finish = live("One, live");
    finish["reminder_id"] = reminder["id"].clone();
    finish["tags"] = json!(["Other"]);
    let refused = team.post("/manual-records", &finish).await;
    assert_eq!(refusal(refused).await, invalid_body());
    finish.as_object_mut().unwrap().remove("tags");
    let shared = team.created("/manual-records", &finish).await;
    assert_eq!(shared["content_id"], reminder["content_id"]);
    assert_eq!(shared["tags"], json!(["Tutorial"]));
    team.change_tags(&reminder["content_id"], json!({ "add": ["Launch"] }))
        .await;
    assert_eq!(
        team.get("/manual-records?tag=Launch").await["manual_records"][0]["id"],
        shared["id"]
    );

    let alone = team.created("/manual-records", &live("Alone")).await;
    team.change_tags(&alone["content_id"], json!({ "add": ["Solo"] }))
        .await;
    assert_eq!(team.get("/drafts").await["drafts"], json!([]));
    let path = format!("/drafts/{}", alone["content_id"].as_str().unwrap());
    let content = team
        .get(&format!(
            "/contents/{}",
            alone["content_id"].as_str().unwrap()
        ))
        .await;
    assert_eq!(content["body"], "Alone");
    let claimed = team
        .send_as(
            &team.token,
            Method::PATCH,
            &path,
            &new_key(),
            &json!({ "body": "Alone", "expected_revision": xmin(&instance, &alone["content_id"]).await }),
        )
        .await;
    assert_eq!(refusal(claimed).await.0, StatusCode::CONFLICT);

    // Removing the records leaves no draft, and no tag that nothing shows.
    for record in [&shared, &alone] {
        let path = format!("/manual-records/{}", record["id"].as_str().unwrap());
        let removed = team
            .send_as(&team.token, Method::DELETE, &path, &new_key(), &json!({}))
            .await;
        assert_eq!(removed.status(), StatusCode::OK);
    }
    assert_eq!(team.get("/drafts").await["drafts"], json!([]));
    assert_eq!(team.tags().await, json!(["Launch", "Tutorial"]));
    instance.close().await;
}

async fn xmin(instance: &Instance, content_id: &Value) -> i64 {
    sqlx::query_scalar("SELECT xmin::text::bigint FROM pipewhere.content WHERE id = $1")
        .bind(content_id.as_str())
        .fetch_one(&instance.api_db)
        .await
        .unwrap()
}

#[tokio::test]
async fn an_agent_tags_what_it_submits_and_changes_no_other_tags() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    team.publish("One", json!(["Tutorial"])).await;
    let key = instance
        .key_token(&instance.create_key(&owner, &team.id).await)
        .await;
    let submit = |tags: Value| {
        json!({
            "channel_id": team.channels[0], "body": "Two", "tags": tags,
            "planned_at": "2099-01-01T09:00:00Z",
        })
    };
    let idempotency_key = new_key();
    let send = async |body: Value| {
        team.send_as(&key, Method::POST, "/publications", &idempotency_key, &body)
            .await
    };
    let first = send(submit(json!(["tutorial"]))).await;
    assert_eq!(first.status(), StatusCode::CREATED);
    let first = ok_json(first).await;
    assert_eq!(first["tags"], json!(["Tutorial"]));
    assert_eq!(first["state"], "awaiting_approval");
    assert_eq!(
        ok_json(send(submit(json!(["tutorial"]))).await).await,
        first
    );
    let reused = send(submit(json!(["Launch"]))).await;
    assert_eq!(refusal(reused).await.1, "idempotency_key_reused");

    let path = format!("/v1/orgs/{}/tags", team.id);
    let names = ok_json(instance.get(&path, Some(&key)).await).await;
    assert_eq!(names, json!({ "tags": ["Tutorial"] }));
    let rest = format!("/contents/{}/tags", first["content_id"].as_str().unwrap());
    let change = json!({ "add": ["Launch"] });
    let refused = team
        .send_as(&key, Method::PATCH, &rest, &new_key(), &change)
        .await;
    assert_eq!(refusal(refused).await.0, StatusCode::FORBIDDEN);

    // Naming content that exists already takes its tags as they are.
    for tags in [json!(["Launch"]), json!([])] {
        let mut again = submit(tags);
        again.as_object_mut().unwrap().remove("body");
        again["content_id"] = first["content_id"].clone();
        let refused = team
            .send_as(&key, Method::POST, "/publications", &new_key(), &again)
            .await;
        assert_eq!(refusal(refused).await, invalid_body());
    }
    instance.close().await;
}

#[tokio::test]
async fn the_same_tag_elsewhere_reveals_nothing() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let stranger = instance.sign_up("stranger@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let other = Team::new(&instance, &stranger, "other").await;
    let publications = team.publish("One", json!(["ONBOARDING", "Secret"])).await;
    assert_eq!(other.tags().await, json!([]));
    assert_eq!(other.found("Onboarding").await, []);
    let theirs = other.publish("Two", json!(["Onboarding"])).await;
    assert_eq!(
        theirs[0]["tags"],
        json!(["Onboarding"]),
        "their own spelling"
    );
    let refused = other
        .change_tags(
            &publications[0]["content_id"],
            json!({ "remove": ["Secret"] }),
        )
        .await;
    assert_eq!(refusal(refused).await.0, StatusCode::NOT_FOUND);
    assert_eq!(team.tags().await, json!(["ONBOARDING", "Secret"]));
    instance.close().await;
}

#[tokio::test]
async fn a_tag_that_nothing_shows_is_not_in_use() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let plan = async |tag: &str| {
        let body =
            json!({ "body": tag, "tags": [tag], "publications": [], "reminders": [reddit()] });
        team.created("/publications/batch", &body).await["reminders"][0].take()
    };
    let cancelled = plan("onbording").await;
    let finished = plan("wEbInAr").await;
    assert_eq!(team.tags().await, json!(["onbording", "wEbInAr"]));
    let path = format!("/reminders/{}/cancel", cancelled["id"].as_str().unwrap());
    assert_eq!(team.post(&path, &json!({})).await.status(), StatusCode::OK);
    let mut finish = live("Webinar");
    finish["reminder_id"] = finished["id"].clone();
    let record = team.created("/manual-records", &finish).await;
    assert_eq!(team.tags().await, json!(["wEbInAr"]), "a record shows it");
    let path = format!("/manual-records/{}", record["id"].as_str().unwrap());
    team.send_as(&team.token, Method::DELETE, &path, &new_key(), &json!({}))
        .await;
    assert_eq!(team.tags().await, json!([]));

    let next = team.publish("Next", json!(["Webinar"])).await;
    assert_eq!(
        next[0]["tags"],
        json!(["Webinar"]),
        "nor does it set the spelling"
    );
    instance.close().await;
}

#[tokio::test]
async fn every_tag_listed_finds_its_own_content_as_it_is_spelled() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    for tag in ["Launch", "Webinar", "Tutorial"] {
        team.created("/drafts", &json!({ "body": tag, "tags": [tag] }))
            .await;
    }
    // Two people who first used one name at the same moment, per 00021 D1.
    sqlx::query("UPDATE pipewhere.content SET tags = '{tutorial}' WHERE body = 'Webinar'")
        .execute(&instance.api_db)
        .await
        .unwrap();
    let tags = team.tags().await;
    assert_eq!(tags.as_array().unwrap().len(), 3, "{tags}");
    for tag in tags.as_array().unwrap() {
        let tag = tag.as_str().unwrap();
        for (_, bodies) in team.found(tag).await {
            assert_eq!(bodies.len(), 1, "{tag}");
        }
        assert_eq!(team.found(tag).await.len(), 1, "{tag}");
    }
    instance.close().await;
}
