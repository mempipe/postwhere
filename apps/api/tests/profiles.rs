//! Grouping an organization's channels, per 00016. Who may change a profile is
//! tested in `organization_roles.rs`.

mod support;

use postwhere_api::ids::new_id;
use reqwest::{Method, Response, StatusCode};
use serde_json::{Value, json};
use support::{Instance, User, WEB_URL, ok_json, refusal};

async fn insert_channel(instance: &Instance, organization_id: &str, handle: &str) -> String {
    let id = new_id("channel");
    sqlx::query(
        "INSERT INTO pipewhere.channel (id, organization_id, provider, handle, status)
         VALUES ($1, $2, 'mastodon', $3, 'active')",
    )
    .bind(&id)
    .bind(organization_id)
    .bind(handle)
    .execute(&instance.api_db)
    .await
    .unwrap();
    id
}

struct Team<'a> {
    instance: &'a Instance,
    token: String,
    organization_id: String,
}

impl<'a> Team<'a> {
    async fn new(instance: &'a Instance, owner: &User, slug: &str) -> Self {
        Self {
            instance,
            token: instance.session_token(owner).await,
            organization_id: instance.create_organization(owner, slug).await,
        }
    }

    fn path(&self, rest: &str) -> String {
        format!("/v1/orgs/{}{rest}", self.organization_id)
    }

    async fn create(&self, body: Value) -> Response {
        self.instance
            .post(&self.path("/profiles"), Some(&self.token), body)
            .await
    }

    async fn created(&self, name: &str, channel_ids: &[&String]) -> Value {
        let response = self
            .create(json!({ "name": name, "channel_ids": channel_ids }))
            .await;
        assert_eq!(response.status(), StatusCode::CREATED);
        response.json().await.unwrap()
    }

    async fn change(&self, profile_id: &str, body: Value) -> Response {
        self.instance
            .patch(
                &self.path(&format!("/profiles/{profile_id}")),
                Some(&self.token),
                body,
            )
            .await
    }

    async fn delete(&self, profile_id: &str) -> Response {
        self.instance
            .request(
                Method::DELETE,
                &self.path(&format!("/profiles/{profile_id}")),
                Some(&self.token),
            )
            .send()
            .await
            .unwrap()
    }

    async fn profiles(&self) -> Value {
        let list = self
            .instance
            .get(&self.path("/channels"), Some(&self.token))
            .await;
        ok_json(list).await["profiles"].take()
    }
}

#[tokio::test]
async fn a_channel_is_listed_under_every_profile_that_holds_it() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let shared = insert_channel(&instance, &team.organization_id, "@shared@example.com").await;
    let help = insert_channel(&instance, &team.organization_id, "@help@example.com").await;

    let support = team.created(" Support ", &[&help, &shared, &help]).await;
    assert_eq!(
        support,
        json!({
            "id": support["id"],
            "organization_id": team.organization_id,
            "name": "Support",
            "channel_ids": [shared, help],
        })
    );
    let marketing = team.created("Marketing", &[&shared]).await;
    let empty = team.created("Press", &[]).await;

    assert_eq!(
        team.profiles().await,
        json!([marketing, empty, support]),
        "by name"
    );
    instance.close().await;
}

#[tokio::test]
async fn a_change_replaces_the_name_and_the_channels() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let first = insert_channel(&instance, &team.organization_id, "@first@example.com").await;
    let second = insert_channel(&instance, &team.organization_id, "@second@example.com").await;
    let profile = team.created("Support", &[&first]).await;
    let other = team.created("Untouched", &[&first]).await;
    let id = profile["id"].as_str().unwrap();

    let changed = ok_json(
        team.change(id, json!({ "name": "Help", "channel_ids": [second] }))
            .await,
    )
    .await;
    assert_eq!(
        changed,
        json!({ "id": id, "organization_id": team.organization_id, "name": "Help", "channel_ids": [second] })
    );
    assert_eq!(team.profiles().await, json!([changed, other]));

    assert_eq!(ok_json(team.delete(id).await).await, changed);
    assert_eq!(team.profiles().await, json!([other]));
    assert_eq!(
        refusal(team.delete(id).await).await,
        (StatusCode::NOT_FOUND, "not_found".into())
    );
    instance.close().await;
}

