---
status: in-progress
---

# Intent 00029 — Write a post and follow it to each place

## Problem

Writing happens on the organization's page, in place of its list. Opening Today or Schedule, or reloading, loses anything not saved as a draft. A person cannot check the schedule while writing without risking their text.

If Postwhere does not answer after a post is sent, the person can safely send it again only until they reload. After that, they have to check whether it went out before writing it again.

Once a post is sent, the form clears and the person looks for the result in a list. There is no easy way to use an earlier text again, and nothing warns them when that text has already gone to the same channel.

## Proposed outcome

- A person can start writing from any page. Closing it returns them to where they were.
- Unsent writing stays in that browser when they move around, close it or reload the page, until they send it or clear it. That covers the text, tags, channels and times. It is kept for the organization it was written in. If the browser cannot keep it, they are told while they can still copy it.
- While they write, they see what each chosen channel will get: its text and its time. Each can have its own.
- After sending, they see each channel's result as it arrives, from the page they were on. They can leave, and anything that needs them is in Today and Schedule.
- If no answer came back, they are still told so after a reload, and can send the same request again without posting twice.
- The same unsent writing open in two windows is never posted twice.
- An earlier text can be used again. Web warns when the post it came from already went to a chosen channel, and the person decides.

This is true when a person can write, move around, reload, send to two channels and follow both results, on desktop and phone, including when one channel fails, one is unknown, or Postwhere does not answer.

## Affected users and systems

Members who write and publish in Web.

## Constraints

- Builds on the one-organization layout in 00028.
- Web shows unsent writing only to the person who wrote it, even if someone else signs in to the same browser. Saving a draft stays a deliberate step. Signing out removes unsent writing, after a warning.
- Opening a draft or an earlier text never replaces unsent writing without asking.
- Using a text again chooses no channel in advance, even when there is only one.
- A channel's unknown outcome is never sent again until a person settles it. A request that Postwhere did not answer is different, and is safe to repeat unchanged.
- Checking a text against each channel's limits stays with 00005. Images, threads and regular posting times are out of scope.
- No test or demonstration sends a real post.

## Open questions

None.
