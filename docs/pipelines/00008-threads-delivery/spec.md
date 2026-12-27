# Spec 00008 — Threads delivery

## Decisions

### D1 — Tester access is enough to publish for the operator's own accounts

This answers the open question "Does owned-account access to Threads require full app review, or can development-mode tester access suffice?"

Tester access suffices. A Meta app that has not passed App Review can use `threads_basic` and `threads_content_publish` for the Threads accounts listed as its Threads Testers. A self-hosting operator creates their own Meta app, adds each account they post to as a tester, and accepts the invitation in that account's settings on threads.com. The README's "Connect a Threads account" gives the steps. It is the operator's way to learn what Meta access their deployment needs before connecting, as the intent asks.

No business verification is needed for this. An account that is not a tester cannot approve the app, and Meta answers error 1349245 until the invitation is accepted.

This was found in Meta's Threads API documentation on 2026-11-29. On 2026-12-27 a new Meta app that had not been through App Review published for its tester's account, with a token from the dashboard. A tester approving the app through the redirect has not been checked.

### D2 — A `threads_publish` whose outcome is unknown is never sent again

This answers the open question "If `threads_publish` is re-issued with an already-published `creation_id`, does it deduplicate, and can container status settle a timed-out publish?"

Neither is relied on.

- **Deduplication.** Meta does not document what a second `threads_publish` of one container does. So Pipewhere sends it once per attempt. A publish whose answer is lost leaves the publication `outcome_unknown`, per [publication contract D4](../00002-publication-contract/spec.md), and the operator checks the account. The same holds when Pipewhere stops during the commit, per [scheduling and recovery D8](../00003-scheduling-recovery/spec.md).
- **Settling by status.** A container's status can show `PUBLISHED`, but its documented fields do not include the post's id. A `Published` result needs that id, per [scheduling and recovery D18](../00003-scheduling-recovery/spec.md). A status that is not yet `PUBLISHED` cannot settle it either, because the publish may still be in flight. So the status does not settle a timed-out publish.

A person's retry makes a new attempt, with a new container. If the first post exists, the retry posts a second one. That is the case publication contract D4 counts as the failure that cannot be undone, so each ambiguous reason tells the operator to check the account before resolving the publication.

What would overturn this: Meta documenting that a repeated `threads_publish` answers the first post, or that a container's status gives the post's id.

### D3 — An operator connects Threads through Meta's redirect, with an optional Meta app

Connecting follows the Mastodon flow from [provider delivery D3](../00004-provider-delivery/spec.md):

1. An owner or admin asks API for an authorization: `POST /v1/orgs/{organization_id}/channels/threads/authorizations`. API answers its id and an `authorize_url` at `https://threads.com/oauth/authorize`. The URL asks for `threads_basic,threads_content_publish`, with the authorization's id as `state`.
2. The operator approves Pipewhere at Threads. Threads sends the browser to Web's `/connect/threads` with `code` and `state`.
3. Web hands both to API: `POST /v1/orgs/{organization_id}/channels/threads`. API trades the code for an hour-long token, then that token for a 60-day one, and reads the profile's id and username.

The Meta app is optional. `THREADS_APP_ID` and `THREADS_APP_SECRET` configure it, and they are set together or not at all. Without them, both endpoints answer 503 `threads_not_configured`, and Web does not show Connect Threads. A Mastodon-only deployment keeps working, and an operator can still connect Threads with a token, per D8. Worker holds no app, because publishing needs only the channel's token.

Meta accepts only an HTTPS redirect address, and not `localhost`. So `WEB_URL` must be an HTTPS address that Meta can name. A deployment at `http://localhost:3000` cannot connect Threads this way. The operator chose on 2026-11-29 to build this flow and test it on an HTTPS server, rather than build a manual way to paste a code.

Threads appends `#_` to its redirect. A browser keeps the fragment out of the query, and API drops a trailing `#_` from a code that carries it.

Errors reuse Mastodon's codes:

- `authorization_refused`: Threads answered 4xx to the code or the token.
- `instance_unavailable`: Threads could not be reached, or answered 5xx or a body Pipewhere cannot read.

Requests that carry the app's secret or a token in their query are logged without their URL.

### D4 — A connection is bound to its organization, and reconnecting keeps the channel

These follow [provider delivery D2 and D4](../00004-provider-delivery/spec.md):

- `threads_authorization` records which organization started each connection. Finishing it deletes the row first, so a code works once, and only within an hour, in the organization that started it.
- A channel links an organization to a Threads profile, keyed by the profile's `user_id`. Connecting a profile the organization already links updates that channel's token and handle and sets it `active`, and answers 200. Its id and history stay. Otherwise API makes a channel and answers 201. Another organization linking the same profile gets its own channel.
- The handle is `@username`.
- The 60-day token is sealed under `CREDENTIALS_KEY` with the channel's id, per provider delivery D5, in `threads_channel`, with the time it expires.

