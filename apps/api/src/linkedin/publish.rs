//! Publishing to LinkedIn, per 00030 D5 and D6. One request posts, so there is
//! nothing to prepare.

use std::sync::Arc;
use std::time::Duration;

use reqwest::{StatusCode, Url};
use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;
use unicode_properties::{GeneralCategoryGroup, UnicodeGeneralCategory};

use super::{LinkedIn, PAGE_URN, readable_text, versioned};
use crate::channels::Provider;
use crate::credentials::Credentials;
use crate::runs::{Adapter, Commit, CommitResult, NoAdapter, described, shortened};

pub struct LinkedInAdapter {
    pub db: PgPool,
    pub credentials: Arc<Credentials>,
    pub linkedin: LinkedIn,
    /// How long a post may take before its outcome is unknown.
    pub limit: Duration,
}

#[derive(sqlx::FromRow)]
struct Access {
    author: String,
    access_token: Vec<u8>,
    ended: bool,
}

#[derive(Deserialize)]
struct Error {
    message: String,
}

impl Adapter for LinkedInAdapter {
    async fn commit(&self, commit: &Commit) -> CommitResult {
        if !matches!(
            commit.provider,
            Provider::LinkedinProfile | Provider::LinkedinPage
        ) {
            return NoAdapter.commit(commit).await;
        }
        let access = sqlx::query_as::<_, Access>(
            "SELECT author, access_token, token_expires_at <= now() AS ended
             FROM pipewhere.linkedin_channel WHERE channel_id = $1",
        )
        .bind(&commit.channel_id)
        .fetch_optional(&self.db)
        .await;
        let access = match access {
            Ok(Some(access)) => access,
            Ok(None) => {
                return refused(
                    "Postwhere holds no access to this channel's account, so nothing was posted.",
                );
            }
            Err(error) => {
                return refused(format!(
                    "Postwhere could not read this channel's access, so nothing was posted: {error}"
                ));
            }
        };
        // A page's access ends before LinkedIn's token does, per 00030 D10, so
        // LinkedIn would still accept a post that people were told will fail.
        if access.ended && commit.provider == Provider::LinkedinPage {
            return refused(
                "Postwhere's access to this page has ended, so nothing was posted. Connect the page again, then retry.",
            );
        }
        let Ok(token) = self
            .credentials
            .open(&commit.channel_id, &access.access_token)
        else {
            tracing::error!(
                channel_id = commit.channel_id,
                "a channel's token does not open under CREDENTIALS_KEY"
            );
            return refused(
                "Postwhere cannot read this channel's access under CREDENTIALS_KEY, so nothing was posted. Restore the key it was sealed under, or connect the account again.",
            );
        };

        // No reason names the page: attempts outlast the time its name may be
        // kept, per 00030 D9.
        let check = "A post may exist, so check LinkedIn before resolving this publication.";
        let response = versioned(
            self.linkedin
                .http
                .post(self.linkedin.api("rest/posts"))
                .bearer_auth(&token),
        )
        .json(&json!({
            "author": access.author,
            "commentary": little(&commit.body),
            "visibility": "PUBLIC",
            "distribution": {
                "feedDistribution": "MAIN_FEED",
                "targetEntities": [],
                "thirdPartyDistributionChannels": [],
            },
            "lifecycleState": "PUBLISHED",
            "isReshareDisabledByAuthor": false,
        }))
        .timeout(self.limit)
        .send()
        .await;
        let response = match response {
            Ok(response) => response,
            Err(error) if error.is_connect() => {
                return refused(format!(
                    "Postwhere could not reach LinkedIn, so nothing was posted: {}",
                    described(&error)
                ));
            }
            Err(error) if error.is_timeout() => {
                return ambiguous(format!(
                    "LinkedIn did not answer within {:?}. {check}",
                    self.limit
                ));
            }
            Err(error) => {
                return ambiguous(format!(
                    "LinkedIn did not answer: {}. {check}",
                    described(&error)
                ));
            }
        };

        let status = response.status();
        if status.is_success() {
            // The answer has no body. Its header names the post.
            let id = response
                .headers()
                .get("x-restli-id")
                .and_then(|id| id.to_str().ok())
                .filter(|id| readable_text(id));
            return match id {
                Some(id) => CommitResult::Published {
                    remote_id: id.to_owned(),
                    remote_url: address(id),
                },
                None => ambiguous(format!(
                    "LinkedIn answered {status} without the post's id. {check}"
                )),
            };
        }
        // 00002 D4: a server error does not show that nothing was posted.
        if status.is_server_error() {
            return ambiguous(format!("LinkedIn answered {status}. {check}"));
        }
        if status == StatusCode::UNAUTHORIZED {
            self.revoke(&commit.channel_id, &access.access_token).await;
            return refused(
                "LinkedIn no longer accepts Postwhere's access to this account, so nothing was posted. Connect the account again, then retry.",
            );
        }
        let message = response
            .json::<Error>()
            .await
            .map(|Error { message }| format!(" LinkedIn said: {}", shortened(&message)))
            .unwrap_or_default();
        refused(match status {
            StatusCode::FORBIDDEN if commit.provider == Provider::LinkedinPage => format!(
                "LinkedIn does not let the person who connected this page post to it, so nothing was posted. Check their role on the page, or have someone who manages it connect it again.{message}"
            ),
            StatusCode::UPGRADE_REQUIRED => format!(
                "LinkedIn has retired the version of its API that this copy of Postwhere uses, so nothing was posted. Update Postwhere, then retry.{message}"
            ),
            _ => format!("LinkedIn refused the post with {status}.{message}"),
        })
    }
}

