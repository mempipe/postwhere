# Spec 00017 — Find draft content

The intent has no open questions.

## Decisions

### D1 — A draft keeps its channels, texts and times

The operator chose this on 2026-12-28. The first version of the intent kept only the text.

A draft is content that has no publication yet. What is planned for it is stored beside the content, not in it. Content itself still has no channel or time, as [00002 D1](../00002-publication-contract/spec.md) says. The plan is not a publication: it has no state, Worker never reads it, and it never appears in the list of publications.

### D2 — Drafts cannot be deleted yet

The operator chose this on 2026-12-28. A draft nobody wants stays in the list. The operator can still reuse it by changing its text.

What would bring this back: unwanted drafts make the list hard to use.

### D3 — Drafts have their own endpoints, for members only

Proposed: awaiting operator approval.

| Request                       | Effect                                                        |
| ----------------------------- | ------------------------------------------------------------- |
| `GET …/drafts`                | Lists the organization's drafts, newest first, 100 to a page. |
| `POST …/drafts`               | Saves new content with its plan.                              |
| `PATCH …/drafts/{content_id}` | Replaces the text and the whole plan.                         |

A draft reads:

```json
{
  "content_id": "cnt_…",
  "organization_id": "org_…",
  "body": "The shared text",
  "timing": { "when": "later", "planned_at": "2099-01-01T09:00:00Z" },
  "channels": [
    { "channel_id": "chn_…", "chosen": true, "body": null, "timing": null },
    {
      "channel_id": "chn_…",
      "chosen": false,
      "body": "Its own text",
      "timing": { "when": "now", "planned_at": null }
    }
  ],
  "revision": 1234
}
```

- **Shared and own.** A channel with a null `body` or `timing` follows the shared one, as in the composer, per [00023 D4](../00023-several-channels/spec.md).
- **A channel left out.** `chosen` is false for a channel the writer unticked. It is not part of the plan, but keeps what was written for it, so the text returns when the channel is ticked again.
- **An unfinished time.** `later` with a null `planned_at` means the writer wants to schedule it but has not chosen a time. Without it, such a draft would come back as "Publish now".
- **A passed time is kept.** Saving never checks that a time is still ahead. The composer checks before it publishes. API itself accepts a passed time, as [00002 D12](../00002-publication-contract/spec.md) says.
- **Refused.** Blank text answers 422 `invalid_body`, per [00002 D10](../00002-publication-contract/spec.md), and so does a channel named twice. A channel outside the organization answers 422 `channel_not_found`.
- **Content saved through `POST …/contents`** is listed too, with no channels and `now`. An agent can leave writing there for a person to finish.
- **Members only.** Any member may list, save and change drafts, whatever their role. An API key gets 403 `forbidden`. No agent needs them today, and a key should not change what a member is about to publish. A key can still read and edit one content by its id, as before.

[00002 D14](../00002-publication-contract/spec.md) left content without a list. This adds one, paged the same way.

Two tables hold the plan: `draft` for the shared time, and `draft_channel` for each channel. They stay after the draft is published, and nothing reads them then.

### D4 — A draft is saved and published at one revision

Overturns: 00023 D1, its rule for finding the publications of a repeated batch.

Proposed: awaiting operator approval.

Two members can open the same draft. Without a check, the second save would silently replace the first, and publishing twice would post the same news twice.

A draft carries a `revision`, read from its content's row version as in [00024 D2](../00024-fix-publications/spec.md). Every save changes it. Both ways of using a draft must name the revision they were written for, and answer 409 `state_conflict` when it has changed or when the content already has a publication:

- `PATCH …/drafts/{content_id}` takes `expected_revision`.
- `POST …/publications/batch` takes an optional `draft`, with a `content_id` and an `expected_revision`. The publications are then made from that content, instead of new content.

This covers requests that name a draft. `POST …/publications` with a `content_id` stays a way to publish the same content once more, per [00002 D2](../00002-publication-contract/spec.md), and it can be used while someone else publishes the draft. Neither Web nor MCP sends it.

Publishing also stores the shared text in the content, in the same transaction. What the composer shows is therefore what goes out and what the content keeps, even if the last change was never saved.

**Repeated batches.** Each publication now stores the batch that created it, in a column API does not show. [00023 D1](../00023-several-channels/spec.md) stored nothing, and took the oldest publication for each channel as the batch's own. That can be wrong once the content exists before the batch. A single publication made from the same content at that moment could have the older id, and the repeated batch would answer with it. The migration marks earlier batches by the old rule. A repeated request reads only the channels it names, as before, so earlier keys answer as they did.

**In Web.** When API refuses an open draft, the form stops and the text stays. The writer can open the latest version, or keep their text as new writing. Tolerated: they learn of a colleague's change only when they save or publish. Watching for it would mean loading every draft every few seconds.

### D5 — The composer saves, opens and publishes drafts

Proposed: awaiting operator approval.

- **Saving.** "Save draft" sits beside the publish button. It needs text and nothing else, so the composer can now be used before any channel is connected. A channel's own text and time are saved even while it is unticked, as [00023 D4](../00023-several-channels/spec.md) keeps them in the composer.
- **The only channel.** While one channel can publish, it starts ticked, so publishing is as quick as before. It now has a checkbox, so a writer can save a draft for no channel at all.
- **Times.** A time the writer does not touch is saved and published exactly as it was, in any time zone.
- **Saving is never automatic.** Leaving the page loses what was not saved, as before.
- **Finding.** "Drafts" is listed below the composer, with each draft's text, channels and time. It shows the newest five until the writer asks for all. Drafts load when the page opens or is returned to, after a save, and on request. If they fail to load, the publications still show.
- **Opening.** A draft opens in the composer. If the composer holds unsaved writing, Web asks before replacing it.
- **Publishing.** The draft leaves the list once any publication is made from it. A cancelled one counts, because its card keeps the text.

An unanswered save of a new draft may have been stored. Web says to look under Drafts before saving or publishing the text again. Tolerated: a writer who goes on anyway leaves a copy among the drafts. Saving posts nothing, so it does not take the `Idempotency-Key` that [00002 D5](../00002-publication-contract/spec.md) asks of publications.
