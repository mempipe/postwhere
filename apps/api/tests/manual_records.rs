//! Recording, listing and removing posts published by hand, per 00019 D1 and D2.

mod support;

use chrono::{DateTime, Duration, SecondsFormat, Utc};
use postwhere_api::ids::new_id;
use reqwest::{Method, Response, StatusCode};
use serde_json::{Value, json};
use support::{Instance, ok_json, refusal};

fn path(organization_id: &str, rest: &str) -> String {
    format!("/v1/orgs/{organization_id}{rest}")
}

fn launch() -> Value {
    json!({
        "network": "Reddit",
        "account": "u/acme",
        "body": "We are live!",
        "published_at": "2026-12-01T09:30:00Z",
        "remote_url": "https://www.reddit.com/r/acme/comments/1",
    })
}

fn launch_with(field: &str, value: Value) -> Value {
    let mut body = launch();
    body[field] = value;
    body
}

async fn remove(instance: &Instance, organization_id: &str, id: &str, token: &str) -> Response {
    instance
        .request(
            Method::DELETE,
            &path(organization_id, &format!("/manual-records/{id}")),
            Some(token),
        )
        .send()
        .await
        .unwrap()
}

async fn records(instance: &Instance, organization_id: &str, token: &str) -> Value {
    ok_json(
        instance
            .get(&path(organization_id, "/manual-records"), Some(token))
            .await,
    )
    .await
}

fn invalid_body() -> (StatusCode, String) {
    (StatusCode::UNPROCESSABLE_ENTITY, "invalid_body".to_owned())
}

#[tokio::test]
async fn a_teammate_finds_who_recorded_a_post_and_nothing_is_sent() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let teammate = instance.sign_up("teammate@example.com").await;
    let organization_id = instance.create_organization(&owner, "team").await;
    instance
        .add_member(
            &owner,
            &organization_id,
            &teammate,
            "teammate@example.com",
            "member",
        )
        .await;
    let owner_token = instance.session_token(&owner).await;
    let teammate_token = instance.session_token(&teammate).await;

    let mut body = launch_with("network", json!("  Reddit "));
    body["account"] = json!(" u/acme ");
    body["published_at"] = json!("2026-12-01T17:30:00+08:00");
    body["remote_url"] = json!("HTTPS://WWW.Reddit.com/r/acme/comments/1");
    let response = instance
        .post(
            &path(&organization_id, "/manual-records"),
            Some(&teammate_token),
            body,
        )
        .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let recorded = ok_json(response).await;
    let mut expected = launch();
    expected["id"] = recorded["id"].clone();
    expected["organization_id"] = json!(organization_id);
    expected["reported_by"] = json!(teammate.id);
    expected["content_id"] = recorded["content_id"].clone();
    expected["tags"] = json!([]);
    assert_eq!(recorded, expected);
    assert!(recorded["id"].as_str().unwrap().starts_with("rec_"));

    assert_eq!(
        records(&instance, &organization_id, &owner_token).await,
        json!({ "manual_records": [recorded], "next_cursor": null })
    );
    for list in ["publications", "drafts"] {
        let page = ok_json(
            instance
                .get(
                    &path(&organization_id, &format!("/{list}")),
                    Some(&owner_token),
                )
                .await,
        )
        .await;
        assert_eq!(page[list], json!([]), "{list}");
    }
    let attempts: i64 = sqlx::query_scalar("SELECT count(*) FROM pipewhere.publication_attempt")
        .fetch_one(&instance.api_db)
        .await
        .unwrap();
    assert_eq!(attempts, 0);
    instance.close().await;
}

#[tokio::test]
async fn a_record_needs_every_field_and_a_time_that_has_come() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let organization_id = instance.create_organization(&owner, "team").await;
    let token = instance.session_token(&owner).await;
    let soon = (Utc::now() + Duration::minutes(2)).to_rfc3339_opts(SecondsFormat::Secs, true);

    let mut refused = vec![
        launch_with("published_at", json!(soon)),
        launch_with("published_at", json!("2026-12-01")),
        launch_with("published_at", json!("0000-01-01T00:00:00+01:00")),
        launch_with("remote_url", json!("www.reddit.com/r/acme")),
        launch_with("remote_url", json!("javascript:alert(1)")),
        launch_with("planned_at", json!("2026-12-01T09:30:00Z")),
    ];
    for field in ["network", "account", "body", "published_at", "remote_url"] {
        let mut missing = launch();
        missing.as_object_mut().unwrap().remove(field);
        refused.push(missing);
        refused.push(launch_with(field, Value::Null));
        refused.push(launch_with(field, json!(" ")));
    }
    for field in ["network", "account", "body"] {
        refused.push(launch_with(field, json!("a\0b")));
    }
    for body in refused {
        let response = instance
            .post(
                &path(&organization_id, "/manual-records"),
                Some(&token),
                body.clone(),
            )
            .await;
        assert_eq!(refusal(response).await, invalid_body(), "{body}");
    }
    assert_eq!(
        records(&instance, &organization_id, &token).await["manual_records"],
        json!([])
    );
    instance.close().await;
}

