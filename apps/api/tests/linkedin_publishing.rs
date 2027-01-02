//! Publishing to LinkedIn, per 00030 D5 and D6, against a fake LinkedIn. The
//! tests take the steps Worker takes.

mod support;

use std::sync::Arc;
use std::time::Duration;

use postwhere_api::credentials::Credentials;
use postwhere_api::ids::new_id;
use postwhere_api::linkedin::{LinkedIn, LinkedInAdapter};
use postwhere_api::publications::PublicationState::{self, Failed, OutcomeUnknown, Published};
use postwhere_api::runs::{PUBLISH_LIMIT, step};
use reqwest::{StatusCode, Url};
use serde_json::json;
use support::linkedin::{ACME, FakeLinkedIn, PERSON, link};
use support::{CREDENTIALS_KEY, Instance};

struct Linked {
    instance: Instance,
    fake: FakeLinkedIn,
    organization_id: String,
    profile: String,
    page: String,
}

impl Linked {
    async fn start() -> Self {
        let instance = Instance::start().await;
        let fake = FakeLinkedIn::start().await;
        let owner = instance.sign_up("owner@example.com").await;
        let organization_id = instance.create_organization(&owner, "acme").await;
        let db = &instance.api_db;
        let profile = link(db, &organization_id, &fake, PERSON, "Stan Example").await;
        let page = link(db, &organization_id, &fake, ACME, "Acme").await;
        Self {
            instance,
            fake,
            organization_id,
            profile,
            page,
        }
    }

    fn adapter(&self) -> LinkedInAdapter {
        LinkedInAdapter {
            db: self.instance.api_db.clone(),
            credentials: Arc::new(Credentials::from_hex(CREDENTIALS_KEY).unwrap()),
            linkedin: self.fake.client(),
            limit: PUBLISH_LIMIT,
        }
    }

