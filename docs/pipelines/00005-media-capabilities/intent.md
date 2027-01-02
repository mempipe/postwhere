---
status: in-progress
---

# Intent 00005 — Media and channel limits

## Problem

Postwhere sends only text. A post that needs a screenshot or a demo has to be published by hand, and a person who uses the same screenshot in several posts has to find it again each time.

A text that is too long for a channel is refused only when it goes out, so a known limit becomes a missed scheduled post. Images and video add more limits. Channels differ in what they accept, and each Mastodon server sets its own limits. Providers also count text differently, for example in links and non-Latin scripts. A wrong count refuses text the provider would accept, or accepts text it will refuse.

## Proposed outcome

Images come first, then video. Each is useful by itself.

- A person can add images to a post, put them in order, describe each one for people who cannot see it, and publish them with the text to Threads and Mastodon. Later they can do the same with one video.
- They can choose a file the organization uploaded before, without uploading it again.
- While they write, they see what each channel will get, and what it will not accept: too much text, too many files, or the wrong kind or size.
- API makes the same checks when a publication is created, changed, sent again or approved. If one channel cannot take it, nothing is created, and each problem is explained.
- A planned post goes out with the files it was planned with, even if the draft changes or a file is deleted since.
- A post published by hand keeps its files, so the person can download them.
- A person sees the media in an agent's post before approving it.

This is true when a person can publish one post with two images to both networks, use one of those images again in another post, and learn before sending that a third file is too large for one channel. The same holds for one video, which goes out only once the network has finished processing it.

## Affected users and systems

Members who write, approve and publish, and agents that submit posts. Web, API, Worker, MCP, object storage, and the Threads and Mastodon adapters.

## Constraints

- The [publication contract](../00002-publication-contract/intent.md) keeps each channel's publication independent. An uncertain publish is never repeated automatically.
- RustFS owns stored files and PostgreSQL owns the references to them, per [infrastructure D4](../00001-infrastructure/spec.md). A missing file is a clear failure.
- An uploaded file belongs to one organization, and nobody outside it can find it. It stays until somebody deletes it.
- The record of a file does not assume an image or a video. Files of any kind, and folders, come later and must not need stored files to move.
- Provider limits may change or be unavailable, so a provider can still refuse a post later.
- Existing texts go out exactly as they are written today.
- A page for browsing files, writing in Markdown, editing images or video, and new platforms are out of scope.
- No test or demonstration sends a real post.

## Open questions

- Which limit values can each provider and Mastodon instance report reliably?
- How does each provider count text length, and can Pipewhere reproduce that count before publishing?
- How does Threads fetch private media without making the whole object store public?
