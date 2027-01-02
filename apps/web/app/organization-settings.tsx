import { useCallback, useEffect, useState, type FormEvent } from "react";

import { useAuth } from "./auth-client";
import { Channels } from "./channels";
import { OrganizationCard } from "./members";
import { useOrganizations } from "./organizations";
import { Profiles } from "./profiles";
import { isOwner, manages } from "./roles";
import { Claims, ErrorText, useAction } from "./ui";
import { useWork } from "./work";

export function OrganizationSettings() {
  const { organization, details, reloadDetails, schedule, failed } = useWork();
  const { userId, reload, refresh, showProfile } = useOrganizations();
  const me = details?.members.find((member) => member.userId === userId);
  const list = schedule?.list ?? null;
  // A new name or photo shows in the side bar too.
  const reloadOrganization = async () => {
    await Promise.all([reloadDetails(), reload()]);
  };
  // The address can name a section, which is on the page only once all this loads.
  const ready = !!me && !!list;
  useEffect(() => {
    if (ready) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [ready]);
  return (
    <section className="page">
      <header className="page-heading">
        <h1>{organization.name} settings</h1>
      </header>
      <nav className="tabs" aria-label="Parts of Settings">
        <a href="#channels">Channels</a>
        <a href="#members">Members</a>
        {me && isOwner(me.role) && <a href="#api-keys">API keys</a>}
      </nav>
      {failed && !list && <ErrorText error="Channels could not be loaded. Reload the page." />}
      {!me ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <Channels
            organizationId={organization.id}
            canConnect={manages(me.role)}
            list={list}
            reload={refresh}
          />
          {list && (
            <Profiles
              organizationId={organization.id}
              canManage={manages(me.role)}
              list={list}
              reloadOrganization={reloadOrganization}
              onChanged={showProfile}
            />
          )}
          <OrganizationCard organization={details!} me={me} reload={reloadOrganization} />
          {isOwner(me.role) && <ApiKeys organizationId={organization.id} />}
        </>
      )}
    </section>
  );
}

interface ApiKey {
  id: string;
  name: string | null;
  start: string | null;
  /** False once revoked, per 00010 D12. */
  enabled: boolean;
  createdAt: string | Date;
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