    /// A due publication on the channel, claimed, as the claim step leaves it.
    async fn publication(&self, channel_id: &str, body: &str) -> String {
        let db = &self.instance.api_db;
        let content_id = new_id("content");
        let id = new_id("publication");
        sqlx::query(
            "INSERT INTO pipewhere.content (id, organization_id, body) VALUES ($1, $2, 'Source')",
        )
        .bind(&content_id)
        .bind(&self.organization_id)
        .execute(db)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO pipewhere.publication
                 (id, organization_id, channel_id, content_id, body, state, planned_at, tolerance_seconds)
             VALUES ($1, $2, $3, $4, $5, 'preparing', now(), 600)",
        )
        .bind(&id)
        .bind(&self.organization_id)
        .bind(channel_id)
        .bind(&content_id)
        .bind(body)
        .execute(db)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO pipewhere.publication_attempt (id, publication_id, started_at)
             VALUES ($1, $2, now())",
        )
        .bind(new_id("publication_attempt"))
        .bind(&id)
        .execute(db)
        .await
        .unwrap();
        id
    }

    /// Publishes on `channel_id`, and answers the state and the reason.
    async fn publish(
        &self,
        adapter: &LinkedInAdapter,
        channel_id: &str,
    ) -> (PublicationState, String) {
        let id = self.publication(channel_id, "Hello").await;
        let state = step(&self.instance.api_db, adapter, &id).await.unwrap();
        (state, self.outcome(&id).await.0.unwrap_or_default())
    }

    /// The attempt's reason, and the publication's remote id and address.
    async fn outcome(&self, id: &str) -> (Option<String>, Option<String>, Option<String>) {
        sqlx::query_as(
            "SELECT a.reason, p.remote_id, p.remote_url
             FROM pipewhere.publication p
             JOIN pipewhere.publication_attempt a ON a.publication_id = p.id
             WHERE p.id = $1",
        )
        .bind(id)
        .fetch_one(&self.instance.admin)
        .await
        .unwrap()
    }

    async fn status(&self, channel_id: &str) -> String {
        sqlx::query_scalar("SELECT status FROM pipewhere.channel WHERE id = $1")
            .bind(channel_id)
            .fetch_one(&self.instance.admin)
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn a_post_goes_out_as_the_person_or_as_the_page() {
    let linked = Linked::start().await;
    for (number, (channel_id, author)) in [(&linked.profile, PERSON), (&linked.page, ACME)]
        .into_iter()
        .enumerate()
    {
        let id = linked
            .publication(channel_id, "Ship (v1_0) #launch\nhttps://a.co")
            .await;
        let state = step(&linked.instance.api_db, &linked.adapter(), &id)
            .await
            .unwrap();
        assert_eq!(state, Published);
        assert_eq!(
            linked.fake.posts()[number],
            json!({
                "author": author,
                "commentary": "Ship \\(v1\\_0\\) {hashtag|\\#|launch}\nhttps://a.co",
                "visibility": "PUBLIC",
                "distribution": {
                    "feedDistribution": "MAIN_FEED",
                    "targetEntities": [],
                    "thirdPartyDistributionChannels": [],
                },
                "lifecycleState": "PUBLISHED",
                "isReshareDisabledByAuthor": false,
            })
        );
        let urn = format!("urn:li:share:70{}", number + 1);
        let url = format!("https://www.linkedin.com/feed/update/{urn}/");
        assert_eq!(linked.outcome(&id).await, (None, Some(urn), Some(url)));
    }
    linked.instance.close().await;
}

#[tokio::test]
async fn access_linkedin_ended_revokes_only_that_channel() {
    let linked = Linked::start().await;
    linked.fake.revoke_all();

    let (state, reason) = linked.publish(&linked.adapter(), &linked.profile).await;
    assert_eq!(state, Failed);
    assert!(
        reason.contains("Connect the account again, then retry"),
        "{reason}"
    );
    assert_eq!(linked.status(&linked.profile).await, "access_revoked");
    assert_eq!(linked.status(&linked.page).await, "active");
    linked.instance.close().await;
}

#[tokio::test]
async fn a_refused_post_fails_with_what_to_do() {
    let linked = Linked::start().await;
    let adapter = linked.adapter();
    let body = json!({ "message": "Not enough permissions", "status": 403 }).to_string();
    for (status, channel_id, says) in [
        (
            StatusCode::FORBIDDEN,
            &linked.page,
            "Check their role on the page",
        ),
        (
            StatusCode::FORBIDDEN,
            &linked.profile,
            "refused the post with 403",
        ),
        (
            StatusCode::UPGRADE_REQUIRED,
            &linked.profile,
            "Update Postwhere",
        ),
        (
            StatusCode::TOO_MANY_REQUESTS,
            &linked.profile,
            "refused the post with 429",
        ),
    ] {
        linked.fake.respond(status, &body);
        let (state, reason) = linked.publish(&adapter, channel_id).await;
        assert_eq!(state, Failed);
        assert!(reason.contains(says), "{reason}");
        assert!(reason.contains("Not enough permissions"), "{reason}");
        assert_eq!(linked.status(channel_id).await, "active");
    }
    linked.instance.close().await;
}

#[tokio::test]
async fn an_answer_that_does_not_settle_the_post_leaves_the_outcome_unknown() {
    let linked = Linked::start().await;
    let mut adapter = linked.adapter();
    for (status, says) in [
        (StatusCode::INTERNAL_SERVER_ERROR, "LinkedIn answered 500"),
        (StatusCode::CREATED, "without the post's id"),
    ] {
        linked.fake.respond(status, "");
        let (state, reason) = linked.publish(&adapter, &linked.page).await;
        assert_eq!(state, OutcomeUnknown);
        assert!(reason.contains(says), "{reason}");
        assert!(reason.contains("check LinkedIn"), "{reason}");
        // 00030 D9: a page's name is not kept with its attempts.
        assert!(!reason.contains("Acme"), "{reason}");
    }

    linked.fake.post_then_hold();
    adapter.limit = Duration::from_millis(300);
    let (state, reason) = linked.publish(&adapter, &linked.page).await;
    assert_eq!(state, OutcomeUnknown);
    assert!(reason.contains("did not answer within"), "{reason}");
    assert_eq!(linked.fake.posts().len(), 1);
    linked.instance.close().await;
}

#[tokio::test]
async fn a_post_that_never_reached_linkedin_fails() {
    let linked = Linked::start().await;
    let mut adapter = linked.adapter();
    let nowhere = Url::parse("http://127.0.0.1:9/").unwrap();
    adapter.linkedin = LinkedIn::local(&nowhere, None, None);
    let (state, reason) = linked.publish(&adapter, &linked.profile).await;
    assert_eq!(state, Failed);
    assert!(reason.contains("could not reach LinkedIn"), "{reason}");

    let other_key = "ff".repeat(32);
    adapter.credentials = Arc::new(Credentials::from_hex(&other_key).unwrap());
    let (state, reason) = linked.publish(&adapter, &linked.profile).await;
    assert_eq!(state, Failed);
    assert!(reason.contains("CREDENTIALS_KEY"), "{reason}");
    assert_eq!(linked.status(&linked.profile).await, "active");
    linked.instance.close().await;
}

#[tokio::test]
async fn a_page_gets_nothing_once_its_access_has_ended() {
    let linked = Linked::start().await;
    sqlx::query("UPDATE pipewhere.linkedin_channel SET token_expires_at = now()")
        .execute(&linked.instance.api_db)
        .await
        .unwrap();

    let (state, reason) = linked.publish(&linked.adapter(), &linked.page).await;
    assert_eq!(state, Failed);
    assert!(reason.contains("Connect the page again"), "{reason}");
    assert!(linked.fake.posts().is_empty());

    // LinkedIn decides when a profile's access ends.
    let (state, _) = linked.publish(&linked.adapter(), &linked.profile).await;
    assert_eq!(state, Published);
    linked.instance.close().await;
}

#[tokio::test]
async fn a_pages_name_goes_before_its_access_ends() {
    let linked = Linked::start().await;
    let db = &linked.instance.api_db;
    let working = link(
        db,
        &linked.organization_id,
        &linked.fake,
        "urn:li:organization:1002",
        "Beta",
    )
    .await;
    sqlx::query(
        "UPDATE pipewhere.linkedin_channel SET token_expires_at = now() + interval '23 hours'
         WHERE channel_id <> $1",
    )
    .bind(&working)
    .execute(db)
    .await
    .unwrap();

    linked.adapter().forget_page_names().await.unwrap();

    for (channel_id, name) in [
        (&linked.page, "Page 1001"),
        (&working, "Beta"),
        (&linked.profile, "Stan Example"),
    ] {
        let handle: String =
            sqlx::query_scalar("SELECT handle FROM pipewhere.channel WHERE id = $1")
                .bind(channel_id)
                .fetch_one(db)
                .await
                .unwrap();
        assert_eq!(handle, name);
    }
    linked.instance.close().await;
}