### D5 — The container is made in a preparing step before the commit

Binding: 00003's #33, and later pipelines that add a check of a channel before its commit.

The intent asks that "Container creation and processing happen before the commit", with `threads_publish` as the commit. So an adapter gets a second method, `prepare`, and a run calls it in the `preparing` state, before the commit claim of [scheduling and recovery D8](../00003-scheduling-recovery/spec.md):

- **`Ready`**: the step goes on to the commit claim, as before.
- **`Pending`**: the step answers `preparing`, and Worker takes another step.
- **`Refused`**: the attempt fails from `preparing`, with the reason. Nothing was posted.

Its default is `Ready`, so Mastodon's steps do not change. A publication past its deadline is not prepared, and the commit claim fails it as before. A cancel that lands during a preparation wins, because the refusal moves the publication only if it is still `preparing`.

Threads' preparation:

1. Looks for the container this attempt already made, in `threads_container`. A step can repeat after a crash, so it checks that container rather than make another.
2. Otherwise reads `threads_publishing_limit`. If the profile has used its 250 posts in 24 hours, it refuses with a reason that names the cap. Threads counts the profile's posts from every app, so organizations linking one profile share the cap, as the intent's constraint says.
3. Makes a `TEXT` container with the publication's body, and records it against the attempt.
4. Checks the container's status once a second, for up to 10 seconds:
   - `FINISHED`: records the container as ready, and answers `Pending`.
   - `IN_PROGRESS` past 10 seconds: refuses, and the operator retries.
   - `ERROR` or `EXPIRED`: refuses, with Threads' `error_message`.
   - Any other status: refuses, and says to check the account.

The next step finds the container ready, answers `Ready` without calling Threads, and commits.

**Why a finished container waits for another step.** Restate 1.7.13 asks an invocation that has been silent for a minute to suspend, as [provider delivery D8](../00004-provider-delivery/spec.md) explains. Each call before the commit has 10 seconds, so a preparation takes at most about 40 seconds. The commit takes up to 30 seconds, then up to 10 more for the post's address. Both together could pass a minute, so they run in separate steps.

Each step stays a `ctx.run` entry named `step`, per [scheduling and recovery D6](../00003-scheduling-recovery/spec.md). The wait between checks happens inside the step, so the journal holds no sleep entries.

**Every call before the commit refuses on failure**, including a timeout and a 5xx. None of them posts anything. A container made but never published expires after 24 hours. Threads' code 190 also sets the channel `access_revoked`, as in D6.

**[Scheduling and recovery D4](../00003-scheduling-recovery/spec.md)** fails a publication before its commit because of its channel only on the status read at the claim. The preparation keeps to it in two ways:

- **Pipewhere's own checks wait for the commit.** When Pipewhere holds no access for the channel, or its token does not open under `CREDENTIALS_KEY`, the preparation answers `Ready` without calling Threads. The commit then refuses after the claim, as Mastodon's does. For the same reason, the preparation does not check the token's expiry, per D7.
- **Threads' answers follow D4's rule for a provider call.** The preparation's calls are made for the commit, and the intent puts them before it. So a request Threads rejects fails with Threads' reason, and code 190 sets the channel `access_revoked`, as D4 allows for a failure that shows the channel itself is broken. The cap check is one of these answers: it compares the counts Threads answers at that moment, and Pipewhere keeps no record of the profile's posts.

When #33 adds D4's status check at the claim, a Threads publication has already called Threads in its preparation. A channel that cannot publish would then fail with Threads' reason instead of its status. #33 makes that check before the preparation calls Threads too, such as in the step's read of the unprepared publication.

A later pipeline is in violation if it:

- fails a publication in its preparation on a check of Pipewhere's own about the channel;
- adds a status check at the claim that a preparation runs ahead of, so a channel that cannot publish reaches the provider.

**Meta's 30 seconds.** Meta's guide recommends waiting about 30 seconds before publishing. Pipewhere waits for the container's status instead. A text container is usually `FINISHED` within 1 or 2 seconds.

Rejected: making the container inside the commit. A crash while making it would leave the publication `outcome_unknown`, though nothing was posted. It would also make the container part of the commit, which the intent rules out.

Tolerated:

- **A slow container fails the publication rather than waiting longer.**
  - Likelihood: text normally finishes within 2 seconds, well inside 10.
  - Impact: one failed publication, with a reason saying to retry.
  - Recoverability: the operator retries it.
  - Cost: waiting across steps would need a time limit kept per container.
