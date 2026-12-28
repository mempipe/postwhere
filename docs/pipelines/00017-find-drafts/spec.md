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
    { "channel_id": "chn_…", "body": null, "timing": null },
    {
      "channel_id": "chn_…",
      "body": "Its own text",
      "timing": { "when": "now", "planned_at": null }
    }
  ],
  "revision": 1234
}
```

- **Shared and own.** A channel with a null `body` or `timing` follows the shared one, as in the composer, per [00023 D4](../00023-several-channels/spec.md).
- **An unfinished time.** `later` with a null `planned_at` means the writer wants to schedule it but has not chosen a time. Without it, such a draft would come back as "Publish now".
- **A passed time is kept.** Saving never checks that a time is still ahead. Publishing does.
- **Refused.** Blank text answers 422 `invalid_body`, per [00002 D10](../00002-publication-contract/spec.md), and so does a channel named twice. A channel outside the organization answers 422 `channel_not_found`.
- **Content saved through `POST …/contents`** is listed too, with no channels and `now`. An agent can leave writing there for a person to finish.
- **Members only.** Any member may list, save and change drafts, whatever their role. An API key gets 403 `forbidden`. No agent needs them today, and a key should not change what a member is about to publish. A key can still read and edit one content by its id, as before.

[00002 D14](../00002-publication-contract/spec.md) left content without a list. This adds one, paged the same way.

Two tables hold the plan: `draft` for the shared time, and `draft_channel` for each channel. They stay after the draft is published, and nothing reads them then.

### D4 — A draft is saved and published at one revision

Proposed: awaiting operator approval.

Two members can open the same draft. Without a check, the second save would silently replace the first, and publishing twice would post the same news twice.

A draft carries a `revision`, read from its content's row version as in [00024 D2](../00024-fix-publications/spec.md). Every save changes it. Both ways of using a draft must name the revision they were written for, and answer 409 `state_conflict` when it has changed or when the content already has a publication:

- `PATCH …/drafts/{content_id}` takes `expected_revision`.
- `POST …/publications/batch` takes an optional `draft`, with a `content_id` and an `expected_revision`. The publications are then made from that content, instead of new content.

Publishing also stores the shared text in the content, in the same transaction. What the composer shows is therefore what goes out and what the content keeps, even if the last change was never saved.

A repeated batch request still finds its publications as [00023 D1](../00023-several-channels/spec.md) describes. A draft has no publication before its batch, so the oldest one for each channel is the batch's own.

Web stops an open draft once the list shows another revision, or no longer shows it. The text stays. The writer can open the latest version, or keep their text as new writing.

### D5 — The composer saves, opens and publishes drafts

Proposed: awaiting operator approval.

- **Saving.** "Save draft" sits beside the publish button. It needs text and nothing else, so the composer can now be used before any channel is connected. Only ticked channels are saved. A text written for a channel and then unticked is not.
- **Saving is never automatic.** Leaving the page loses what was not saved, as before.
- **Finding.** "Drafts" is listed below the composer, with each draft's text, channels and time. It shows the newest five until the writer asks for all.
- **Opening.** A draft opens in the composer. If the composer holds unsaved writing, Web asks before replacing it.
- **Publishing.** The draft leaves the list once any publication is made from it. A cancelled one counts, because its card keeps the text.

An unanswered save of a new draft may have been stored. Web says to look under Drafts before saving again. Tolerated: a writer who saves again anyway gets a second copy. Nothing is posted, so this does not need the `Idempotency-Key` that [00002 D5](../00002-publication-contract/spec.md) asks of publications.
