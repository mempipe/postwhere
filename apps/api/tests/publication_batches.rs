//! Creating publications for several channels in one request, per 00023 D1 and
//! D2.

mod support;

use postwhere_api::ids::new_id;
use reqwest::{Method, RequestBuilder, Response, StatusCode};
use serde_json::{Value, json};
use support::{Instance, ok_json, refusal};

struct Organization {
    id: String,
    token: String,
    key_token: String,
    channels: Vec<String>,
}

async fn organization(instance: &Instance) -> Organization {
    let owner = instance.sign_up("owner@example.com").await;
    let id = instance.create_organization(&owner, "company").await;
    let key = instance.create_key(&owner, &id).await;
    let mut channels = Vec::new();
    for _ in 0..3 {
        channels.push(insert_channel(instance, &id).await);
    }
    Organization {
        token: instance.session_token(&owner).await,
        key_token: instance.key_token(&key).await,
        id,
        channels,
    }
}

async fn insert_channel(instance: &Instance, organization_id: &str) -> String {
    let id = new_id("channel");
    sqlx::query(
        "INSERT INTO pipewhere.channel (id, organization_id, provider) VALUES ($1, $2, 'mastodon')",
    )
    .bind(&id)
    .bind(organization_id)
    .execute(&instance.api_db)
    .await
    .unwrap();
    id
}

fn new_key() -> String {
    uuid::Uuid::now_v7().simple().to_string()
}

fn request(
    instance: &Instance,
    organization_id: &str,
    token: &str,
    key: &str,
    body: &Value,
) -> RequestBuilder {
    instance
        .request(
            Method::POST,
            &format!("/v1/orgs/{organization_id}/publications/batch"),
            Some(token),
        )
        .header("idempotency-key", key)
        .json(body)
}

async fn send(instance: &Instance, org: &Organization, key: &str, body: &Value) -> Response {
    request(instance, &org.id, &org.token, key, body)
        .send()
        .await
        .unwrap()
}

async fn created(response: Response) -> Vec<Value> {
    assert_eq!(response.status(), StatusCode::CREATED);
    let mut answer = ok_json(response).await;
    serde_json::from_value(answer["publications"].take()).unwrap()
}

async fn count(instance: &Instance, table: &str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM pipewhere.{table}"
    )))
    .fetch_one(&instance.admin)
    .await
    .unwrap()
}

fn fields(publications: &[Value], field: &str) -> Vec<Value> {
    publications.iter().map(|one| one[field].clone()).collect()
}

#[tokio::test]
async fn one_request_creates_a_publication_for_each_channel() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let [first, second, third] = &org.channels[..] else {
        unreachable!()
    };
    let batch = json!({
        "body": "The news",
        "publications": [
            { "channel_id": second, "planned_at": "2099-01-01T17:00:00+08:00" },
            { "channel_id": first, "body": "The news, shorter", "planned_at": "2099-02-01T09:00:00Z" },
            { "channel_id": third },
        ],
    });

    let publications = created(send(&instance, &org, &new_key(), &batch).await).await;
    assert_eq!(
        fields(&publications, "channel_id"),
        [second.as_str(), first.as_str(), third.as_str()],
        "in the request's order"
    );
    assert_eq!(
        fields(&publications, "body"),
        ["The news", "The news, shorter", "The news"]
    );
    assert_eq!(fields(&publications, "state"), ["scheduled"; 3]);
    assert_eq!(publications[0]["planned_at"], "2099-01-01T09:00:00Z");
    assert_eq!(publications[1]["planned_at"], "2099-02-01T09:00:00Z");
    assert!(
        publications[2]["planned_at"].as_str().unwrap() < "2099",
        "a publication without a time is planned for now"
    );
    assert_eq!(fields(&publications, "tolerance_seconds"), [1800; 3]);

    // The shared text is the writing they were all made from.
    let content_id = publications[0]["content_id"].as_str().unwrap();
    assert_eq!(fields(&publications, "content_id"), [content_id; 3]);
    let content = instance
        .get(
            &format!("/v1/orgs/{}/contents/{content_id}", org.id),
            Some(&org.token),
        )
        .await;
    assert_eq!(ok_json(content).await["body"], "The news");

    instance.close().await;
}

