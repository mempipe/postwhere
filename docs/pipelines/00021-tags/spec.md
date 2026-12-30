# Spec 00021 — Find related work with tags

The intent has no open questions.

## Decisions

### D1 — A tag is a name on the content

Proposed: awaiting operator approval.

A tag is a name written on a piece of content, in `content.tags`. Everything made from that content shows its tags: the draft, each channel's publication, the reminders and the records. None of them keeps a copy. One change therefore reaches every channel at once, and it writes no publication, so the copy, the time, the approval and the `revision` stay as they are.

- **No list to manage.** A tag exists while something that a list shows has it. Taking it off the last one removes it from the suggestions, so a misspelt tag goes away once nothing uses it. A cancelled reminder is in no list, so its tags do not count: nobody could take them off. Renaming a tag everywhere, colours and descriptions are left out until someone needs them.
- **Upper and lower case.** "onboarding" and "Onboarding" are one tag. Saving a tag gives it the spelling the organization already uses. Only API compares names without regard to case, and only when it saves them. Everything else matches the name exactly.
- **No commas.** API refuses a name with a comma, because people type one between two tags.
- **On a draft,** a tag is part of what the draft holds. Changing it changes the draft's `revision`, per [00017 D4](../00017-find-drafts/spec.md).
- **Not in the activity log.** [00010 D9](../00010-agent-access/spec.md) covers actions on a publication or a manual record. A tag is on neither, and changing one sends nothing.

Tolerated: two spellings of one tag can still be stored. It takes two people who first use it at the same moment, or a client that publishes again, by `content_id`, content that had left every list. Both are then listed, and each finds its own content. Taking one off and adding the other settles it.

### D2 — A recorded post has content behind it

Overturns: 00019 D1, its rule that a record is not content.

The operator chose this on 2026-12-30. The rest of [00019 D1](../00019-manual-records/spec.md) stands: a record is not a publication, and it keeps its own copy of the text.

That rule kept a record's text out of the drafts. It also left a recorded post with nothing to hold a tag. Now every record names its content:

- A record that finishes a reminder uses the reminder's content, so the Reddit post has the same tags as the Threads one.
- Any other record gets content of its own. Removing the record removes that content too, unless something else was made from it since.
- Content with a record is not a draft, just as content with a publication or a reminder is not. The text still never turns up among the drafts.

The migration gives existing records their content in the same way.

### D3 — One filter on each list, and one request that changes tags

Proposed: awaiting operator approval.

| Request | Effect |
| --- | --- |
| `GET …/tags` | The names in use in the organization, in alphabetical order. |
| `GET …/publications?tag=Onboarding` | Only the publications whose content has the tag. `drafts`, `reminders` and `manual-records` take `tag` too. |
| `PATCH …/contents/{content_id}/tags` | Adds the names in `add` and takes off those in `remove`. The others stay. |

The change names what to add and remove instead of the whole set, so two people who tag the same content at once both succeed.

`tags` can also be sent when content is made: with a publication, a batch, a draft or a record. A request that uses content that exists already, by `content_id` or `reminder_id`, is refused with 422 if it also has `tags`. Otherwise recording a post could change what other channels' posts are found under. Saving or publishing a draft may send them, because the composer holds the draft's tags. Left out, content that exists keeps the tags it has, so a client that knows nothing of tags cannot erase them.

There are no counts. No list needs them yet.

### D4 — An agent tags only what it submits

Proposed: awaiting operator approval.

`create_publication` takes `tags`, and a fifth MCP tool, `list_tags`, reads the names in use, so an agent can pick "Tutorial" instead of adding "Tutorials". This extends [00010 D6](../00010-agent-access/spec.md)'s four tools.

An API key gets 403 `forbidden` when it changes the tags of existing content. A member may already rely on them to find their work.

### D5 — Web tags in the composer and on each card, and filters the organization's page

Proposed: awaiting operator approval.

- **Composer.** "Tags" is below the text, with the organization's tags as suggestions. A tag typed but not added yet counts, so it is not lost. Drafts keep their tags.
- **Cards.** Each publication, reminder and record shows its tags, and "Change tags" edits them there in any state. Saving changes every card made from the same content, and the form says so.
- **Filter.** "Show only" sits between the composer and the lists. It narrows the drafts and the chronological list together. The notice about posts due by hand still counts all of them, because hiding due work could make someone miss it. Creating a post, recording one or saving a draft clears the filter if it would hide the result. It also clears when nothing has the chosen tag any more.
- **My view** shows tags and does not change or filter by them. It spans organizations, and a tag belongs to one.
