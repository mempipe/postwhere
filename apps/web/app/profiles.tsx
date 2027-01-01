"use client";

import { useContext, useState, type FormEvent } from "react";

import { AvatarEditor } from "./avatar-editor";
import { useApi } from "./api-client";
import { accountOf, STATUS, type Channel, type ChannelList, type Profile } from "./channels";
import { channelsIn } from "./publishing";
import { displayProfiles } from "./artwork";
import { OrganizationArt, Initials, ErrorText, useAction } from "./ui";

export function Profiles({
  reloadOrganization,
  organizationId,
  canManage,
  list,
  onChanged,
}: {
  organizationId: string;
  canManage: boolean;
  list: ChannelList;
  reloadOrganization: () => Promise<void>;
  /** Takes a profile as API answered it, or only its id once it is deleted. */
  onChanged: (id: string, saved?: Profile) => void;
}) {
  // The profile being edited, or "new".
  const [editing, setEditing] = useState<string | null>(null);
  const { channels, profiles } = list;
  const files = useContext(OrganizationArt);
  if (!profiles.length && !(canManage && channels.length)) return null;
  // One form at a time, so finishing a save never closes another form.
  const canOpen =
    canManage && editing !== "new" && !profiles.some((profile) => profile.id === editing);

  const form = (profile?: Profile) => (
    <ProfileForm
      organizationId={organizationId}
      profile={profile}
      channels={channels}
      onClose={() => setEditing(null)}
      onChanged={onChanged}
    />
  );

  return (
    <section className="card">
      <h2>Profiles</h2>
      <p className="muted">
        A profile groups the channels one team publishes from. It is optional, and gives nobody more
        access.
      </p>
      {profiles.length > 0 && (
        <ul className="list">
          {displayProfiles(profiles, files).map((profile) => (
            <li key={profile.id}>
              {editing === profile.id ? (
                form(profile)
              ) : (
                <>
                  <Initials name={profile.name} profileId={profile.id} />
                  <div className="grow">
                    {profile.name}
                    <ProfileChannels channels={channelsIn(channels, profile)} />
                  </div>
                  {canOpen && (
                    <AvatarEditor
                      organizationId={organizationId}
                      profile={profile}
                      reload={reloadOrganization}
                    />
                  )}
                  {canOpen && (
                    <button className="ghost" onClick={() => setEditing(profile.id)}>
                      Edit
                    </button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing === "new" && form()}
      {canOpen && (
        <div className="row">
          <button onClick={() => setEditing("new")}>New profile</button>
        </div>
      )}
    </section>
  );
}

function ProfileChannels({ channels }: { channels: Channel[] }) {
  if (!channels.length) return <p className="channel muted">No channels yet.</p>;
  return channels.map((channel) => (
    <p key={channel.id} className="channel muted">
      {accountOf(channel)}
      {channel.status !== "active" && <span className="error"> {STATUS[channel.status]}</span>}
    </p>
  ));
}

function ProfileForm({
  organizationId,
  profile,
  channels,
  onClose,
  onChanged,
}: {
  organizationId: string;
  profile?: Profile;
  channels: Channel[];
  onClose: () => void;
  onChanged: (id: string, saved?: Profile) => void;
}) {
  const api = useApi();
  const [name, setName] = useState(profile?.name ?? "");
  const [chosen, setChosen] = useState(profile?.channel_ids ?? []);
  const { pending, error, run } = useAction();
  const path = `/v1/orgs/${organizationId}/profiles`;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(async () => {
      const saved = await api<Profile>(profile ? `${path}/${profile.id}` : path, {
        method: profile ? "PATCH" : "POST",
        body: { name, channel_ids: chosen },
      });
      onChanged(saved.id, saved);
      onClose();
    });
  }

  function remove(id: string) {
    run(async () => {
      await api(`${path}/${id}`, { method: "DELETE" });
      onChanged(id);
      onClose();
    });
  }

  return (
    <form onSubmit={save} className="stack grow">
      <label>
        Name
        <input
          value={name}
          required
          pattern=".*\S.*"
          title="Enter a name."
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <fieldset className="stack">
        <legend className="muted">Channels</legend>
        {channels.map((channel) => (
          <label key={channel.id} className="value">
            <input
              type="checkbox"
              checked={chosen.includes(channel.id)}
              onChange={(event) =>
                setChosen(
                  event.target.checked
                    ? [...chosen, channel.id]
                    : chosen.filter((id) => id !== channel.id),
                )
              }
            />
            {accountOf(channel)}
            {channel.status !== "active" && (
              <span className="error"> {STATUS[channel.status]}</span>
            )}
          </label>
        ))}
      </fieldset>
      <p className="muted">Changing a profile never moves a publication to another channel.</p>
      <div className="row tight">
        <button type="submit" disabled={pending}>
          {profile ? "Save" : "Create profile"}
        </button>
        <button type="button" className="ghost" onClick={onClose} disabled={pending}>
          Close
        </button>
        {profile && (
          <button
            type="button"
            className="ghost"
            onClick={() => remove(profile.id)}
            disabled={pending}
          >
            Delete profile
          </button>
        )}
      </div>
      <ErrorText error={error} />
    </form>
  );
}
