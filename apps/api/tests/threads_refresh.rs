//! Keeping a Threads channel's access from lapsing, per 00008 D9, against a fake
//! Threads.

mod support;

use std::sync::Arc;
use std::time::Duration;

use postwhere_api::channels::Provider;
use postwhere_api::credentials::Credentials;
use postwhere_api::ids::new_id;
use postwhere_api::runs::{Adapter, Commit, PUBLISH_LIMIT, Preparation};
use postwhere_api::threads::ThreadsAdapter;
use reqwest::StatusCode;
use sqlx::{Postgres, Transaction};
use support::threads::{FakeThreads, STAN, link};
use support::{CREDENTIALS_KEY, Instance};
use tokio::sync::Semaphore;
use tokio::task::JoinHandle;

struct Linked {
    instance: Instance,
    fake: FakeThreads,
    organization_id: String,
}

#[derive(Debug, PartialEq)]
struct Held {
    token: String,
    days_left: i32,
    status: String,
}

impl Linked {
    async fn start() -> Self {
        let instance = Instance::start().await;
        let fake = FakeThreads::start().await;
        let owner = instance.sign_up("owner@example.com").await;
        let organization_id = instance.create_organization(&owner, "acme").await;
        Self {
            instance,
            fake,
            organization_id,
        }
    }

    fn adapter(&self) -> ThreadsAdapter {
        ThreadsAdapter {
            db: self.instance.api_db.clone(),
            credentials: Arc::new(credentials()),
            threads: self.fake.client(),
            limit: PUBLISH_LIMIT,
        }
    }

    /// A channel whose token has `days` and an hour left, and that token.
    async fn channel(&self, days: i32) -> (String, String) {
        let db = &self.instance.api_db;
        let (channel_id, token) = link(db, &self.organization_id, &self.fake, &STAN).await;
        sqlx::query(
            "UPDATE pipewhere.threads_channel
             SET token_expires_at = now() + make_interval(days => $2, hours => 1)
             WHERE channel_id = $1",
        )
        .bind(&channel_id)
        .bind(days)
        .execute(db)
        .await
        .unwrap();
        (channel_id, token)
    }

    async fn held(&self, channel_id: &str) -> Held {
        let (sealed, days_left, status): (Vec<u8>, i32, String) = sqlx::query_as(
            "SELECT t.access_token,
                    round(extract(epoch FROM t.token_expires_at - now()) / 86400)::integer,
                    c.status
             FROM pipewhere.threads_channel t JOIN pipewhere.channel c ON c.id = t.channel_id
             WHERE t.channel_id = $1",
        )
        .bind(channel_id)
        .fetch_one(&self.instance.api_db)
        .await
        .unwrap();
        Held {
            token: credentials().open(channel_id, &sealed).unwrap(),
            days_left,
            status,
        }
    }

    /// Gives the channel a new token as connecting it again does, in a
    /// transaction the caller commits.
    async fn reconnect(&self, channel_id: &str) -> (String, Transaction<'static, Postgres>) {
        let token = self.fake.grant(&STAN);
        let mut tx = self.instance.api_db.begin().await.unwrap();
        sqlx::query("UPDATE pipewhere.channel SET status = 'active' WHERE id = $1")
            .bind(channel_id)
            .execute(&mut *tx)
            .await
            .unwrap();
        sqlx::query(
            "UPDATE pipewhere.threads_channel
             SET access_token = $2, token_expires_at = now() + interval '60 days'
             WHERE channel_id = $1",
        )
        .bind(channel_id)
        .bind(credentials().seal(channel_id, &token))
        .execute(&mut *tx)
        .await
        .unwrap();
        (token, tx)
    }

