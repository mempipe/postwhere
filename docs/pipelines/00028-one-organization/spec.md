# Spec 00028 — Work in one organization at a time

## Decisions

### D1 — A side bar holds one organization, and the address names it

Proposed: awaiting operator approval.

Overturns: 00018 D2, its one page that combines the organizations.

Overturns: 00025 D3, its top bar, and its profile filters above each list.

The operator chose a side bar over a tidied top bar, and one organization at a time with a switcher.

- **Addresses.** Today is `/orgs/{id}`, and Schedule is `/orgs/{id}/schedule`. Settings and Activity keep the addresses they had. The query holds the profile, the tag, the part of Schedule and the open post, so a link leads to the same view.
- **Opening Postwhere.** `/` opens the organization used last. The browser remembers it for each person who signs in there. Without one, it opens the first organization.
- **An organization with nothing in it.** Today says what to do first: connect an account, or write a post once one is connected. A member who cannot connect accounts is told who can.
- **Older links.** `/my-view` opens the Schedule of the organization its query names, or else of the one that holds the post it names. Web asks API about a post too old for the loaded schedules. An invitation opens Today. A connected account returns to Channels, as [#117](https://github.com/mempipe/postwhere/issues/117) asked.
- **Your own settings.** They are at `/?settings`, as before, from the menu with your name. They are the one page that is not about an organization.
- **Phone.** Below 816 px the side bar becomes a bar above and a bar below. Activity and Settings move into the organization menu, because the bars have no room for them.

A profile chosen in the side bar stays while moving between the organization's pages, and is dropped on switching.

### D2 — The other organizations are read for what needs the person

Proposed: awaiting operator approval.

Each organization still loads with requests that name it alone, per [00002 D6](../00002-publication-contract/spec.md). Only the one shown is on the page. The others give the switcher a number. It says when one could not be checked, rather than showing nothing.

- The organization shown refreshes every 10 seconds while anything in it waits, as before.
- Everything else refreshes every minute, on return to the page and on request. Before this, every organization loaded every 10 seconds.
- When API refuses an organization, Web asks Auth for the list again at once. An organization that is no longer listed goes with its name, its work and its number.

### D3 — An entry is one text, for one time, from one piece of writing

Proposed: awaiting operator approval.

Overturns: 00025 D8, its rule that each channel's publication stays separate under Recently published.

Overturns: 00018 D1, only where it leaves out finished publications that belong beside unfinished ones.

Publications and reminders with the same content, text and planned time are one entry. Nothing new is stored. Changing one channel's text or time therefore gives it an entry of its own.

- **A post to publish by hand** is in the entry too, because it is the same writing for another place.
- **A recorded post** is an entry of its own. It holds the time the post went live, not a planned time.
- **Posts an agent sends one at a time for "now"** stay separate. API gives each its own time.
- **Profiles.** An entry shows under a profile when any of its channels is in it, with every channel's result. A reminder has no channel, so it shows under every profile, per [00020 D6](../00020-manual-reminders/spec.md).

An old entry can still wait on one channel after the others finished. API's `history_from` therefore also keeps finished publications with the same content and time as an unfinished one, or as a waiting reminder. Otherwise the entry would show one result and hide the rest.

### D4 — What needs a person, and when a failure stops asking

Proposed: awaiting operator approval.

The intent names what counts. One channel is enough to put its entry under "Needs you". The numbers in the side bar, in the switcher and on Today count entries, so they match the lists.

A failure counts from midnight a week ago, by its planned time. Today and Schedule already started their finished work there. Sending it again moves its time. API stores no time of failure on a publication, and the two differ by at most the allowed delay.

### D5 — Schedule is the organization's only list

Proposed: awaiting operator approval.

Overturns: 00011 D3, its list with the latest planned time first, and its "Show older".

Overturns: 00019 D3, its rule that the schedule leaves out recorded posts.

Overturns: 00020 D6, its second list on the organization's page.

Overturns: 00021 D5, where it filters only the organization's page.

Schedule has four parts: what needs you and what waits, both soonest first, then drafts, then what finished, latest first. A person can show one part alone. Finished work starts a week back, and "Show 30 days earlier" goes further.

Choosing a tag loads every post that has it, whatever its time. Finding related work is what a tag is for. The numbers in the side bar do not change with it.

### D6 — A post opens beside the list, and is put right there

Proposed: awaiting operator approval.

Overturns: 00018 D4, where a card opens in place in the list.

Overturns: 00025 D5, where Today opens an item on Schedule.

Overturns: 00025 D7, its separate layout for a published post.

The panel shows the text once, then each channel with its state, its reason and its own actions. The actions and their checks are the ones the cards had. Each still acts on one publication.

Changing a channel's time moves it to another entry. The panel follows it there. A refresh never closes the panel, because the panel finds its entry by the publication's id. On a phone it covers the page, and the keyboard cannot reach what is behind it. Escape closes it, except inside a form, where it would lose what was typed.

A link to a post from before the finished work shown loads Schedule back to that day, so the post has its other channels beside it.

### D7 — The organization's pages stay mounted together

Proposed: awaiting operator approval.

The side bar, the loaded work and the composer belong to a layout around every page of the organization. Moving between pages loads nothing twice and keeps an open composer. What the composer does is for [00029](../00029-write-and-follow/spec.md) to decide.

## Tolerated

- Settings needs the schedule's request to succeed before it shows channels, because they load together. A failure says so.
- A failure's reason is in the panel, not in the row.
