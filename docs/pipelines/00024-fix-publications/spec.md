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

### D2 — A form sends only what the member changed

Proposed: awaiting operator approval.

"Change" opens a form on the publication's card, holding its text and time as they were when it opened. Saving sends only the fields the member changed. A colleague's change to the other field therefore stays. If both change the same field, the last save wins. Tolerated: the card then shows the result, and either can change it again.

The list's refresh does not touch an open form. If the publication moves to a state that no longer allows the change, the form says so and cannot be saved. What was typed stays until the member closes it. API's own check decides when both happen at once, per [00002 D16](../00002-publication-contract/spec.md).

An agent's draft past its deadline cannot be approved. The card used to say to ask the agent again. It now says to change the time first.

### D3 — Sending again saves the text, then retries

Proposed: awaiting operator approval.

"Send again" opens a form with the failed publication's text, and a choice of now or a later time. It sends the changed text first, and then the retry, because [00002 D15](../00002-publication-contract/spec.md) keeps them as two requests. If the second one fails, the new text is kept and the publication is still failed. Pressing the button again finishes the work.

The form makes one `Idempotency-Key`, and uses it again until the member chooses another time, per [00002 D5 and D17](../00002-publication-contract/spec.md). A repeated click or a lost answer therefore retries once. After a lost answer the list reloads, so the card shows whether the retry took effect.

### D4 — Settling starts with looking for the post

Proposed: awaiting operator approval.

"Say what happened" names the account to look at, and offers "The post is there" and "Nothing was posted". Neither is chosen in advance. The second one warns that sending the text again posts it twice if the post was there after all. The publication then becomes failed, and can be sent again from the same card.