    /// Starts a refresh, and waits until Threads has decided it. Its answer
    /// arrives once the gate has a permit.
    async fn refreshing(&self) -> (Arc<Semaphore>, JoinHandle<Result<(), sqlx::Error>>) {
        let gate = self.fake.hold_refreshes();
        let asked = self.fake.refresh_requests();
        let adapter = self.adapter();
        let refresh = tokio::spawn(async move { adapter.refresh_tokens().await });
        let requested = async {
            while self.fake.refresh_requests() == asked {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(5), requested)
            .await
            .expect("the token is sent to Threads");
        (gate, refresh)
    }

    async fn wait_for_a_blocked_query(&self) {
        let blocked = async {
            loop {
                let waiting: bool = sqlx::query_scalar(
                    "SELECT EXISTS (SELECT 1 FROM pg_stat_activity
                     WHERE datname = current_database() AND wait_event_type = 'Lock')",
                )
                .fetch_one(&self.instance.admin)
                .await
                .unwrap();
                if waiting {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(5), blocked)
            .await
            .expect("the answer waits for the reconnect");
    }
}

fn credentials() -> Credentials {
    Credentials::from_hex(CREDENTIALS_KEY).unwrap()
}

fn held(token: &str, days_left: i32, status: &str) -> Held {
    Held {
        token: token.to_owned(),
        days_left,
        status: status.to_owned(),
    }
}

#[tokio::test]
async fn a_token_over_a_week_old_is_replaced_and_a_newer_one_is_left() {
    let linked = Linked::start().await;
    let (old, _) = linked.channel(52).await;
    let (new, new_token) = linked.channel(53).await;

    linked.adapter().refresh_tokens().await.unwrap();

    assert_eq!(linked.held(&old).await, held("refreshed-1", 60, "active"));
    assert_eq!(linked.held(&new).await, held(&new_token, 53, "active"));
    // The new token is a week from its next refresh.
    linked.adapter().refresh_tokens().await.unwrap();
    assert_eq!(linked.fake.refresh_requests(), 1);
    linked.instance.close().await;
}

#[tokio::test]
async fn a_token_threads_no_longer_accepts_revokes_the_channel_once() {
    let linked = Linked::start().await;
    let (channel_id, token) = linked.channel(20).await;
    linked.fake.revoke(&token);

    linked.adapter().refresh_tokens().await.unwrap();
    linked.adapter().refresh_tokens().await.unwrap();

    assert_eq!(
        linked.held(&channel_id).await,
        held(&token, 20, "access_revoked")
    );
    assert_eq!(linked.fake.refresh_requests(), 1);
    linked.instance.close().await;
}

#[tokio::test]
async fn a_failure_that_says_nothing_about_the_token_is_tried_again() {
    let linked = Linked::start().await;
    let (channel_id, token) = linked.channel(20).await;
    for (status, body) in [
        (StatusCode::INTERNAL_SERVER_ERROR, "{}"),
        (
            StatusCode::BAD_REQUEST,
            r#"{"error":{"message":"Application request limit reached","code":4}}"#,
        ),
        (StatusCode::OK, "not JSON"),
        (
            StatusCode::OK,
            r#"{"access_token":"expired","token_type":"bearer","expires_in":0}"#,
        ),
    ] {
        linked.fake.refuse_refreshes(status, body);
        linked.adapter().refresh_tokens().await.unwrap();
        assert_eq!(
            linked.held(&channel_id).await,
            held(&token, 20, "active"),
            "{status} {body}"
        );
    }

    linked.fake.allow_refreshes();
    linked.adapter().refresh_tokens().await.unwrap();
    assert_eq!(
        linked.held(&channel_id).await,
        held("refreshed-5", 60, "active")
    );
    linked.instance.close().await;
}

#[tokio::test]
async fn a_channel_that_cannot_be_refreshed_does_not_stop_the_next() {
    let linked = Linked::start().await;
    let (unreadable, _) = linked.channel(10).await;
    let other_key = Credentials::from_hex(&"ab".repeat(32)).unwrap();
    sqlx::query("UPDATE pipewhere.threads_channel SET access_token = $2 WHERE channel_id = $1")
        .bind(&unreadable)
        .bind(other_key.seal(&unreadable, "token"))
        .execute(&linked.instance.api_db)
        .await
        .unwrap();
    let (channel_id, _) = linked.channel(20).await;

    linked.adapter().refresh_tokens().await.unwrap();

    assert_eq!(
        linked.held(&channel_id).await,
        held("refreshed-1", 60, "active")
    );
    // The key is at fault, not the channel, so its access is not revoked.
    let status: String = sqlx::query_scalar("SELECT status FROM pipewhere.channel WHERE id = $1")
        .bind(&unreadable)
        .fetch_one(&linked.instance.api_db)
        .await
        .unwrap();
    assert_eq!(status, "active");
    linked.instance.close().await;
}

#[tokio::test]
async fn an_answer_about_a_token_a_reconnect_replaced_changes_nothing() {
    let linked = Linked::start().await;
    for accepted in [true, false] {
        for committed_first in [true, false] {
            let (channel_id, token) = linked.channel(20).await;
            if !accepted {
                linked.fake.revoke(&token);
            }
            let (gate, refresh) = linked.refreshing().await;
            let (reconnected, tx) = linked.reconnect(&channel_id).await;
            if committed_first {
                tx.commit().await.unwrap();
                gate.add_permits(1);
            } else {
                gate.add_permits(1);
                linked.wait_for_a_blocked_query().await;
                tx.commit().await.unwrap();
            }
            refresh.await.unwrap().unwrap();

            assert_eq!(
                linked.held(&channel_id).await,
                held(&reconnected, 60, "active"),
                "accepted: {accepted}, committed first: {committed_first}"
            );
        }
    }
    linked.instance.close().await;
}

#[tokio::test]
async fn a_publication_refused_during_a_refresh_leaves_the_channel_active() {
    let linked = Linked::start().await;
    let (channel_id, _) = linked.channel(20).await;
    let (gate, refresh) = linked.refreshing().await;

    // Threads no longer accepts the old token, and the new one is on its way.
    let refused = linked
        .adapter()
        .prepare(&Commit {
            provider: Provider::Threads,
            body: "Hello from Postwhere".to_owned(),
            publication_id: new_id("publication"),
            channel_id: channel_id.clone(),
            attempt_id: new_id("publication_attempt"),
        })
        .await;
    assert!(
        matches!(refused, Preparation::Refused { .. }),
        "{refused:?}"
    );
    gate.add_permits(1);
    refresh.await.unwrap().unwrap();

    assert_eq!(
        linked.held(&channel_id).await,
        held("refreshed-1", 60, "active")
    );
    linked.instance.close().await;
}
