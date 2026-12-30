# Spec 00020 — Remember to publish by hand

The intent has no open questions.

## Decisions

### D1 — A reminder is its own row, never a publication

Proposed: awaiting operator approval.

A **reminder** is a post that a person plans to publish outside Postwhere. It holds the network, the account, the text and the time. It is `waiting` until a member finishes or cancels it, and then `done` or `cancelled`.

It has its own table, for the reasons [00019 D1](../00019-manual-records/spec.md) gives for records. A publication needs a channel from the fixed list, and Worker acts on it when its time comes. A reminder has no channel, attempt or outcome, and Worker never reads it, so its time can pass without anything being sent. [00002 D1, D3 and D8](../00002-publication-contract/spec.md) stay as they are.

Nothing but a member's action changes a reminder. One whose time has passed is still `waiting`, however late it is.

A reminder that has ended keeps its row but leaves every list. The row stays because the writing it was made from would otherwise count as unpublished, and come back as a draft.

### D2 — The composer plans it, in the same request as the publications

The operator chose this on 2026-12-30, over a form of its own.

"By hand" can be ticked beside the channels. It asks for the network and the account, both free text, and more than one place can be added. Each place follows the shared text and time until it has its own, as a channel does under [00023 D4](../00023-several-channels/spec.md). "Publish now" makes a reminder that is due at once. The places stay in the composer afterwards, as the ticked channels do under 00023 D3.

`POST …/publications/batch` takes an optional `reminders` list beside `publications`:

```json
{
  "body": "The shared text",
  "publications": [{ "channel_id": "chn_…" }],
  "reminders": [
    {
      "network": "Reddit",
      "account": "u/acme",
      "body": "Its own text",
      "planned_at": "2099-01-01T09:00:00Z"
    }
  ]
}
```

Either list may be empty, but not both, so a post that only a person publishes needs no channel. Everything is created, or nothing is, per [00023 D1](../00023-several-channels/spec.md). A separate request would need its own answer when only one of the two succeeds.

**The key.** A repeated request finds its reminders from its content. Only this endpoint makes reminders, and it refuses content that already has one, so all of a content's reminders are from one request. When a request has no publication, the key's row holds its first reminder instead.

### D3 — A draft keeps the places too

Proposed: awaiting operator approval.

A draft's plan gains `reminders`: each place's network, account, and its own text and time if it has them. Either name may be blank until the writer publishes, like a time that is not chosen yet under [00017 D3](../00017-find-drafts/spec.md).

This extends [00017 D1](../00017-find-drafts/spec.md), which defines a draft as content with no publication. Content with a reminder is no longer a draft either. It leaves the list, and [00017 D4](../00017-find-drafts/spec.md)'s check refuses to save or publish it again.

A place that is unticked is not saved. An unticked channel keeps its own text there because the channel is still offered. A place is only what was typed. The page says so when a save leaves places out.

### D4 — Recording the live post finishes the reminder

Proposed: awaiting operator approval.

`POST …/manual-records` takes an optional `reminder_id`. In one transaction, it marks that reminder `done` and creates the record. The record is then in the organization's list, as [00019 D3](../00019-manual-records/spec.md) describes, and the reminder is not. The team sees the result once.

- **What was posted.** Web fills the form from the reminder. The member can correct any of it, because the record says what is live, not what was planned.
- **Two people finish it.** The second one gets 409 `state_conflict`, and no second record is made. The same holds for a request that is repeated after a lost answer.
- **A wrong link.** The record can be removed and the post recorded again, per [00019 D2](../00019-manual-records/spec.md). That does not bring the reminder back.

`PATCH …/reminders/{reminder_id}` changes the network, account, text or time, and `POST …/reminders/{reminder_id}/cancel` cancels. Both refuse a reminder that has ended with 409. A change can carry the `expected_revision` it was written for, per [00024 D2](../00024-fix-publications/spec.md).

### D5 — Members only

Proposed: awaiting operator approval.

Any member plans, lists, changes, finishes and cancels reminders, whatever their role, as with all publication work ([00012 D2](../00012-team-members/spec.md)). An API key gets 403 `forbidden` for each. [00010 D4](../00010-agent-access/spec.md) gives an agent nothing beyond publications, and a reminder made by an agent would put text in front of a person as if a member had approved it.

A reminder has no assignee. Anyone who sees it can publish it. Assigning work is task management, which the intent leaves out.

### D6 — Reminders are in both schedules, and a late one stays first

Proposed: awaiting operator approval.

The operator chose on 2026-12-30 that My view shows them. [00019 D3](../00019-manual-records/spec.md) left that to this pipeline.

- **The card.** It is labelled "Publish by hand", and "Due: publish by hand" once its time has come. It names the account and network, and says that Postwhere does not send it. "Copy text" copies the text. "Record the post", "Change" and "Cancel reminder" act in place, on both pages.
- **My view.** Reminders are under "Waiting" with the publications, soonest first. A late one is therefore at the top, and stays there. A reminder has no channel, so it is in no profile. It still shows when My view is narrowed to a profile, because hiding it could hide work that is due.
- **The organization's list.** Reminders are in it by their time, latest first, per [00011 D3](../00011-web-publishing-one-account/spec.md). A late one would sink below later posts, so the page says above the list how many are due and links to My view.
- **Refreshing.** Both pages refresh every 10 seconds while a reminder waits, as they do for a scheduled post. A reminder then turns due, or goes when a teammate finishes it, without a click.

Tolerated: if a teammate ends a reminder while someone is typing in its card, the card goes with what they typed. If they had just tried to save it, the page says why nothing was saved. The live post can still be recorded with "Record a post".

### D7 — The activity log covers reminders

Proposed: awaiting operator approval.

[00010 D9](../00010-agent-access/spec.md) binds this pipeline to log every action on a record. Planning, changing and cancelling a reminder are logged the same way, with `reminder_id` in the row. An ended reminder is in no list, so without the log nobody could see who cancelled it or what it said.

Finishing writes one row, the record's `create`, which also names the reminder. The log can then say that a planned post was published. The answer holds each reminder the entries name, as it is now, as it does for publications under [00010 D10](../00010-agent-access/spec.md).