- **A failure to read the cap fails the publication**, rather than publishing without the check. The reason gives the cause, and the operator retries.

What would overturn this:

- Media, which needs longer processing, per [intent 00005](../00005-media-capabilities/intent.md).
- A provider whose preparation must judge the channel from Pipewhere's own records before the commit. The binding part would then need a new rule for where that check falls.

### D6 — How the Threads adapter maps `threads_publish`'s answer

The commit posts the ready container with `creation_id`, the channel's token as a bearer token, and a 30-second limit, per [scheduling and recovery D19](../00003-scheduling-recovery/spec.md). It maps the answer like [provider delivery D8](../00004-provider-delivery/spec.md):

| Answer | Result | Why |
| --- | --- | --- |
| 2xx with a post id | `Published` |  |
| 2xx without a post id, or a body Pipewhere cannot read | `Ambiguous` | A post may exist, and the answer cannot name it. |
| 4xx with error code 190 | `Refused`, and the channel becomes `access_revoked` | Threads answers 190 for a token that expired or was revoked. |
| Any other 4xx | `Refused`, with Threads' message | Meta answers 4xx for a request it did not act on. |
| 5xx | `Ambiguous` | Developers report a 500 for a post that was published. |
| No answer within 30 seconds | `Ambiguous` |  |
| No connection made | `Refused` | The request was never sent. |
| A connection lost after it was made | `Ambiguous` | The request may have arrived. |

After `Published`, the adapter reads the post's `permalink`, with a 10-second limit. A failure only leaves the post without an address, and API logs it. An address that is not http or https is dropped, per scheduling and recovery D18.

Threads' messages are cut to 300 characters, with U+0000 removed, as Mastodon's are.

Redirects are not followed, for provider delivery D8's reasons.

Meta's examples send `access_token` in the query. Pipewhere sends a bearer token instead, so tokens stay out of logged URLs. Two posts published on 2026-12-27 confirmed that Threads accepts one.

Not yet checked against Meta: which error Threads answers at the cap. D5 refuses before reaching it, so this matters only for a race with other posts.

What would overturn this: a 4xx from `threads_publish` for a post that was published.

### D7 — A token's expiry is recorded, and refreshing it is #60

`threads_channel.token_expires_at` records when the token stops working: 60 days after Meta issued it. The redirect gets a new token each time. A pasted token may have been issued earlier, so API stores the expiry Threads answers for it, per D8. #60, the third slice of this pipeline, reads it to refresh the token before then.

Pipewhere does not refuse an expired token itself. Threads answers code 190 for it, so the publication fails and the channel becomes `access_revoked`, per D6. The reason says to connect the account again. A check of its own would fail a publication before its commit on something other than the channel's status, which [scheduling and recovery D4](../00003-scheduling-recovery/spec.md) rules out. It would also add nothing that Threads' answer does not already give.

Until #60 lands, the operator connects the account again before the token expires. The Channels card does not show the expiry date in the meantime. The operator chose on 2026-11-29 to leave it to #60, which keeps the access from lapsing. The intent's outcome that "A connected channel's access does not lapse while the channel stays connected" is met only once #60 lands.

### D8 — An operator can also connect Threads by pasting a token

D3 chose the redirect "rather than build a manual way to paste a code". The redirect needs a Meta app's id and secret in Postwhere's settings, and an HTTPS address. A first try on one's own machine therefore needs a tunnel. This adds a second way to connect that needs neither. The redirect stays as D3 describes it, for a hosted Postwhere.

Meta's dashboard has a User Token Generator, in the settings of the app's Threads use case. On 2026-12-27 it said: "Generate long-lived access tokens for Threads Testers of this app. Tokens can only be generated for public Threads accounts." The operator still creates a Meta app and makes the account a tester, per D1. Postwhere never needs the app's id or secret, because publishing uses only the token, and Meta's refresh request lists only the token too.

**API.** An owner or admin sends the token to `POST /v1/orgs/{organization_id}/channels/threads/token`.

1. API asks Threads' `debug_token` about the token, for its expiry and its permissions.
2. API reads the profile with the token, and saves the channel as the redirect does. D4 applies unchanged: a profile the organization already links, by its `user_id`, reconnects its channel. Meta may give one account another `user_id` in another Meta app. Connecting it through a second app can then make a second channel, so the README says to reconnect through the same one.

The token travels only in the request's body. No answer returns it, and it is never logged.

