# Spec 00023 — Publishing to several channels at once

The intent has no open questions.

## Decisions

### D1 — One request creates every publication, or none

`POST …/publications/batch` takes the shared text and one entry for each channel:

```json
{
  "body": "The shared text",
  "publications": [
    { "channel_id": "chn_…" },
    { "channel_id": "chn_…", "body": "Its own text", "planned_at": "2099-01-01T09:00:00Z" }
  ]
}
```

It answers 201 with the publications, in the request's order. They are created in one transaction. If any entry is refused, nothing is created.

The other choice was one request for each channel, with the endpoint Web already used. Each request could then succeed, fail or go unanswered on its own. Web would have to hold a key for each channel, show which are done, and offer to finish the rest. With one request there is one answer, so the composer's existing "Send again" covers every channel. [Intent 00005](../00005-media-capabilities/intent.md) expects the same: a request with an invalid target creates nothing.

Until API settles a request, the composer is locked. It keeps showing the channels, texts and times it was sent with, whatever changes in the organization meanwhile.

Only creating is shared. Each publication then runs, fails or is cancelled on its own.

**The key.** The request takes one `Idempotency-Key`, per [00002 D5 and D13](../00002-publication-contract/spec.md). The key's row holds the first publication. A repeated request finds the others from the channels it names: its content is new, so for each channel the oldest publication made from that content is the one the first request created. No table changes.

**Refused with 422 `invalid_body`:** no channels, the same channel twice, or text or a time that a single publication could not have. A channel outside the organization answers `channel_not_found`. The answer does not say which channel. Tolerated, because channels cannot be deleted today.

Only a member may call it. An API key gets 403 `forbidden`, because the intent keeps agents at one publication at a time, and API counts every key as an agent, per [00010 D4](../00010-agent-access/spec.md). An entry cannot set `tolerance_seconds`, because Web does not either.

### D2 — The shared text is the content, and a publication may start with its own

The request creates one content, holding the shared text. Every publication carries its `content_id`, so they stay grouped as [00002 D2](../00002-publication-contract/spec.md) describes. An entry's `body` becomes that publication's text. Until now a publication always started as a copy of its content, and could differ only after an edit. An edit is too late for a publication that goes out now.

This extends 00002 D2 and overturns nothing in it. Each publication still owns its copy of the text, and changing the content still changes no publication.

### D3 — The operator ticks each channel, and none is ticked for them

The composer lists the channels that can publish, each with a checkbox. "Choose all" ticks every channel on offer. While only one channel can publish and nothing is written, there is nothing to tick, as before.

Before this, the composer offered the first channel. With several to choose from, a channel ticked in advance is one the operator could forget to untick, and a public post cannot be undone. Choosing one channel now takes one click.

The rules of [00016 D5](../00016-publishing-profiles/spec.md) hold for each channel. Written text never moves to another channel by itself, even when only one is left: the operator ticks it. Choosing another profile unticks the channels outside it.

Nothing else unticks a channel. One that loses access, or that someone takes out of the chosen profile, stays ticked with the reason beside it. The composer sends nothing until it can be used again or the operator unticks it. A request therefore always covers every channel the operator chose.

The ticks also stay after publications are created, for an operator who posts to the same channels again. The composer still names every channel before the next post goes out.

### D4 — A channel follows the shared text and time until it has its own

With two or more channels chosen, the composer lists what each one gets: its exact text, and when it goes out. "Change text" and "Change time" give that channel its own, starting from the shared one. "Use the shared text" and "Use the shared time" undo that.

Text and time are separate. A channel with only its own time still follows later changes to the shared text. The button says "Publish now", "Schedule", or "Publish and schedule" when some go out now and others later.

A channel's own text and time are kept when it is unticked, and return with it. They are dropped once the publications are created. Reloading the page loses them, like the rest of a draft.
