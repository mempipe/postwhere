# Spec 00030 — LinkedIn profiles and pages

LinkedIn's guides and terms were read on 2027-01-02. The operator has connected their own profile from a copy at `localhost`, and published one post to it. Pages have not run against LinkedIn, which has yet to approve the app for them.

## For the operator to decide

LinkedIn's [API Terms of Use](https://www.linkedin.com/legal/l/api-terms-of-use), section 3.1, item 26, forbid an app to "automate posting on the LinkedIn Services". The terms do not define it. No LinkedIn page that was read says whether a post that a person wrote and planned for a time counts.

- **Profiles** fall under these terms.
- **Pages** go through LinkedIn's review. There, the terms of that program come first where the two conflict. LinkedIn also holds an app to the use its application names, so the application has to say that Postwhere plans posts for a time.

The risk is that LinkedIn limits the operator's app or account. Every post is written, and sent or planned, by a person or approved by one. Postwhere does not hide how it posts. D8 records what is built meanwhile.

## Decisions

### D1 — A profile and a page are separate kinds of channel

Proposed: awaiting operator approval.

The providers are `linkedin_profile` and `linkedin_page`. Web names them "LinkedIn (profile)" and "LinkedIn (page)", so every place that names a channel says whether a post goes out as the person or as the company. Where a list shows only icons, LinkedIn's has its name beside it.

Both share one adapter. Only the author of the post differs: `urn:li:person:{id}` or `urn:li:organization:{id}`. The person's id is the `sub` that LinkedIn answers at sign-in. Its guides do not say that the two are equal, but it accepted the operator's post with it.

### D2 — Each kind has its own optional LinkedIn app

Proposed: awaiting operator approval.

LinkedIn gives page access only to an app that holds no other product, and only after a review. Profiles need other products and no review. So each has its own pair of settings, and profiles work while pages wait:

| Connects | Settings | Products in the LinkedIn app |
| --- | --- | --- |
| Profiles | `LINKEDIN_APP_ID`, `LINKEDIN_APP_SECRET` | Share on LinkedIn, and Sign In with LinkedIn using OpenID Connect |
| Pages | `LINKEDIN_PAGES_APP_ID`, `LINKEDIN_PAGES_APP_SECRET` | Community Management API |

Each pair is set together or not at all. Without one, its authorization answers 503 `linkedin_not_configured`, and Web offers a link to the setup steps instead of its button. Worker needs neither.

One app might serve both once LinkedIn approves it for pages, because that product also [lists the permission to post as a member](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access). It does not include the sign-in that Postwhere reads a person's id and name from, so this would need another way to read them. Revisit it if two apps prove a burden.

This answers the open question "Can a copy of Postwhere at `localhost` connect, or does it need an HTTPS address, as Threads does?"

Yes. LinkedIn's guide asks for HTTPS, but it accepted an `http://localhost` address, and the operator connected through it. Postwhere offers the connection at any address, and LinkedIn refuses one it does not accept.

### D3 — A person approves at LinkedIn, and then chooses pages

Proposed: awaiting operator approval.

Connecting follows [Threads delivery D3](../00008-threads-delivery/spec.md): API makes an authorization, the person approves at LinkedIn, and Web hands the code back. An authorization works once, within an hour, in the organization and for the kind that started it.

- **Profile.** `POST …/channels/linkedin-profile/authorizations`, then `POST …/channels/linkedin-profile`.
- **Page.** `POST …/channels/linkedin-page/authorizations`, then `POST …/channels/linkedin-page/pages`, which trades the code and answers the pages the person may post to. `POST …/channels/linkedin-page` connects the chosen ones.

Between the two page requests, the authorization's row holds the token, sealed under `CREDENTIALS_KEY`. Connecting deletes it. One that is abandoned goes when somebody next starts a LinkedIn connection after the hour. The last request asks LinkedIn for the pages again, so it cannot connect a page that the person may not post to.

Postwhere reads each page's name with a request of its own. A newly approved app is in LinkedIn's [Development tier](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access), which refuses a request for several at once. That tier also allows 100 requests a day for each person. Listing takes one request, and one more for every page the person may post to. Connecting takes one, and one more for every page they chose.

LinkedIn promises a page's name only to its administrators, and a content admin may post too. When LinkedIn does not tell the name, the page is called "Page" and its id, so that person can still connect it.

Pages that the organization already has start out chosen. The new access then covers them too, and they end together.

### D4 — Connecting again keeps the channel, and Postwhere keeps little else

Proposed: awaiting operator approval.

A channel is one author in one organization. Connecting that author again replaces the access and the name, and makes the channel active. Its id, history and planned posts stay.

This answers the open question "How long may Postwhere keep the name of a connected person, which it shows on their channel and posts?"

