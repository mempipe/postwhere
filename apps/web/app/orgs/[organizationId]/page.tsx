"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Activity, useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { useAuth } from "../../auth-client";
import { useApi } from "../../api-client";
import { Channels, type ChannelList, type Profile } from "../../channels";
import { OrganizationCard, type Member, type Organization } from "../../members";
import { Profiles } from "../../profiles";
import { Publications } from "../../publications";
import { withProfile } from "../../publishing";
import { isOwner, manages } from "../../roles";
import { artwork } from "../../artwork";
import { OrganizationArt, Claims, ErrorText, Shell, useAction } from "../../ui";

interface ApiKey {
  id: string;
  name: string | null;
  start: string | null;
  /** False once revoked, per 00010 D12. */
  enabled: boolean;
  createdAt: string | Date;
}

export default function OrganizationPage() {
  const settings = useSearchParams().has("settings");
  const { organizationId } = useParams<{ organizationId: string }>();
  const { client } = useAuth();
  const session = client.useSession();
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const shown = useRef(organizationId);
  useEffect(() => {
    shown.current = organizationId;
  }, [organizationId]);

  // An answer for an organization the page has moved on from is dropped, and
  // the page shows only the organization its address names.
  // Better Auth refuses with 400 or 403 when the organization does not exist
  // or the user is not a member. Any other failure keeps what the page shows.
  const load = useCallback(async () => {
    const { data, error } = await client.organization
      .getFullOrganization({ query: { organizationId } })
      .catch(() => ({ data: null, error: null }));
    if (shown.current !== organizationId) return;
    if (data) {
      setOrganization(data as unknown as Organization);
      setMissing(null);
      setFailed(null);
    } else if (error?.status === 400 || error?.status === 403) setMissing(organizationId);
    else setFailed(organizationId);
  }, [client, organizationId]);

  // Better Auth refetches the session when the window regains focus, so a role
  // changed elsewhere shows on return.
  useEffect(() => {
    if (session.data) load();
  }, [load, session.data]);

  if (session.isPending) {
    return (
      <Shell>
        <p className="muted">Loading…</p>
      </Shell>
    );
  }
  if (!session.data) {
    return (
      <Shell>
        <p>
          <a href="/">Sign in</a> to see this organization.
        </p>
      </Shell>
    );
  }
  if (missing === organizationId) {
    return (
      <Shell>
        <p>This organization does not exist, or you are not a member.</p>
      </Shell>
    );
  }
  if (failed === organizationId && organization?.id !== organizationId) {
    return (
      <Shell>
        <p>Postwhere could not load this organization. Reload the page.</p>
      </Shell>
    );
  }
  const userId = session.data.user.id;
  const me = organization?.members.find((member) => member.userId === userId);
  if (organization?.id !== organizationId || !me) {
    return (
      <Shell>
        <p className="muted">Loading…</p>
      </Shell>
    );
  }

  return (
    <Shell>
      {settings && (
        <header>
          <h1>{organization.name} settings</h1>
          <nav className="filters" aria-label="Organization sections">
            <a href="#channels">Channels</a>
            <a href="#members">Members</a>
            {isOwner(me.role) && <a href="#api-keys">API keys</a>}
          </nav>
          <Link href={"/orgs/" + organizationId}>View publications</Link>
        </header>
      )}
      <OrganizationArt value={artwork(organization.metadata)}>
        <Publishing
          key={`${organization.id} ${userId}`}
          organizationId={organization.id}
          name={organization.name}
          reloadOrganization={load}
          settings={settings}
          members={organization.members}
          canManage={manages(me.role)}
        />
      </OrganizationArt>
      {settings && <OrganizationCard organization={organization} me={me} reload={load} />}
      {settings && isOwner(me.role) && <ApiKeys organizationId={organization.id} />}
    </Shell>
  );
}

