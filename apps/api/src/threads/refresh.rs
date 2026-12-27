//! Keeping a channel's access from lapsing, per 00008 D9. A Threads token lasts
//! 60 days, and one that expired can never be refreshed.

use super::publish::{GraphError, INVALID_TOKEN, ThreadsAdapter};
use super::{LongToken, readable_text, replace_token, still_holds, unix_now};
use crate::runs::described;

impl ThreadsAdapter {
    /// Refreshes every token more than a week old, the one closest to its
    /// expiry first. A failure is logged, and the next call tries again.
    pub async fn refresh_tokens(&self) -> Result<(), sqlx::Error> {
        let due: Vec<(String, Vec<u8>)> = sqlx::query_as(
            "SELECT t.channel_id, t.access_token
             FROM pipewhere.threads_channel t
             JOIN pipewhere.channel c ON c.id = t.channel_id
             WHERE c.status = 'active' AND t.token_expires_at < now() + interval '53 days'
             ORDER BY t.token_expires_at",
        )
        .fetch_all(&self.db)
        .await?;
        for (channel_id, sealed) in due {
            if let Err(reason) = self.refresh(&channel_id, &sealed).await {
                tracing::error!(channel_id, "a Threads token was not refreshed: {reason}");
            }
        }
        Ok(())
    }

    async fn refresh(&self, channel_id: &str, sealed: &[u8]) -> Result<(), String> {
        let token = self
            .credentials
            .open(channel_id, sealed)
            .map_err(|_| "it does not open under CREDENTIALS_KEY")?;
        // The token is in the query, so errors drop the URL.
        let response = self
            .threads
            .http
            .get(self.threads.graph("refresh_access_token"))
            .query(&[("grant_type", "th_refresh_token"), ("access_token", &token)])
            .send()
            .await
            .map_err(|error| described(&error.without_url()))?;
        let status = response.status();
        let body = response
            .bytes()
            .await
            .map_err(|error| described(&error.without_url()))?;
        if !status.is_success() {
            // Meta's message can quote the token, so only its code is logged.
            let code = serde_json::from_slice::<GraphError>(&body)
                .ok()
                .and_then(|GraphError { error }| error.code);
            if code == Some(INVALID_TOKEN) {
                self.revoke(channel_id, sealed).await;
            }
            return Err(match code {
                Some(code) => format!("Threads answered {status}, with code {code}"),
                None => format!("Threads answered {status}"),
            });
        }
        let fresh: LongToken = serde_json::from_slice(&body)
            .ok()
            .filter(|fresh: &LongToken| readable_text(&fresh.access_token))
            .ok_or_else(|| format!("Threads answered {status} without a new token"))?;
        self.store(channel_id, sealed, &fresh)
            .await
            .map_err(|error| format!("the new one was not stored: {error}"))
    }

    async fn store(
        &self,
        channel_id: &str,
        sealed: &[u8],
        fresh: &LongToken,
    ) -> Result<(), sqlx::Error> {
        let mut tx = self.db.begin().await?;
        if still_holds(&mut tx, channel_id, sealed).await? {
            let sealed = self.credentials.seal(channel_id, &fresh.access_token);
            let expires_at = unix_now() + i64::from(fresh.expires_in.get());
            replace_token(&mut tx, channel_id, &sealed, expires_at).await?;
        }
        tx.commit().await
    }
}