#[tokio::test]
async fn regrouping_leaves_a_scheduled_publication_on_its_channel() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let chosen = insert_channel(&instance, &team.organization_id, "@chosen@example.com").await;
    let other = insert_channel(&instance, &team.organization_id, "@other@example.com").await;
    let profile = team.created("Support", &[&chosen]).await;
    let id = profile["id"].as_str().unwrap();

    let created = instance
        .request(Method::POST, &team.path("/publications"), Some(&team.token))
        .header("idempotency-key", "a-key-of-at-least-22-characters")
        .json(
            &json!({ "channel_id": chosen, "body": "Hello", "planned_at": "2099-01-01T00:00:00Z" }),
        )
        .send()
        .await
        .unwrap();
    assert_eq!(created.status(), StatusCode::CREATED);
    let publication: Value = created.json().await.unwrap();
    let path = team.path(&format!(
        "/publications/{}",
        publication["id"].as_str().unwrap()
    ));

    let regroup = json!({ "name": "Support", "channel_ids": [other] });
    ok_json(team.change(id, regroup).await).await;
    assert_eq!(
        ok_json(instance.get(&path, Some(&team.token)).await).await,
        publication
    );
    ok_json(team.delete(id).await).await;
    assert_eq!(
        ok_json(instance.get(&path, Some(&team.token)).await).await,
        publication
    );
    instance.close().await;
}

#[tokio::test]
async fn a_refused_profile_saves_nothing() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let company = Team::new(&instance, &owner, "company").await;
    let own = insert_channel(&instance, &team.organization_id, "@own@example.com").await;
    let theirs = insert_channel(&instance, &company.organization_id, "@theirs@example.com").await;
    let profile = team.created("Support", &[&own]).await;
    let id = profile["id"].as_str().unwrap();

    let refused = |code: &str| (StatusCode::UNPROCESSABLE_ENTITY, code.to_owned());
    for (body, expected) in [
        (
            json!({ "name": " ", "channel_ids": [] }),
            refused("invalid_body"),
        ),
        (
            json!({ "name": "a\0b", "channel_ids": [] }),
            refused("invalid_body"),
        ),
        (json!({ "name": "Renamed" }), refused("invalid_body")),
        (
            json!({ "name": "Renamed", "channel_ids": [], "color": "red" }),
            refused("invalid_body"),
        ),
        (
            json!({ "name": "Renamed", "channel_ids": [own, theirs] }),
            refused("channel_not_found"),
        ),
        (
            json!({ "name": "Renamed", "channel_ids": [new_id("channel")] }),
            refused("channel_not_found"),
        ),
        (
            json!({ "name": "Renamed", "channel_ids": ["a\0b"] }),
            refused("channel_not_found"),
        ),
    ] {
        assert_eq!(
            refusal(team.create(body.clone()).await).await,
            expected,
            "{body}"
        );
        assert_eq!(
            refusal(team.change(id, body.clone()).await).await,
            expected,
            "{body}"
        );
    }
    assert_eq!(team.profiles().await, json!([profile]));
    instance.close().await;
}

#[tokio::test]
async fn another_organizations_profile_is_not_found() {
    let instance = Instance::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let team = Team::new(&instance, &owner, "team").await;
    let company = Team::new(&instance, &owner, "company").await;
    let theirs = company.created("Company", &[]).await;

    assert_eq!(team.profiles().await, json!([]));
    let not_found = (StatusCode::NOT_FOUND, "not_found".to_owned());
    for id in [theirs["id"].as_str().unwrap(), "not-an-id", "a%00b"] {
        let body = json!({ "name": "Taken", "channel_ids": [] });
        assert_eq!(
            refusal(team.change(id, body).await).await,
            not_found,
            "{id}"
        );
        assert_eq!(refusal(team.delete(id).await).await, not_found, "{id}");
    }
    assert_eq!(company.profiles().await, json!([theirs]));
    instance.close().await;
}

#[tokio::test]
async fn a_browser_may_delete_a_profile() {
    let instance = Instance::start().await;
    let response = instance
        .request(
            Method::OPTIONS,
            "/v1/orgs/org_none/profiles/prof_none",
            None,
        )
        .header("origin", WEB_URL)
        .header("access-control-request-method", "DELETE")
        .send()
        .await
        .unwrap();
    let methods = response.headers()["access-control-allow-methods"]
        .to_str()
        .unwrap()
        .to_owned();
    assert!(methods.contains("DELETE"), "{methods}");
    instance.close().await;
}