For as long as the channel exists. [LinkedIn's storage rules](https://learn.microsoft.com/en-us/linkedin/marketing/data-storage-requirements) set no limit on the id and basic profile of the person who connected. They do limit a page's name to eight weeks, which D9 covers.

Postwhere keeps the id, the name, the access and when it ends. It asks for nothing else.

One gap remains. LinkedIn requires an app to delete a person's data when they ask. Postwhere cannot delete a channel yet, of any kind, which is [#139](https://github.com/mempipe/postwhere/issues/139). Until it can, the operator deletes it in the database.

### D5 — The text is sent so that it reads as it was written

Proposed: awaiting operator approval.

This answers the open question "Can access given without a review use LinkedIn's current [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api), or only the older one it replaces?"

Yes. The Posts API lists `w_member_social`, the permission that Share on LinkedIn gives without a review, for posting as a member. The guide for Share on LinkedIn still shows the older API. No page states the two together, but the operator's post went out this way, through an app that had no review.

The Posts API reads its text as [LinkedIn's `little` format](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format), where characters such as `(`, `#` and `_` have a meaning. Postwhere puts a backslash before each, so they stand for themselves. A `#` that starts a word with a letter in it is sent as a hashtag. `@` is text, because mentions are out of scope.

A link stays in the text. LinkedIn does not build a preview for a link sent this way.

Every request names LinkedIn's monthly version, 202611, in one constant. LinkedIn supports a version for at least a year.

### D6 — What each answer means

Proposed: awaiting operator approval.

One request posts, so there is nothing to prepare. It is sent once, per [publication contract D4](../00002-publication-contract/spec.md).

| LinkedIn | Result |
| --- | --- |
| 2xx that names the post | Published, with a link to it |
| 2xx that does not, 5xx, or no answer in 30 seconds | Outcome unknown |
| Cannot be reached | Failed |
| 401 | Failed. The channel shows its access as revoked, unless it was connected again meanwhile |
| 403 for a page | Failed. The reason says to check the person's role on the page |
| 426 | Failed. The reason says to update Postwhere |
| Other 4xx | Failed, with LinkedIn's message |

Postwhere still sends to a profile when its own record says that access has ended. LinkedIn's answer decides, per [scheduling and recovery D4](../00003-scheduling-recovery/spec.md).

### D7 — People learn two weeks before access ends

Proposed: awaiting operator approval.

This answers the open question "How long before access ends should Postwhere tell people, and where?"

Fourteen days, which leaves time when the person who connected the account is away.

- **Today and Schedule** show a notice for each such channel, to everyone in the organization. For a profile it names whose LinkedIn account has to approve, because another person's approval connects their own profile.
- **Channels, in Settings,** always shows the day that access ends.
- **A post planned for after that day** says so in the composer, on the post, and in the forms that change its time or send it again. It warns and does not block, because the account is likely to be connected again first.

`Channel` in API has `access_expires_at`, so agents see it too. It is null for Mastodon, whose access does not end, and for Threads, which Worker renews.

LinkedIn gives some approved apps a token that renews access. Postwhere does not use it. Revisit it if LinkedIn gives one to the operator's page app.

### D8 — LinkedIn posts can be planned like any other

Proposed: awaiting operator approval.

The intent asks for planned posts, so they are built, and nothing in Web warns about LinkedIn's terms. The README states the term, so an operator can read it before connecting.

If the operator decides that planned posts are too great a risk, LinkedIn channels would accept only posts sent now. Planned ones would stay with the existing reminder to publish by hand.

### D9 — A page's access and its name end together, after eight weeks

[LinkedIn's storage rules](https://learn.microsoft.com/en-us/linkedin/marketing/data-storage-requirements) let an app keep a page's name for eight weeks after reading it. The page's id has no limit.

LinkedIn's access lasts 60 days. Postwhere treats a page's access as ending after eight weeks, so the warnings in D7 ask for a renewal in time. Connecting the page again renews the access and the name together.

If nobody does, Worker replaces the name with "Page" and the page's id, in the day before the access ends. The channel, its posts and its history stay, and the name returns when somebody connects the page again. Reasons stored with a failed or unknown post do not name the page, because they are kept for longer.

The name can outlast its limit only if Worker does not run, or cannot reach the database, for that whole day.

Rejected: reading the name again while access lasts. It needs more requests to LinkedIn, and the name would still have to go once access ends.

### D10 — Nothing is sent to a page after the date its access ends

Proposed: awaiting operator approval.

Overturns: 00003 D4, for LinkedIn pages only: its rule that only a channel's status, read at the claim, says that it cannot publish.

Overturns: 00004 D2, for LinkedIn pages only: its rule that whether a channel can publish is recorded only in its status.

LinkedIn would take a post for four days after D9 ends a page's access. A post that people were told would fail, and published by hand, could then go out twice. So a post due after the date fails without being sent, and its reason says to connect the page again.

The channel's status stays `active`, as it does for a profile until LinkedIn refuses it. Web and agents already read the date beside the status. A client that reads the status alone can plan a post that fails.

Rejected: a job that changes the status at the date. It would run late, so the date would still have to be checked, and the notice in D7 would disappear when access ends.
