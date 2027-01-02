//! Worker keeps Threads channels' access from lapsing, per 00008 D9.

#[path = "../../api/tests/support/mod.rs"]
mod support;

use std::sync::Arc;
use std::time::Duration;

use postwhere_api::credentials::Credentials;
use postwhere_api::linkedin::{LinkedIn, LinkedInAdapter};
use postwhere_api::runs::PUBLISH_LIMIT;
use postwhere_api::threads::ThreadsAdapter;
use postwhere_worker::refresher;
use support::threads::{FakeThreads, STAN, link};
use support::{CREDENTIALS_KEY, Instance};

#[tokio::test]
async fn worker_refreshes_a_due_token_as_soon_as_it_starts() {
    let instance = Instance::start().await;
    let fake = FakeThreads::start().await;
    let owner = instance.sign_up("owner@example.com").await;
    let organization_id = instance.create_organization(&owner, "acme").await;
    let (channel_id, _) = link(&instance.api_db, &organization_id, &fake, &STAN).await;
    sqlx::query("UPDATE pipewhere.threads_channel SET token_expires_at = now() + interval '1 day'")
        .execute(&instance.api_db)
        .await
        .unwrap();
    let credentials = Arc::new(Credentials::from_hex(CREDENTIALS_KEY).unwrap());
    let threads = ThreadsAdapter {
        db: instance.api_db.clone(),
        credentials: credentials.clone(),
        threads: fake.client(),
        limit: PUBLISH_LIMIT,
    };
    let linkedin = LinkedInAdapter {
        db: instance.api_db.clone(),
        credentials,
        linkedin: LinkedIn::live(None, None),
        limit: PUBLISH_LIMIT,
    };

    let worker = tokio::spawn(async move { refresher::run(&threads, &linkedin).await });

    let refreshed = async {
        loop {
            let refreshed: bool = sqlx::query_scalar(
                "SELECT token_expires_at > now() + interval '59 days'
                 FROM pipewhere.threads_channel WHERE channel_id = $1",
            )
            .bind(&channel_id)
            .fetch_one(&instance.api_db)
            .await
            .unwrap();
            if refreshed {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(10), refreshed)
        .await
        .expect("the token is refreshed");
    worker.abort();
    instance.close().await;
}
