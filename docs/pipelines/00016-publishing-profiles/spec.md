# Spec 00016 — Publishing profiles

The intent has no open questions.

## Decisions

### D1 — A channel can belong to several profiles

The operator chose this on 2026-12-28. A channel that support and marketing both use appears under both.

Other products were checked that day. They split by what their group is for:

- Postiz's customers and Zernio's profiles allow one group for each account. Later's social sets appear to as well, from a search excerpt.
- Buffer's channel groups allow several. They are private shortcuts for one person. Sprout Social's groups appear to allow several too, from a search excerpt. They also control access.

The cost is that a publication's channel does not always name one profile. A later view that filters by profile, such as [My view](../00018-combined-schedule/intent.md), shows a shared channel's publications under each profile that holds it.

### D2 — A profile is a name and a set of channels

Proposed: awaiting operator approval.

Two tables hold it:

- `pipewhere.profile` holds the id, with the prefix `prof`, the organization and the name.
- `pipewhere.profile_channel` pairs a profile with a channel.

A publication stores its own `channel_id` and never names a profile. Changing or deleting a profile therefore cannot move a publication to another channel.

What a profile allows:

- **Channels outside any profile.** They work as before.
- **No channels.** A team can be named before its own channels are connected. Web offers profiles once the organization has any channel, so a new organization is not shown a card it cannot use yet.
- **Several channels at one provider.** Later and Metricool allow one for each platform. A team here may run two Mastodon accounts.
- **Two profiles with one name.** Tolerated. The Profiles card shows each one's channels, and an owner or admin can rename either.

### D3 — `GET …/channels` lists the profiles beside the channels

Proposed: awaiting operator approval.

The answer gains `profiles`, ordered by name. Each has its `id`, `organization_id`, `name` and `channel_ids`. The handle and status stay on the channel, per [00004 D2](../00004-provider-delivery/spec.md).

A client that picks a channel needs both, so one request gives both. Web already loads this list with every refresh, and MCP's `list_channels` passes it to an agent. A separate list endpoint would add a request to each of those refreshes.

The changes have their own endpoints:

| Request                          | Effect                                                   |
| -------------------------------- | -------------------------------------------------------- |
| `POST …/profiles`                | Creates a profile from `name` and `channel_ids`.         |
| `PATCH …/profiles/{profile_id}`  | Replaces the name and the whole set of channels.         |
| `DELETE …/profiles/{profile_id}` | Deletes the profile. Its channels and publications stay. |

Each answers with the profile. A channel that is not in the organization is refused with 422 `channel_not_found`, and nothing is saved.

When two people save one profile at the same time, the last save wins. Tolerated: the card shows the result, and either can save again.

### D4 — Owners and admins manage profiles, and every member uses them

Proposed: awaiting operator approval.

This follows [00012 D2](../00012-team-members/spec.md): owners and admins manage the organization, and members publish. A member or an API key gets 403 `forbidden` when creating, changing or deleting a profile. Both can read profiles, as they can read channels.

A profile grants and removes no access. Every member can still publish to every channel.

### D5 — The composer narrows to one profile, and keeps text on its channel

Proposed: awaiting operator approval.

The composer shows a Profile choice once the organization has a profile. It starts at "All channels". An organization with no profile sees the composer it had before.

With a profile chosen:

- The Channel choice holds only that profile's channels that can publish.
- Channels in the profile that cannot publish are named below it, each with its status. Without a profile they stay in the Channels card only, as before.
- Written text stays with the channel it was written for, per the rule 00011 set. When the chosen profile does not hold that channel, the operator chooses the channel again. The same happens when someone regroups the channels while the text is being written.

Someone may delete the profile while another person has it chosen. The composer then returns to "All channels". A channel the operator picked, or wrote text for, while that profile was chosen stays. Otherwise the composer asks for the channel again, because the first channel of the organization may be another team's.

The choice lives in the page's memory. Reloading the page returns to "All channels".
