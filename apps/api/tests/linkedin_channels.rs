//! Connecting and reconnecting LinkedIn profiles and pages, per 00030 D1 to
//! D4 and D9, against a fake LinkedIn. The tests act as the person's browser: they
//! send the authorization to LinkedIn, approve it there, and hand back the code
//! as Web's redirect page does.

mod support;

use chrono::{DateTime, Utc};
use postwhere_api::credentials::Credentials;
use postwhere_api::linkedin::{LinkedIn, LinkedInApp};
use reqwest::{Method, StatusCode};
use serde_json::{Value, json};
use support::linkedin::{ACME, FakeLinkedIn, LASTS, PERSON};
use support::{CREDENTIALS_KEY, Instance, User, WEB_URL, install_tls, ok_json, refusal};

struct Org {
    id: String,
    owner: User,
    token: String,
}

async fn start() -> (Instance, FakeLinkedIn, Org) {
    install_tls();
    let fake = FakeLinkedIn::start().await;
    let instance = Instance::start_with_linkedin(fake.client()).await;
    let org = organization(&instance, "owner@example.com", "personal").await;
    (instance, fake, org)
}

async fn organization(instance: &Instance, email: &str, slug: &str) -> Org {
    let owner = instance.sign_up(email).await;
    let id = instance.create_organization(&owner, slug).await;
    let token = instance.session_token(&owner).await;
    Org { id, owner, token }
}

async fn authorize(instance: &Instance, org: &Org, kind: &str) -> reqwest::Response {
    let path = format!("/v1/orgs/{}/channels/{kind}/authorizations", org.id);
    instance
        .request(Method::POST, &path, Some(&org.token))
        .send()
        .await
        .unwrap()
}

async fn send(instance: &Instance, org: &Org, path: &str, body: Value) -> reqwest::Response {
    let path = format!("/v1/orgs/{}/channels/{path}", org.id);
    instance.post(&path, Some(&org.token), body).await
}

/// Approves Postwhere at LinkedIn, and answers what the redirect hands back.
async fn approved(instance: &Instance, org: &Org, fake: &FakeLinkedIn, kind: &str) -> Value {
    let authorization = ok_json(authorize(instance, org, kind).await).await;
    let (code, state) = fake.approve(authorization["authorize_url"].as_str().unwrap());
    assert_eq!(state, authorization["id"]);
    json!({ "authorization_id": state, "code": code })
}

async fn connect_profile(instance: &Instance, org: &Org, fake: &FakeLinkedIn) -> reqwest::Response {
    let handed = approved(instance, org, fake, "linkedin-profile").await;
    send(instance, org, "linkedin-profile", handed).await
}

/// Lists the pages a fresh approval may post to. Answers them with the
/// authorization's id.
async fn list_pages(instance: &Instance, org: &Org, fake: &FakeLinkedIn) -> (String, Value) {
    let handed = approved(instance, org, fake, "linkedin-page").await;
    let id = handed["authorization_id"].as_str().unwrap().to_owned();
    let listed = ok_json(send(instance, org, "linkedin-page/pages", handed).await).await;
    (id, listed["pages"].clone())
}

async fn choose(
    instance: &Instance,
    org: &Org,
    authorization_id: &str,
    page_ids: &[&str],
) -> reqwest::Response {
    let body = json!({ "authorization_id": authorization_id, "page_ids": page_ids });
    send(instance, org, "linkedin-page", body).await
}

async fn channels(instance: &Instance, org: &Org) -> Value {
    let path = format!("/v1/orgs/{}/channels", org.id);
    ok_json(instance.get(&path, Some(&org.token)).await).await
}

async fn stored(instance: &Instance, channel_id: &str) -> (String, String) {
    let (author, sealed): (String, Vec<u8>) = sqlx::query_as(
        "SELECT author, access_token FROM pipewhere.linkedin_channel WHERE channel_id = $1",
    )
    .bind(channel_id)
    .fetch_one(&instance.admin)
    .await
    .unwrap();
    let credentials = Credentials::from_hex(CREDENTIALS_KEY).unwrap();
    (author, credentials.open(channel_id, &sealed).unwrap())
}

