use std::time::Duration;

use postwhere_api::linkedin::LinkedInAdapter;
use postwhere_api::threads::ThreadsAdapter;
use tokio::time::{MissedTickBehavior, interval};

const TICK: Duration = Duration::from_secs(60 * 60);

/// Keeps Threads channels' access from lapsing, and LinkedIn pages' names no
/// longer than LinkedIn allows. It runs apart from the poller, so a slow Threads
/// does not delay due publications.
pub async fn run(threads: &ThreadsAdapter, linkedin: &LinkedInAdapter) {
    let mut ticks = interval(TICK);
    ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        ticks.tick().await;
        if let Err(error) = linkedin.forget_page_names().await {
            tracing::error!("LinkedIn pages' names could not be checked: {error}");
        }
        if let Err(error) = threads.refresh_tokens().await {
            tracing::error!("Threads tokens could not be checked: {error}");
        }
    }
}