// Settings and publishing use the same channel list. Publications refreshes it with the schedule.
function Publishing({
  reloadOrganization,
  name,
  settings,
  organizationId,
  members,
  canManage,
}: {
  organizationId: string;
  name: string;
  settings: boolean;
  reloadOrganization: () => Promise<void>;
  members: Member[];
  canManage: boolean;
}) {
  const api = useApi();
  const [list, setList] = useState<ChannelList | null>(null);
  // Counts the requests and changes, so an answer that a later one has overtaken
  // is not shown. It could offer a channel just taken out of a profile.
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current;
    const loaded = await api<ChannelList>(`/v1/orgs/${organizationId}/channels`);
    if (request === latest.current) setList(loaded);
  }, [api, organizationId]);

  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (settings)
      reload()
        .then(() => setProblem(null))
        .catch(() => setProblem("Channels could not be loaded. Reload the page."));
  }, [settings, reload]);

  function showProfile(id: string, saved?: Profile) {
    latest.current++;
    setList((list) => list && { ...list, profiles: withProfile(list.profiles, id, saved) });
  }

  return (
    <>
      <Activity mode={settings ? "hidden" : "visible"}>
        <Publications
          name={name}
          organizationId={organizationId}
          members={members}
          list={list}
          reloadChannels={reload}
        />
      </Activity>
      {settings && (
        <>
          <ErrorText error={problem} />
          <Channels
            organizationId={organizationId}
            canConnect={canManage}
            list={list}
            reload={reload}
          />
          {list && (
            <Profiles
              organizationId={organizationId}
              canManage={canManage}
              list={list}
              reloadOrganization={reloadOrganization}
              onChanged={showProfile}
            />
          )}
        </>
      )}
    </>
  );
}

function ApiKeys({ organizationId }: { organizationId: string }) {
  const { client, authUrl } = useAuth();
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [created, setCreated] = useState<{ id: string; key: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [name, setName] = useState("");
  const { pending, error, run } = useAction();

  const load = useCallback(async () => {
    // Auth returns at most 100 keys. A working one must be listed to be revoked.
    const result = await client.apiKey.list({
      query: { organizationId, sortBy: "enabled", sortDirection: "desc" },
    });
    if (result.data) setKeys(result.data.apiKeys as ApiKey[]);
    return result;
  }, [client, organizationId]);

  useEffect(() => {
    run(load);
  }, [load]);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(async () => {
      const result = await client.apiKey.create({ organizationId, name });
      if (result.error) return result;
      setCreated({ id: result.data.id, key: result.data.key });
      setToken(null);
      setName("");
      return load();
    });
  }

  function revoke(keyId: string) {
    run(async () => {
      const result = await client.apiKey.update({ keyId, enabled: false });
      if (result.error) return result;
      if (created?.id === keyId) setCreated(null);
      return load();
    });
  }

  function exchange(key: string) {
    run(async () => {
      const response = await fetch(`${authUrl}/api-key/token`, {
        method: "POST",
        headers: { "x-api-key": key },
      });
      if (!response.ok) throw new Error(`Auth refused the key (${response.status}).`);
      setToken(((await response.json()) as { token: string }).token);
    });
  }

  return (
    <section className="card" id="api-keys" tabIndex={-1}>
      <h2>API keys</h2>
      <p className="muted">
        A key belongs to the organization, not to whoever created it. It keeps working after its
        creator leaves. Revoked keys stay listed, so the activity log can name them.
      </p>
      {keys?.length ? (
        <ul className="list">
          {keys.map((key) => (
            <li key={key.id}>
              <span>
                {key.name ?? "Unnamed"} <span className="muted">{key.start}…</span>
              </span>
              <code>{key.id}</code>
              {key.enabled ? (
                <button className="ghost" onClick={() => revoke(key.id)} disabled={pending}>
                  Revoke
                </button>
              ) : (
                <span className="muted">Revoked</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        keys && <p>No keys yet.</p>
      )}
      <form onSubmit={create} className="row">
        <label className="grow">
          Key name
          <input value={name} required onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="submit" disabled={pending}>
          Create key
        </button>
      </form>
      <ErrorText error={error} />
      {created && (
        <div className="notice">
          <p>Copy this key now. It is not shown again.</p>
          <code className="secret">{created.key}</code>
          <button onClick={() => exchange(created.key)} disabled={pending}>
            Exchange for an access token
          </button>
        </div>
      )}
      {token && <Claims token={token} />}
    </section>
  );
}
