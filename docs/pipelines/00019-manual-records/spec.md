# Spec 00019 — Record a post published by hand

## Decisions

### D1 — A manual record is its own row, not a publication

Proposed: awaiting operator approval.

A **manual record** is a member's report of a post made outside Postwhere. It holds the network, the account, what was published, when, the post's link, and who reported it. It lives in its own table and has its own endpoints. The publication contract stays as it is: [00002 D1, D3, D4 and D8](../00002-publication-contract/spec.md) are neither changed nor overturned.

- **Not a publication.** A publication needs a channel from the fixed provider list, a planned time and a state. `published` means that a remote post is confirmed. Storing a report there would need channels Postwhere cannot connect to, and would make a report look like a delivery. Every reader of publications, Worker and agents included, would then have to tell the two apart. A record has no state, so nothing can send it, retry it or settle it. An unknown outcome is still settled on its own publication.
- **Not content.** Content without a publication is a draft ([00017 D1](../00017-find-drafts/spec.md)), so a record's text would turn up among the drafts, ready to publish. The record keeps its own copy.

The network and the account are free text. A fixed list of networks would need a migration and an API change for every new place a person posts, and nothing in Postwhere acts on the name. Web suggests the platforms in the [product direction](../../product.md).

API refuses a record without all of its fields, a link that is not http or https, and a time that has not come yet. Planning a post belongs to [00020](../00020-manual-reminders/intent.md). API does not check that the link leads to the post.

Tolerated:

- Two members can spell one network differently.
- Recording a post that was written as a draft leaves the draft in the list. Drafts cannot be deleted yet.

### D2 — Members record, read and remove; a record is not edited

Proposed: awaiting operator approval.

Any member may record a post, list the records and remove one, whatever their role, as with all publication work ([00012 D2](../00012-team-members/spec.md)). An API key gets 403 `forbidden` for each, because [00010 D4](../00010-agent-access/spec.md) gives an agent nothing beyond publications.

A mistyped link or a post that was never made would mislead the team for good, so a record can be removed. To correct one, remove it and record the post again. An edit would need a rule for whose report it then is. Removing leaves no trace until the [activity log](../00010-agent-access/spec.md) exists.

Creating takes no `Idempotency-Key`. When the answer is lost, Web says to look in the list first. A record made twice sends nothing, and one of them can be removed.

### D3 — Web shows records in the organization's list, marked as reported

Proposed: awaiting operator approval.

"Record a post" is above the organization's chronological list. A record appears in that list by the time the post went live, among the publications. It is labelled "Reported by hand", never "Published". It names who reported it, and says that Postwhere did not publish the post and has not checked it.

- **Who reported it.** API stores the member's user id and answers with it. Web finds the name in the organization's members, which the page already has from Auth. API cannot read names, because Auth grants it only membership ([00001 D2](../00001-infrastructure/spec.md)). A record of someone who has left stays, and says that the reporter is not listed under Members, without the name.
- **Loading.** Records load whole, whenever the publications do, the 10-second refresh included. That refresh runs only while a publication can still go out, per [00011 D4](../00011-web-publishing-one-account/spec.md). Meanwhile, a teammate who has the page open sees a new record without doing anything. At other times they see it on return to the page, or after Refresh. The two load apart, so neither hides the other when it fails. The page says when the list is not complete, because something is still loading or could not be loaded. A record that API saved or removed shows as such at once.
- **My view.** It stays a schedule of what Postwhere publishes, and says where records are. The [reminders of 00020](../00020-manual-reminders/intent.md) belong in a schedule, so that pipeline decides how manual work appears there.

Tolerated:

- Publications load 100 at a time, and records load whole. An old record can therefore stand below a gap until "Show older" fills it. Hiding the record until then would hide what the member came to find.
- A member who joined after the page loaded its member list is not named yet. The name appears when the page loads that list again, on return to it.