#[tokio::test]
async fn any_member_removes_a_record_of_their_organization() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let teammate = instance.sign_up("teammate@example.com").await;
    let organization_id = instance.create_organization(&owner, "team").await;
    instance
        .add_member(
            &owner,
            &organization_id,
            &teammate,
            "teammate@example.com",
            "member",
        )
        .await;
    let elsewhere = instance.create_organization(&owner, "elsewhere").await;
    let owner_token = instance.session_token(&owner).await;
    let teammate_token = instance.session_token(&teammate).await;
    let mut recorded = Vec::new();
    for _ in 0..2 {
        recorded.push(
            ok_json(
                instance
                    .post(
                        &path(&organization_id, "/manual-records"),
                        Some(&owner_token),
                        launch(),
                    )
                    .await,
            )
            .await,
        );
    }
    let id = recorded[0]["id"].as_str().unwrap();
    let not_found = (StatusCode::NOT_FOUND, "not_found".to_owned());

    assert_eq!(
        records(&instance, &elsewhere, &owner_token).await["manual_records"],
        json!([])
    );
    let response = remove(&instance, &elsewhere, id, &owner_token).await;
    assert_eq!(refusal(response).await, not_found);

    let response = remove(&instance, &organization_id, id, &teammate_token).await;
    assert_eq!(ok_json(response).await, recorded[0]);
    assert_eq!(
        records(&instance, &organization_id, &owner_token).await["manual_records"],
        json!([recorded[1]])
    );
    for gone in [id, "%00"] {
        let response = remove(&instance, &organization_id, gone, &owner_token).await;
        assert_eq!(refusal(response).await, not_found, "{gone}");
    }
    instance.close().await;
}

#[tokio::test]
async fn only_a_member_uses_records() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let outsider = instance.sign_up("outsider@example.com").await;
    let organization_id = instance.create_organization(&owner, "team").await;
    let key = instance.create_key(&owner, &organization_id).await;
    let owner_token = instance.session_token(&owner).await;
    let key_token = instance.key_token(&key).await;
    let outsider_token = instance.session_token(&outsider).await;
    let list = path(&organization_id, "/manual-records");
    let recorded = ok_json(instance.post(&list, Some(&owner_token), launch()).await).await;
    let id = recorded["id"].as_str().unwrap();

    for (token, status, code) in [
        (&key_token, StatusCode::FORBIDDEN, "forbidden"),
        (&outsider_token, StatusCode::NOT_FOUND, "not_found"),
    ] {
        for response in [
            instance.get(&list, Some(token)).await,
            instance.post(&list, Some(token), launch()).await,
            remove(&instance, &organization_id, id, token).await,
        ] {
            assert_eq!(refusal(response).await, (status, code.to_owned()));
        }
    }
    let response = instance.get(&list, None).await;
    assert_eq!(refusal(response).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(
        records(&instance, &organization_id, &owner_token).await["manual_records"],
        json!([recorded])
    );
    instance.close().await;
}

#[tokio::test]
async fn the_list_pages_newest_first() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let organization_id = instance.create_organization(&owner, "team").await;
    let token = instance.session_token(&owner).await;
    let published_at: DateTime<Utc> = "2026-12-01T09:30:00Z".parse().unwrap();
    let mut ids: Vec<String> = (0..101).map(|_| new_id("manual_record")).collect();
    for id in &ids {
        sqlx::query(
            "WITH content AS (
                 INSERT INTO pipewhere.content (id, organization_id, body) VALUES ($5, $2, 'Hello')
                 RETURNING id
             )
             INSERT INTO pipewhere.manual_record
                 (id, organization_id, content_id, network, account, body, published_at, remote_url,
                  reported_by)
             SELECT $1, $2, id, 'X', '@acme', 'Hello', $3, 'https://x.com/acme/1', $4 FROM content",
        )
        .bind(id)
        .bind(&organization_id)
        .bind(published_at)
        .bind(&owner.id)
        .bind(new_id("content"))
        .execute(&instance.api_db)
        .await
        .unwrap();
    }
    ids.sort();
    ids.reverse();
    let listed = |page: &Value| -> Vec<String> {
        page["manual_records"]
            .as_array()
            .unwrap()
            .iter()
            .map(|record| record["id"].as_str().unwrap().to_owned())
            .collect()
    };

    let first = records(&instance, &organization_id, &token).await;
    assert_eq!(listed(&first), ids[..100]);
    let cursor = first["next_cursor"].as_str().unwrap();
    let list = path(
        &organization_id,
        &format!("/manual-records?cursor={cursor}"),
    );
    let last = ok_json(instance.get(&list, Some(&token)).await).await;
    assert_eq!(listed(&last), ids[100..]);
    assert_eq!(last["next_cursor"], Value::Null);
    let nul = path(&organization_id, "/manual-records?cursor=%00");
    let none = ok_json(instance.get(&nul, Some(&token)).await).await;
    assert_eq!(none, json!({ "manual_records": [], "next_cursor": null }));
    instance.close().await;
}