#[tokio::test]
async fn a_repeated_batch_returns_what_the_first_created() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let [first, second, third] = &org.channels[..] else {
        unreachable!()
    };
    let key = new_key();
    let batch = json!({
        "body": "Once",
        "publications": [
            { "channel_id": second, "planned_at": "2099-01-01T09:00:00Z" },
            { "channel_id": first },
        ],
    });
    let original = created(send(&instance, &org, &key, &batch).await).await;
    assert_eq!(
        created(send(&instance, &org, &key, &batch).await).await,
        original,
        "a publication for now keeps its first time"
    );

    // Later publications made from the same writing are not part of the answer,
    // and those that are show how they are now.
    let single = format!("/v1/orgs/{}/publications", org.id);
    for channel_id in [first, third] {
        let later = instance
            .request(Method::POST, &single, Some(&org.token))
            .header("idempotency-key", new_key())
            .json(&json!({ "channel_id": channel_id, "content_id": original[0]["content_id"] }))
            .send()
            .await
            .unwrap();
        assert_eq!(later.status(), StatusCode::CREATED);
    }
    let cancelled = instance
        .request(
            Method::POST,
            &format!("{single}/{}/cancel", original[0]["id"].as_str().unwrap()),
            Some(&org.token),
        )
        .send()
        .await
        .unwrap();
    let cancelled = ok_json(cancelled).await;
    assert_eq!(
        created(send(&instance, &org, &key, &batch).await).await,
        [cancelled, original[1].clone()]
    );

    let reused = (
        StatusCode::UNPROCESSABLE_ENTITY,
        "idempotency_key_reused".to_owned(),
    );
    for (case, other) in [
        (
            "other text for one channel",
            json!({ "body": "Once", "publications": [
                { "channel_id": second, "planned_at": "2099-01-01T09:00:00Z", "body": "Twice" },
                { "channel_id": first },
            ] }),
        ),
        (
            "one channel fewer",
            json!({ "body": "Once", "publications": [
                { "channel_id": second, "planned_at": "2099-01-01T09:00:00Z" },
            ] }),
        ),
    ] {
        assert_eq!(
            refusal(send(&instance, &org, &key, &other).await).await,
            reused,
            "{case}"
        );
    }
    let as_single = instance
        .request(Method::POST, &single, Some(&org.token))
        .header("idempotency-key", &key)
        .json(&json!({ "channel_id": first, "body": "Once" }))
        .send()
        .await
        .unwrap();
    assert_eq!(refusal(as_single).await, reused, "a single publication");
    assert_eq!(count(&instance, "publication").await, 4);
    instance.close().await;
}

// Runs the migration's own update on batches as they were stored before it.
#[tokio::test]
async fn a_batch_from_before_batch_ids_answers_as_it_did() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let [first, second, third] = &org.channels[..] else {
        unreachable!()
    };
    let key = new_key();
    let batch = json!({
        "body": "Once",
        "publications": [{ "channel_id": second }, { "channel_id": first }],
    });
    let original = created(send(&instance, &org, &key, &batch).await).await;
    for channel_id in [second, third] {
        let later = instance
            .request(
                Method::POST,
                &format!("/v1/orgs/{}/publications", org.id),
                Some(&org.token),
            )
            .header("idempotency-key", new_key())
            .json(&json!({ "channel_id": channel_id, "content_id": original[0]["content_id"] }))
            .send()
            .await
            .unwrap();
        assert_eq!(later.status(), StatusCode::CREATED);
    }
    let migration = include_str!("../migrations/20261228150000_publication_batch.sql");
    let (_, update) = migration.split_once("ADD COLUMN batch_id").unwrap();
    let (_, update) = update.split_once(';').unwrap();
    for statement in ["UPDATE pipewhere.publication SET batch_id = NULL", update] {
        sqlx::raw_sql(sqlx::AssertSqlSafe(statement.to_owned()))
            .execute(&instance.api_db)
            .await
            .unwrap();
    }

    let repeated = created(send(&instance, &org, &key, &batch).await).await;
    assert_eq!(fields(&repeated, "id"), fields(&original, "id"));
    instance.close().await;
}