impl LinkedInAdapter {
    /// Replaces the name of each page whose access is ending with its number,
    /// per 00030 D9. It runs hourly, and starts a day ahead so that a run that
    /// fails has others after it.
    pub async fn forget_page_names(&self) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE pipewhere.channel c SET handle = replace(l.author, $1, 'Page ')
             FROM pipewhere.linkedin_channel l
             WHERE l.channel_id = c.id AND c.provider = 'linkedin_page'
               AND l.token_expires_at < now() + interval '1 day'
               AND c.handle <> replace(l.author, $1, 'Page ')",
        )
        .bind(PAGE_URN)
        .execute(&self.db)
        .await?;
        Ok(())
    }

    /// Shows that the channel cannot publish, per 00004 D9, unless it no longer
    /// holds `sealed`, the token LinkedIn refused. The lock comes first, in a
    /// statement of its own, so the check reads a token stored while it waited.
    async fn revoke(&self, channel_id: &str, sealed: &[u8]) {
        let revoked = async {
            let mut tx = self.db.begin().await?;
            sqlx::query("SELECT FROM pipewhere.channel WHERE id = $1 FOR UPDATE")
                .bind(channel_id)
                .execute(&mut *tx)
                .await?;
            sqlx::query(
                "UPDATE pipewhere.channel SET status = 'access_revoked'
                 WHERE id = $1 AND EXISTS (SELECT 1 FROM pipewhere.linkedin_channel
                                           WHERE channel_id = $1 AND access_token = $2)",
            )
            .bind(channel_id)
            .bind(sealed)
            .execute(&mut *tx)
            .await?;
            tx.commit().await
        };
        if let Err(error) = revoked.await {
            tracing::error!(
                channel_id,
                "a revoked channel's status was not recorded: {error}"
            );
        }
    }
}

fn address(urn: &str) -> Option<String> {
    Url::parse(&format!("https://www.linkedin.com/feed/update/{urn}/"))
        .ok()
        .map(String::from)
}

/// The text in LinkedIn's `little` format, per 00030 D5. Reserved characters
/// stand for themselves only behind a backslash, and a hashtag is written out.
fn little(text: &str) -> String {
    let mut little = String::with_capacity(text.len());
    let mut before = ' ';
    let mut rest = text.chars();
    while let Some(next) = rest.next() {
        if next == '#' && (before.is_whitespace() || before == '(') {
            let word: String = rest
                .clone()
                .take_while(|&c| c.is_alphanumeric() || c == '_' || is_mark(c))
                .collect();
            if let Some(last) = word
                .chars()
                .last()
                .filter(|_| word.chars().any(char::is_alphabetic))
            {
                little.push_str(r"{hashtag|\#|");
                word.chars().for_each(|c| escape(&mut little, c));
                little.push('}');
                rest.nth(word.chars().count() - 1);
                before = last;
                continue;
            }
        }
        escape(&mut little, next);
        before = next;
    }
    little
}

/// An accent or vowel sign that belongs to the letter before it, as in Hindi.
fn is_mark(c: char) -> bool {
    c.general_category_group() == GeneralCategoryGroup::Mark
}

fn escape(little: &mut String, c: char) {
    if r"|{}@[]()<>#\*_~".contains(c) {
        little.push('\\');
    }
    little.push(c);
}

fn refused(reason: impl Into<String>) -> CommitResult {
    CommitResult::Refused {
        reason: reason.into(),
    }
}

fn ambiguous(reason: impl Into<String>) -> CommitResult {
    CommitResult::Ambiguous {
        reason: reason.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::little;

    #[test]
    fn reserved_characters_stand_for_themselves() {
        assert_eq!(
            little(r"a (b) [c] {d} <e> f@g.co h_i *j* ~k~ l|m \n"),
            r"a \(b\) \[c\] \{d\} \<e\> f\@g.co h\_i \*j\* \~k\~ l\|m \\n"
        );
        assert_eq!(little("Línea 1\n\n日本語 👋"), "Línea 1\n\n日本語 👋");
    }

    #[test]
    fn a_hashtag_is_written_out() {
        assert_eq!(
            little("#Rust and (#open_source), #日本"),
            r"{hashtag|\#|Rust} and \({hashtag|\#|open\_source}\), {hashtag|\#|日本}"
        );
    }

    #[test]
    fn a_hashtag_keeps_its_combining_marks() {
        assert_eq!(
            little("#हिन्दी दिवस #cafe\u{301}"),
            "{hashtag|\\#|हिन्दी} दिवस {hashtag|\\#|cafe\u{301}}"
        );
    }

    #[test]
    fn a_hash_that_starts_no_word_is_text() {
        assert_eq!(
            little("# 1, #1, C#, https://a.co/b#c_d"),
            r"\# 1, \#1, C\#, https://a.co/b\#c\_d"
        );
    }
}
