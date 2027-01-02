use postwhere_api::channels::Provider;
use postwhere_api::linkedin::LinkedInAdapter;
use postwhere_api::mastodon::MastodonAdapter;
use postwhere_api::runs::{Adapter, Commit, CommitResult, Preparation};
use postwhere_api::threads::ThreadsAdapter;

/// Hands each step to its channel's provider.
pub struct Providers {
    pub mastodon: MastodonAdapter,
    pub threads: ThreadsAdapter,
    pub linkedin: LinkedInAdapter,
}

impl Adapter for Providers {
    async fn prepare(&self, commit: &Commit) -> Preparation {
        match commit.provider {
            Provider::Mastodon => self.mastodon.prepare(commit).await,
            Provider::Threads => self.threads.prepare(commit).await,
            Provider::LinkedinProfile | Provider::LinkedinPage => {
                self.linkedin.prepare(commit).await
            }
        }
    }

    async fn commit(&self, commit: &Commit) -> CommitResult {
        match commit.provider {
            Provider::Mastodon => self.mastodon.commit(commit).await,
            Provider::Threads => self.threads.commit(commit).await,
            Provider::LinkedinProfile | Provider::LinkedinPage => {
                self.linkedin.commit(commit).await
            }
        }
    }
}
