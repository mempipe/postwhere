---
status: in-progress
---

# Intent 00028 — Work in one organization at a time

## Problem

Today and Schedule mix the work of every organization a person belongs to. Each organization also has a page with a second schedule, and the two differ. Schedule has no tag filter and leaves out posts recorded by hand. The organization's page has both, but it cannot be narrowed to a profile and does not put what needs the person first.

Today and Schedule have no direct link to the organization's whole Activity log. The person has to go through the organization's page or one post's history.

A profile chosen on Today is forgotten when the person opens Schedule from the top of the page.

Writing sent to several channels appears as a separate entry for each. One post looks like several, and a failure on one channel sits apart from the success on another.

## Proposed outcome

A person works in one organization at a time:

- A side bar holds the organization, Post here, Today, Schedule, the profiles, Activity and Settings. Everything on the page belongs to that organization.
- They can switch organization from any page. Without switching, they can tell when another of their organizations needs them, or that it could not be checked.
- An organization needs them when it has a request to approve, including one that expired, a reminder that is due, an unknown outcome, or a failure from the past week.
- Postwhere opens the organization they last used. Creating an organization, their own settings and signing out are always within reach, even before they have an organization.
- There is one Schedule for each organization. It includes reminders, drafts and posts recorded by hand, and can be narrowed by profile or tag. The chosen profile stays when moving between Today and Schedule.
- Channels that got the same text, for the same time, from one piece of writing are one entry, with the result for each. A channel with its own text or time has its own entry, and separate pieces of writing stay separate. Today and the counts follow the same rule.
- Entries are grouped by day and show what was written. Whatever needs the person comes first. It stays there until someone settles it. A failure nobody sends again stops asking after a week and can still be found in Schedule.
- Opening an entry shows every channel's result and the actions available, without losing the place in the list.

This is true when a member of two organizations can find and settle work in each, on desktop and phone, and never sees one organization's work on the other's pages.

## Affected users and systems

Everyone who uses Web, above all people in several organizations.

## Constraints

- Each request still names one organization, and API checks membership. A teammate in only one organization sees no names, work or counts from the others. When someone loses access to an organization, its name, work and count go too.
- Each channel keeps its own publication, state and history. Showing them as one entry never approves, sends again or cancels more than the channel the person chose.
- Existing links, invitations and account connections still lead to the right place.
- Keep the Airletter identity in DESIGN.md.
- A week view and changes to the composer are out of scope.

## Open questions

None.
