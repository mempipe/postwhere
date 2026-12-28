---
status: in-progress
---

# Intent 00018 — My view across organizations

## Problem

An operator who belongs to several organizations has to check each schedule separately. Moving all accounts into one organization would expose private work to other members.

## Proposed outcome

An operator can see scheduled publications from their organizations in time order in one view. Each entry identifies its organization, destination account, time and state. The operator can narrow the view to one organization and, where available, one [profile](../00016-publishing-profiles/intent.md).

A teammate who belongs to only one organization sees no entries, names or counts from the others. After the operator loses access to an organization, refreshing the view omits its work. If a schedule fails to load, the operator can tell that the view is incomplete.

## Affected users and systems

People who publish for several organizations, their teammates and the web schedule.

## Constraints

- Web combines separately authorized reads. Each request names one organization under [00002 D6](../00002-publication-contract/spec.md). Check current membership on each request under [00001 D2](../00001-infrastructure/spec.md).
- Combining schedules grants no access and moves no records. Opening a publication keeps it in its owning organization.
- A list ordered by time is enough to demonstrate the outcome. [Posting slots](../00007-posting-slots/intent.md) are separate.

## Open questions

None.