async fn revoke(instance: &Instance, channel_id: &str) {
    sqlx::query("UPDATE pipewhere.channel SET status = 'access_revoked' WHERE id = $1")
        .bind(channel_id)
        .execute(&instance.admin)
        .await
        .unwrap();
}

/// A page's access ends within the eight weeks its name may be kept.
const PAGE_LASTS: i64 = 56 * 24 * 60 * 60;

fn lasts(channel: &Value, seconds: i64) {
    let ends: DateTime<Utc> = channel["access_expires_at"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    let lasts = (ends - Utc::now()).num_seconds();
    assert!((lasts - seconds).abs() < 60, "{lasts}");
}

const NOT_FOUND: &str = "authorization_not_found";

fn unprocessable(code: &str) -> (StatusCode, String) {
    (StatusCode::UNPROCESSABLE_ENTITY, code.to_owned())
}

#[tokio::test]
async fn connecting_a_profile_makes_a_channel_that_says_when_access_ends() {
    let (instance, fake, org) = start().await;

    let response = authorize(&instance, &org, "linkedin-profile").await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let authorization = ok_json(response).await;
    let id = authorization["id"].as_str().unwrap();
    assert!(id.starts_with("lauth_"), "{id}");
    let url = reqwest::Url::parse(authorization["authorize_url"].as_str().unwrap()).unwrap();
    let (_, redirect_uri) = url
        .query_pairs()
        .find(|(name, _)| name == "redirect_uri")
        .unwrap();
    assert_eq!(redirect_uri, format!("{WEB_URL}/connect/linkedin-profile"));

    let (code, _) = fake.approve(url.as_str());
    let handed = json!({ "authorization_id": id, "code": code });
    let response = send(&instance, &org, "linkedin-profile", handed.clone()).await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let channel = ok_json(response).await;
    assert_eq!(channel["provider"], "linkedin_profile");
    assert_eq!(channel["handle"], "Stan Example");
    assert_eq!(channel["status"], "active");
    lasts(&channel, LASTS);
    assert_eq!(
        stored(&instance, channel["id"].as_str().unwrap()).await,
        (PERSON.to_owned(), "token-1".to_owned())
    );
    assert_eq!(
        channels(&instance, &org).await,
        json!({
            "channels": [channel],
            "profiles": [],
            "threads_redirect": false,
            "linkedin_profiles": true,
            "linkedin_pages": true,
        })
    );

    // The code and its authorization work once.
    assert_eq!(
        refusal(send(&instance, &org, "linkedin-profile", handed).await).await,
        unprocessable(NOT_FOUND)
    );
    instance.close().await;
}

#[tokio::test]
async fn connecting_a_profile_again_renews_its_channel() {
    let (instance, fake, org) = start().await;
    let first = ok_json(connect_profile(&instance, &org, &fake).await).await;
    let channel_id = first["id"].as_str().unwrap();
    revoke(&instance, channel_id).await;
    fake.rename("Stan Renamed");

    let response = connect_profile(&instance, &org, &fake).await;
    assert_eq!(response.status(), StatusCode::OK);
    let again = ok_json(response).await;
    assert_eq!(again["id"], channel_id);
    assert_eq!(again["status"], "active");
    assert_eq!(again["handle"], "Stan Renamed");
    assert_eq!(stored(&instance, channel_id).await.1, "token-2");

    let other = organization(&instance, "other@example.com", "other").await;
    let response = connect_profile(&instance, &other, &fake).await;
    assert_eq!(response.status(), StatusCode::CREATED);
    instance.close().await;
}

#[tokio::test]
async fn a_person_connects_the_pages_they_choose_from_those_they_may_post_to() {
    let (instance, fake, org) = start().await;

    let (authorization_id, pages) = list_pages(&instance, &org, &fake).await;
    assert_eq!(
        pages,
        json!([
            { "id": "1001", "name": "Acme", "channel_id": null },
            // LinkedIn names a page to its administrators alone.
            { "id": "1002", "name": "Page 1002", "channel_id": null },
        ])
    );
    let sealed: Vec<u8> =
        sqlx::query_scalar("SELECT access_token FROM pipewhere.linkedin_authorization")
            .fetch_one(&instance.admin)
            .await
            .unwrap();
    assert!(!String::from_utf8_lossy(&sealed).contains("token-1"));

    fake.named();
    let response = choose(&instance, &org, &authorization_id, &["1001"]).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(fake.named(), ["1001"]);
    let connected = ok_json(response).await;
    let channel = &connected["channels"][0];
    assert_eq!(connected["channels"].as_array().unwrap().len(), 1);
    assert_eq!(channel["provider"], "linkedin_page");
    assert_eq!(channel["handle"], "Acme");
    lasts(channel, PAGE_LASTS);
    let channel_id = channel["id"].as_str().unwrap();
    assert_eq!(
        stored(&instance, channel_id).await,
        (ACME.to_owned(), "token-1".to_owned())
    );
    assert_eq!(
        refusal(choose(&instance, &org, &authorization_id, &["1002"]).await).await,
        unprocessable(NOT_FOUND)
    );

    // Connecting both keeps the first page's channel.
    revoke(&instance, channel_id).await;
    let (authorization_id, pages) = list_pages(&instance, &org, &fake).await;
    assert_eq!(pages[0]["channel_id"], channel_id);
    let both = ["1001", "1002"];
    let connected = ok_json(choose(&instance, &org, &authorization_id, &both).await).await;
    assert_eq!(connected["channels"][0]["id"], channel_id);
    assert_eq!(connected["channels"][0]["status"], "active");
    assert_eq!(connected["channels"][1]["handle"], "Page 1002");
    assert_eq!(stored(&instance, channel_id).await.1, "token-2");
    instance.close().await;
}

#[tokio::test]
async fn a_page_the_person_may_not_post_to_connects_nothing() {
    let (instance, fake, org) = start().await;
    let (authorization_id, _) = list_pages(&instance, &org, &fake).await;

    for page_ids in [&["1003"][..], &["1001", "1003"], &[]] {
        assert_eq!(
            refusal(choose(&instance, &org, &authorization_id, page_ids).await).await,
            unprocessable("invalid_body"),
            "{page_ids:?}"
        );
    }
    // A role lost since the pages were listed counts.
    fake.set_pages(&[("1001", "Acme", "ANALYST")]);
    assert_eq!(
        refusal(choose(&instance, &org, &authorization_id, &["1001"]).await).await,
        unprocessable("invalid_body")
    );
    fake.revoke_all();
    assert_eq!(
        refusal(choose(&instance, &org, &authorization_id, &["1001"]).await).await,
        unprocessable("authorization_refused")
    );
    assert_eq!(channels(&instance, &org).await["channels"], json!([]));

    fake.set_pages(&[]);
    assert_eq!(list_pages(&instance, &org, &fake).await.1, json!([]));
    instance.close().await;
}

#[tokio::test]
async fn a_page_linkedin_does_not_name_leaves_the_others_to_choose() {
    let (instance, fake, org) = start().await;
    fake.set_pages(&[
        ("1001", "Acme", "ADMINISTRATOR"),
        ("1004", "", "ADMINISTRATOR"),
    ]);
    let (_, pages) = list_pages(&instance, &org, &fake).await;
    assert_eq!(pages[0]["name"], "Acme");
    assert_eq!(pages[1]["name"], "Page 1004");
    instance.close().await;
}

#[tokio::test]
async fn a_daily_limit_is_not_a_refused_approval() {
    let (instance, fake, org) = start().await;
    let handed = approved(&instance, &org, &fake, "linkedin-page").await;
    fake.limit();
    assert_eq!(
        refusal(send(&instance, &org, "linkedin-page/pages", handed).await).await,
        (StatusCode::BAD_GATEWAY, "instance_unavailable".to_owned())
    );
    instance.close().await;
}

#[tokio::test]
async fn an_authorization_serves_only_its_organization_and_its_kind() {
    let (instance, fake, org) = start().await;
    let other = organization(&instance, "other@example.com", "other").await;

    let profile = approved(&instance, &org, &fake, "linkedin-profile").await;
    let page = approved(&instance, &org, &fake, "linkedin-page").await;
    for (org, path, handed) in [
        (&other, "linkedin-profile", &profile),
        (&other, "linkedin-page/pages", &page),
        (&org, "linkedin-page/pages", &profile),
        (&org, "linkedin-profile", &page),
    ] {
        assert_eq!(
            refusal(send(&instance, org, path, handed.clone()).await).await,
            unprocessable(NOT_FOUND),
            "{path}"
        );
    }
    // Pages are chosen only once they have been listed.
    let id = page["authorization_id"].as_str().unwrap();
    assert_eq!(
        refusal(choose(&instance, &org, id, &["1001"]).await).await,
        unprocessable(NOT_FOUND)
    );
    ok_json(send(&instance, &org, "linkedin-page/pages", page.clone()).await).await;
    assert_eq!(
        refusal(choose(&instance, &other, id, &["1001"]).await).await,
        unprocessable(NOT_FOUND)
    );

    sqlx::query(
        "UPDATE pipewhere.linkedin_authorization SET created_at = now() - interval '61 minutes'",
    )
    .execute(&instance.admin)
    .await
    .unwrap();
    assert_eq!(
        refusal(choose(&instance, &org, id, &["1001"]).await).await,
        unprocessable(NOT_FOUND)
    );
    assert_eq!(
        refusal(send(&instance, &org, "linkedin-profile", profile).await).await,
        unprocessable(NOT_FOUND)
    );
    // The next authorization removes the old ones, and the token one held.
    authorize(&instance, &org, "linkedin-profile").await;
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM pipewhere.linkedin_authorization")
        .fetch_one(&instance.admin)
        .await
        .unwrap();
    assert_eq!(left, 1);
    instance.close().await;
}

#[tokio::test]
async fn a_code_linkedin_refuses_connects_nothing() {
    let (instance, fake, org) = start().await;
    for (kind, path) in [
        ("linkedin-profile", "linkedin-profile"),
        ("linkedin-page", "linkedin-page/pages"),
    ] {
        let mut handed = approved(&instance, &org, &fake, kind).await;
        handed["code"] = json!("not-a-code");
        assert_eq!(
            refusal(send(&instance, &org, path, handed).await).await,
            unprocessable("authorization_refused")
        );
    }
    assert_eq!(channels(&instance, &org).await["channels"], json!([]));
    instance.close().await;
}

#[tokio::test]
async fn each_kind_works_without_the_others_app() {
    install_tls();
    let fake = FakeLinkedIn::start().await;
    let app = LinkedInApp {
        id: "profiles-app".to_owned(),
        secret: "app-secret".to_owned(),
    };
    let linkedin = LinkedIn::local(&fake.url, Some(app), None);
    let instance = Instance::start_with_linkedin(linkedin).await;
    let org = organization(&instance, "owner@example.com", "personal").await;

    let listed = channels(&instance, &org).await;
    assert_eq!(listed["linkedin_profiles"], true);
    assert_eq!(listed["linkedin_pages"], false);
    assert_eq!(
        connect_profile(&instance, &org, &fake).await.status(),
        StatusCode::CREATED
    );
    assert_eq!(
        refusal(authorize(&instance, &org, "linkedin-page").await).await,
        (
            StatusCode::SERVICE_UNAVAILABLE,
            "linkedin_not_configured".to_owned()
        )
    );
    instance.close().await;
}

#[tokio::test]
async fn a_member_cannot_connect() {
    let (instance, _fake, org) = start().await;
    let email = "member@example.com";
    let member = instance.sign_up(email).await;
    instance
        .add_member(&org.owner, &org.id, &member, email, "member")
        .await;
    let org = Org {
        token: instance.session_token(&member).await,
        ..org
    };

    let handed = json!({ "authorization_id": "lauth_x", "code": "code" });
    let chosen = json!({ "authorization_id": "lauth_x", "page_ids": ["1001"] });
    for response in [
        authorize(&instance, &org, "linkedin-profile").await,
        authorize(&instance, &org, "linkedin-page").await,
        send(&instance, &org, "linkedin-profile", handed.clone()).await,
        send(&instance, &org, "linkedin-page/pages", handed).await,
        send(&instance, &org, "linkedin-page", chosen).await,
    ] {
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }
    instance.close().await;
}