// Another request can take its id before the batch and commit after it, or take
// it on a server whose clock is behind.
#[tokio::test]
async fn a_repeated_batch_leaves_out_a_publication_with_an_older_id() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let older = new_id("publication");
    let key = new_key();
    let batch = json!({
        "body": "Mine",
        "publications": org.channels.iter().rev().map(|id| json!({ "channel_id": id })).collect::<Vec<_>>(),
    });
    let original = created(send(&instance, &org, &key, &batch).await).await;
    sqlx::query(
        "INSERT INTO pipewhere.publication
             (id, organization_id, channel_id, content_id, body, state, planned_at, tolerance_seconds)
         SELECT $1, organization_id, channel_id, content_id, 'Theirs', state, planned_at, tolerance_seconds
         FROM pipewhere.publication WHERE id = $2",
    )
    .bind(&older)
    .bind(original[0]["id"].as_str().unwrap())
    .execute(&instance.api_db)
    .await
    .unwrap();

    assert_eq!(
        created(send(&instance, &org, &key, &batch).await).await,
        original
    );
    instance.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn concurrent_use_of_one_key_creates_one_batch() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let key = new_key();
    let batch = json!({
        "body": "Once",
        "publications": org.channels.iter().map(|id| json!({ "channel_id": id })).collect::<Vec<_>>(),
    });
    let requests: Vec<_> = (0..10)
        .map(|_| tokio::spawn(request(&instance, &org.id, &org.token, &key, &batch).send()))
        .collect();
    let mut answers = Vec::new();
    for request in requests {
        answers.push(created(request.await.unwrap().unwrap()).await);
    }
    answers.dedup();
    assert_eq!(answers.len(), 1, "{answers:?}");
    assert_eq!(count(&instance, "publication").await, 3);
    assert_eq!(count(&instance, "content").await, 1);
    instance.close().await;
}

#[tokio::test]
async fn a_refused_batch_creates_nothing() {
    let instance = Instance::start().await;
    let org = organization(&instance).await;
    let owner = instance.sign_up("other@example.com").await;
    let other = instance.create_organization(&owner, "other").await;
    let others_channel = insert_channel(&instance, &other).await;
    let channel = &org.channels[0];
    let two = |second: Value| json!({ "body": "News", "publications": [{ "channel_id": channel }, second] });
    let own = &org.channels[1];

    for (case, body, code) in [
        (
            "no channel",
            json!({ "body": "News", "publications": [] }),
            "invalid_body",
        ),
        (
            "one channel twice",
            two(json!({ "channel_id": channel, "body": "Again" })),
            "invalid_body",
        ),
        (
            "blank shared text",
            json!({ "body": " ", "publications": [{ "channel_id": channel, "body": "News" }] }),
            "invalid_body",
        ),
        (
            "no shared text",
            json!({ "publications": [{ "channel_id": channel, "body": "News" }] }),
            "invalid_body",
        ),
        (
            "blank text for one channel",
            two(json!({ "channel_id": own, "body": " " })),
            "invalid_body",
        ),
        (
            "a year past 9999",
            two(json!({ "channel_id": own, "planned_at": "9999-12-31T23:00:00-08:00" })),
            "invalid_body",
        ),
        (
            "a misspelt field",
            two(json!({ "channel_id": own, "planed_at": "2099-01-01T09:00:00Z" })),
            "invalid_body",
        ),
        (
            "an unknown channel",
            two(json!({ "channel_id": new_id("channel") })),
            "channel_not_found",
        ),
        (
            "another organization's channel",
            two(json!({ "channel_id": others_channel })),
            "channel_not_found",
        ),
        (
            "an id holding NUL",
            two(json!({ "channel_id": "bad\u{0}channel" })),
            "channel_not_found",
        ),
    ] {
        assert_eq!(
            refusal(send(&instance, &org, &new_key(), &body).await).await,
            (StatusCode::UNPROCESSABLE_ENTITY, code.to_owned()),
            "{case}"
        );
    }
    assert_eq!(
        refusal(send(&instance, &org, "short", &two(json!({ "channel_id": own }))).await).await,
        (
            StatusCode::BAD_REQUEST,
            "invalid_idempotency_key".to_owned()
        )
    );
    let outsider = instance.session_token(&owner).await;
    let body = two(json!({ "channel_id": own }));
    let refused = request(&instance, &org.id, &outsider, &new_key(), &body)
        .send()
        .await
        .unwrap();
    assert_eq!(refused.status(), StatusCode::NOT_FOUND);
    // 00023's intent: agents create one publication at a time.
    let from_key = request(&instance, &org.id, &org.key_token, &new_key(), &body)
        .send()
        .await
        .unwrap();
    assert_eq!(
        refusal(from_key).await,
        (StatusCode::FORBIDDEN, "forbidden".to_owned())
    );

    for table in ["publication", "content", "idempotency_key"] {
        assert_eq!(count(&instance, table).await, 0, "{table}");
    }

    // A refused key stays free, so the corrected request can use it.
    let key = new_key();
    let unknown = two(json!({ "channel_id": new_id("channel") }));
    assert_eq!(
        send(&instance, &org, &key, &unknown).await.status(),
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        created(send(&instance, &org, &key, &body).await)
            .await
            .len(),
        2
    );
    instance.close().await;
}
