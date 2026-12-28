# Spec 00024 — Fixing a publication from the web UI

The intent has no open questions.

## Decisions

### D1 — A post's link is enough to settle an unknown outcome

Overturns: 00002 D18, its rule that a published publication always has a `remote_id`.

Proposed: awaiting operator approval.

`POST …/resolve` with `"outcome": "published"` now takes a `remote_url`, a `remote_id`, or both. Before, it always needed the `remote_id`. The table's check changes the same way, so a published publication still always names its post. Web asks for the link only.

[00002 D18](../00002-publication-contract/spec.md) required the id because it identifies the post at its provider. A person who finds the post sees its link. A Threads link holds a short code, not the id API stores, so on Threads nobody could settle an outcome that way. Nothing reads a stored `remote_id` today.

Two other choices were rejected:

- **Web fills `remote_id` from the link.** The value would be wrong for Threads, and look right.
- **API asks the provider for the id.** That needs a lookup for each provider, for a value nothing reads.

The rest of 00002 D18 stays. The link must be http or https, and API does not check that it names a real post on the channel's account. It cannot be corrected later, and the form says so. An adapter still always answers with the id, per [00003 D18](../00003-scheduling-recovery/spec.md).

A client that expects every published publication to have a `remote_id` must now accept null.

### D2 — A form sends what the member touched, and only for what it shows

Proposed: awaiting operator approval.

"Change" opens a form on the publication's card. A field the member has not touched keeps showing the publication as it is now, and is not sent. A field they touched is always sent, so putting the old text back after a lost answer works.

**Moving on.** The intent asks that nothing is changed once a publication moved on. Web can only compare what it last loaded, so API has to check. Every publication now carries a `revision`, which differs after every edit and every change of state. Edit, retry and resolve each take an optional `expected_revision`, and answer 409 `state_conflict` when the publication has changed since. The check is part of the conditional update of [00002 D16](../00002-publication-contract/spec.md), so nothing can change in between. API reads the revision from PostgreSQL's own row version, `xmin`, so nothing new is stored.

The state alone is not enough. A publication that failed, was sent again and failed again reads the same as before.

After a refusal, the card shows the publication as it is now, and what was typed stays:

- If it left the state the form was opened for, or failed again, the form says that it moved on, and cannot be saved.
- Otherwise the member can look at the change and save again. Two members who change one publication therefore see each other's work before either replaces it.

Tolerated: a member can approve a draft that a colleague changed since the list's last refresh, up to 10 seconds before. Both may change and approve it, per [00010 D4](../00010-agent-access/spec.md).

An agent's draft past its deadline cannot be approved. The card used to say to ask the agent again. It now says to change the time first.

### D3 — Sending again saves the text shown, then retries

Proposed: awaiting operator approval.

"Send again" opens a form with the failed publication's text, and a choice of now or a later time. It saves the text it shows, and then retries, because a retry sends whatever text is stored. [00002 D15](../00002-publication-contract/spec.md) keeps them as two requests. If the second one fails, the text is kept and the publication is still failed. Pressing the button again finishes the work.

Each request names the revision it was written for, per D2, and the retry names the one the save left. The text that goes out is therefore always the text the member submitted. The save is sent even when the text was not touched. That stops a second press after an earlier one took effect unseen, and stops an earlier retry that is still on its way.

The form makes one `Idempotency-Key`, and uses it again until the member chooses another time, per [00002 D5 and D17](../00002-publication-contract/spec.md). The key's request hash takes the revision only when the request sends one, as [00003 D13](../00003-scheduling-recovery/spec.md) did for the tolerance.

Rejected: letting a retry carry the text, so that one request does both. It would change [00002 D17](../00002-publication-contract/spec.md), which has a retry keep the text, and the revision is needed without it.

### D4 — Settling starts with looking for the post

Proposed: awaiting operator approval.

"Say what happened" names the account to look at, and offers "The post is there" and "Nothing was posted". Neither is chosen in advance. The second one warns that sending the text again posts it twice if the post was there after all. The publication then becomes failed, and can be sent again from the same card. The answer holds only for the attempt the member looked into: if the publication was settled and sent again meanwhile, D2 refuses it. The card says that a member confirmed it, in place of the attempt's reason, which still says that a post may exist.
