# Spec 00029 — Write a post and follow it to each place

## Decisions

### D1 — Writing opens over the page the person is on

Proposed: awaiting operator approval.

Overturns: 00018 D4, its rule that writing stays on the organization's page.

Overturns: 00025 D5, where a card on Today opens a saved draft on another page.

"Post here" opens a dialog over any of the organization's pages, and over the person's own settings. Closing it returns them there, with the page as they left it. On a phone it fills the screen.

The address says that the composer is open. A reload therefore opens it again with the same writing.

### D2 — The browser keeps one unsent writing for each person and organization

Proposed: awaiting operator approval.

Overturns: 00016 D5, where a reload loses the chosen profile.

Overturns: 00017 D5, its rule that leaving the page loses what was not saved.

Overturns: 00023 D3 and D4, where a reload loses the ticks and each channel's own text and time.

Every change is written to the browser's local storage, under the person's id and the organization's id. That storage is the only copy. Every page and window reads it, and a change applies only while the writing it was made for is still there. Postwhere's server does not get it. Saving a draft stays a deliberate step, and is still the way to share writing or move it to another device.

- **What is kept.** The text, tags, channels, places published by hand and times, and which saved draft is open.
- **Who sees it.** Web reads only the signed-in person's. It is not encrypted, so someone who can inspect the browser's storage can read it. Signing out removes it from that browser, for every organization, after a warning. A session that merely expires leaves it for the same person's return.
- **Where it shows.** The side bar names it while the composer is closed. On a phone, the bar at the bottom does.
- **When it goes.** When API confirms it was sent, when the person clears it, or when they sign out. Saving it as a draft leaves that draft open.
- **When the browser refuses.** The composer says so at once, beside the text. The writing then lasts only as long as the page.
- **One at a time.** Opening a draft or an earlier text asks before it replaces unsent writing. Someone who wants several pieces saves drafts.

### D3 — One piece of writing has one `Idempotency-Key`

Proposed: awaiting operator approval.

Overturns: 00011 D1, where each submission makes its own key, and the key lives only in the page's memory.

The key is made when the writing starts, and is kept with it. Every window that holds the writing sends it with that key. API makes one post for a key at most, per [00002 D5](../00002-publication-contract/spec.md), so two windows cannot post it twice. This holds even when a window missed what the other did.

Changes reach the other windows as they happen. When one window sends or clears the writing, the others say so.

- **No answer.** The request is stored before it is sent. After a reload the composer still says that Postwhere did not answer, and "Send again" repeats the same request with the same key.
- **Refused.** API stores nothing for a refused request, so the writing keeps its key. A refusal of "Send again" still says nothing about the first request, as in 00011 D1.
- **A late answer.** It changes only the writing it was for, and shows only in a composer that shows that writing. By then the person may have started other writing, switched organization or signed out. What a refusal says about the writing is stored with it for the same reason.
- **A new key.** Only "Change it instead" and "Keep my text as new writing" give the same text another key. The first says that the text may already have been posted. The second follows a refusal, which posted nothing.

### D4 — What was sent opens beside the page, and follows itself

Proposed: awaiting operator approval.

After API creates the posts, the composer closes and the panel from [00028 D6](../00028-one-organization/spec.md) opens on the same page. It shows everything made from that writing, including channels with their own text or time. Each channel can be put right there, with the same actions as in Schedule.

The panel refreshes every 3 seconds while something in it is due within two minutes, or was due less than two minutes ago. Worker starts a post within 5 seconds of its time. Otherwise the page refreshes as [00028 D2](../00028-one-organization/spec.md) says.

Someone who closes the composer before the answer arrives is not interrupted by the panel. If no answer arrives, the side bar says that the writing is not confirmed.

### D5 — An earlier text starts new writing, and names where its post went

Proposed: awaiting operator approval.

"Use this text again" is in the panel, for every entry. It takes the text and the tags. It takes no channel and no time, and it ticks nothing even when only one channel can publish.

When the person ticks a channel, the composer says whether the earlier post went there, may have gone there, or is planned for there. They can still send it. A failed or cancelled publication gives no warning. Web asks API for everything made from that text, whatever its time, with the new `content_id` filter on `GET …/publications`. Sending waits for the answer, for five seconds at most. Without one, the composer says that it could not check, and the person can send. An answer that comes later replaces that message.

The warning knows only the post the text was taken from. It does not search for the same words elsewhere. Posts published by hand give no warning, because they name no channel.

Saving the text as a draft does not keep the warning once the draft is opened again, by the same person or another. It stays while the draft is open in the composer it was saved from. Keeping it would take a new column and a new field in API for each draft. Bring this back if a team repeats a post by mistake through a draft.

## Tolerated

- While a send waits for an answer, another window that shows the same writing says that Postwhere did not answer. So does the same window after switching organization and back. It corrects itself when the answer arrives. Sending again from there is safe.
- Two people who share one account in one browser share its unsent writing.
- A later version of Web that changes what is kept has to read the older form or drop it. The stored writing holds a version number for that.
