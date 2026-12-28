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

### D2 — A form acts on one revision of its publication

Proposed: awaiting operator approval.

"Change" opens a form on the publication's card. It sends only the fields the member touched. The time field shows minutes, so sending an untouched time could move it.

**Moving on.** The intent asks that nothing is changed once a publication moved on. Every publication now carries a `revision`, which differs after every edit and every change of state, and never returns to an earlier value. The state and the planned time are not enough, because a publication can fail, be sent again and read the same as before.

- **API decides.** Edit, retry and resolve each take an optional `expected_revision`, and answer 409 `state_conflict` when the publication has changed since. The check is part of the conditional update of [00002 D16](../00002-publication-contract/spec.md), so nothing can change in between. API reads the revision from PostgreSQL's own row version, `xmin`, so nothing new is stored.
- **Web stops the form.** Once the card shows another revision, the form says so and can no longer be saved. The card shows the publication as it is now. What was typed stays readable until the member closes the form.

Tolerated: any change stops the form, even one to a field the member did not touch. The member copies what they typed, and opens the form again. Two members rarely change one publication at once, and this way each sees the other's change before replacing it. The same happens when the answer to a member's own save is lost.

Tolerated: a member can approve a draft that a colleague changed since the list's last refresh, up to 10 seconds before. Both may change and approve it, per [00010 D4](../00010-agent-access/spec.md).

An agent's draft past its deadline cannot be approved. The card used to say to ask the agent again. It now says to change the time first.

### D3 — Sending again saves the text shown, then retries

Proposed: awaiting operator approval.

"Send again" opens a form with the failed publication's text, and a choice of now or a later time. It saves the text it shows, and then retries, because a retry sends whatever text is stored. [00002 D15](../00002-publication-contract/spec.md) keeps them as two requests. If the second one never arrives, the text is kept and the publication is still failed. Pressing the button again finishes the work.

Each request names the revision it was written for, per D2, and the retry names the one the save left. The text that goes out is therefore always the text the member submitted. The save is sent even when the text was not touched, so each press gives the publication a new revision. An earlier press then cannot take effect as well:

- If it already did, the save is refused, and no retry follows.
- If it is still on its way, it names an older revision, and is refused when it arrives.

Each press is therefore a new request, and makes its own `Idempotency-Key`, which [00002 D5](../00002-publication-contract/spec.md) asks of every retry. The key's request hash takes the revision only when the request sends one, as [00003 D13](../00003-scheduling-recovery/spec.md) did for the tolerance.

Rejected: letting a retry carry the text, so that one request does both. It would change [00002 D17](../00002-publication-contract/spec.md), which has a retry keep the text, and the revision is needed without it.

### D4 — Settling starts with looking for the post

Proposed: awaiting operator approval.

"Say what happened" names the account to look at, and offers "The post is there" and "Nothing was posted". Neither is chosen in advance. The second one warns that sending the text again posts it twice if the post was there after all. The publication then becomes failed, and can be sent again from the same card. The card says that a member confirmed it, in place of the attempt's reason, which still says that a post may exist.

The answer holds only for the attempt the member looked into: if the publication was settled and sent again meanwhile, D2 refuses it.