| Error                   | When                                                               |
| ----------------------- | ------------------------------------------------------------------ |
| `authorization_refused` | Threads does not accept the token.                                 |
| `token_not_usable`      | The token lacks a permission D3 asks for, or expires within a day. |
| `instance_unavailable`  | As in D3.                                                          |

A token that expires within a day is refused because Meta's other tools issue tokens that last an hour. A post scheduled for tomorrow would fail, and #60 can refresh a token only once it is a day old.

**Web.** It shows the ways that can work. The operator asked on 2026-12-27 for both ways with a Meta app, and only the token without one. The last row is an addition, because Meta refuses a redirect to `localhost`.

| Postwhere has                                          | Web shows                          |
| ------------------------------------------------------ | ---------------------------------- |
| No Meta app                                            | Paste a token                      |
| A Meta app, and `WEB_URL` is HTTPS and not `localhost` | Connect Threads, and paste a token |
| A Meta app, and any other `WEB_URL`                    | Paste a token                      |

The list of channels says whether the redirect can work, in `threads_redirect`. Web already reads that list to show the card, so this needs no new endpoint or request.

Rejected:

- **Counting 60 days from the paste,** instead of asking Threads. It is wrong for a token generated earlier, and #60 would then refresh too late.
- **A redirect helper,** a public HTTPS page that sends the browser back to `localhost`. The operator would still set the app's id and secret, and the code would pass through another server.

Meta's documentation allows a tester's token as `debug_token`'s `access_token`, and does not say whether the same token can also be its `input_token`. On 2026-12-27 the real Threads accepted a token from the User Token Generator as both, and answered an expiry 60 days away.

### D9 — Worker refreshes each Threads token once a week

Proposed: awaiting operator approval.

Worker looks for tokens to refresh when it starts, and every hour after that. It refreshes the token of each `active` Threads channel that has less than 53 of its 60 days left, so a token is replaced when it is about a week old. The new one is sealed and stored with its new expiry. PostgreSQL holds all of this, so a restart loses nothing. This is the refresh D7 leaves to #60, so an operator no longer has to connect the account again every 60 days.

**Why weekly.** Meta refreshes a token that is at least 24 hours old and has not expired. A week leaves about 53 days of hourly tries before a token is lost, which outlasts any outage. Refreshing also shows whether Threads still accepts the token. So a person who removes Postwhere at Threads shows up within about a week, usually before a publication fails, as [scheduling and recovery D3](../00003-scheduling-recovery/spec.md) wants. Refreshing halfway, at 30 days, would keep the access as well, but could hide that for a month.

**What each answer does:**

| Threads' answer | What Worker does |
| --- | --- |
| A new token | Stores it. |
| Code 190 | Sets the channel `access_revoked`, as D6 does. It is not refreshed again until someone connects the account. |
| Anything else, or none | Changes nothing, logs its code, and tries again within the hour. It does not show that the channel is broken, per [scheduling and recovery D4](../00003-scheduling-recovery/spec.md). |

A token that does not open under `CREDENTIALS_KEY` is logged and left alone, because the key is at fault. One channel's failure does not stop the others.

**A channel's status is about the token it holds.** A refresh, a publication, and a person connecting the account again can overlap, so an answer can be about a token that has since been replaced. Two rules keep the status right:

- Storing a new token sets the channel `active`, whether it comes from a refresh or a connection. A refusal of the old token does not stay behind.
- An answer changes the channel only while it still holds the token that was sent. Worker locks the channel before it checks, as connecting does. Publishing follows this rule too.

**Its own loop.** Worker refreshes beside the poller, not inside a tick. A slow Threads would otherwise delay due publications and make the scheduler look stalled.

**Private profiles still have to connect again.** Meta's permission lasts 90 days. Refreshing extends it only for a public profile, and Postwhere cannot change that. When it ends, the owner connects the account again. Meta does not document what Threads then answers. If it is code 190, the channel shows `access_revoked` within about a week. If it is another code, the channel stays `active`, and a failed publication is the first sign.

Tolerated, because Meta does not say whether a refresh ends the old token:

- **A publication running during its channel's refresh could be refused.** The two must overlap within seconds, once a week. The publication fails without posting, and a retry works. The channel is `active` once the new token is stored.
- **A new token could be lost** if Threads issues it and Worker does not store it: the answer takes over 10 seconds, the connection drops, Worker stops, or PostgreSQL fails. If the old token no longer works, the channel then shows `access_revoked`, and connecting the account again fixes it.
- **Two organizations that pasted the same token** could lose it for one of them. Refreshing one channel would end the token the other holds, which then shows `access_revoked`. Pasting a token generated for that organization fixes it.

What would overturn this: Meta limiting how often a token may be refreshed, or tokens that last much less than 60 days.
