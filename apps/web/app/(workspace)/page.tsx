"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Desk } from "./my-view/desk";
import { useState, type FormEvent } from "react";

import { useAuth } from "./auth-client";
import { SignIn } from "./sign-in";
import {
  Dateline,
  Initials,
  Icon,
  Claims,
  ErrorText,
  Shell,
  useAction,
  useAnsweredSession,
} from "./ui";

export default function Home() {
  const settings = useSearchParams().has("settings");
  const { session, answered } = useAnsweredSession();
  if (!answered) {
    return (
      <Shell>
        <p className="muted">Loading…</p>
      </Shell>
    );
  }
  return (
    <Shell>
      {!session.data ? (
        <SignIn />
      ) : settings ? (
        <Dashboard />
      ) : (
        <Desk key={session.data.user.id} today />
      )}
    </Shell>
  );
}

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function Dashboard() {
  const { client } = useAuth();
  const organizations = client.useListOrganizations();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const { pending, error, run } = useAction();

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(async () => {
      const result = await client.organization.create({ name, slug });
      if (!result.error) {
        setName("");
        setSlug("");
        setSlugEdited(false);
      }
      return result;
    });
  }

  return (
    <>
      <header className="page-heading">
        <div>
          <Dateline />
          <h1>Settings</h1>
        </div>
        <a className="primary new-org" href="#new-organization">
          <Icon name="plus" />
          Create organization
        </a>
      </header>
      {organizations.isPending ? (
        <p className="muted">Loading…</p>
      ) : organizations.data?.length ? (
        <section>
          <h2>Organizations</h2>
          <ul className="list organizations">
            {organizations.data.map(({ id, name, slug }) => (
              <li key={id}>
                <Initials name={name} />
                <div className="grow">
                  <strong>{name}</strong>
                  <div className="muted">{slug}</div>
                </div>
                <Link href={`/orgs/${id}`}>Publications</Link>
                <Link href={`/orgs/${id}?settings`}>
                  Settings <Icon name="right" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p>You have no organizations yet.</p>
      )}
      <div className="heading">
        <h2>Manage access</h2>
        <Link href="/my-view">
          Schedule <Icon name="right" />
        </Link>
      </div>
      <div className="management">
        <section className="card">
          <h3>Create an organization</h3>
          <p className="muted">
            Each organization keeps its own records. Use one for yourself and another for a company.
          </p>
          <form onSubmit={create} className="row">
            <label className="grow">
              Name
              <input
                id="new-organization"
                value={name}
                required
                onChange={(event) => {
                  setName(event.target.value);
                  if (!slugEdited) setSlug(slugify(event.target.value));
                }}
              />
            </label>
            <label className="grow">
              Slug
              <input
                value={slug}
                required
                pattern="[a-z0-9-]+"
                onChange={(event) => {
                  setSlug(event.target.value);
                  setSlugEdited(true);
                }}
              />
            </label>
            <button type="submit" disabled={pending}>
              Create
            </button>
          </form>
          <ErrorText error={error} />
        </section>
        <SessionToken />
      </div>
    </>
  );
}

function SessionToken() {
  const { authUrl } = useAuth();
  const [token, setToken] = useState<string | null>(null);
  const { pending, error, run } = useAction();

  function fetchToken() {
    run(async () => {
      const response = await fetch(`${authUrl}/api/auth/token`, { credentials: "include" });
      if (!response.ok) throw new Error(`Auth answered ${response.status}.`);
      setToken(((await response.json()) as { token: string }).token);
    });
  }

  return (
    <section className="card">
      <h3>Access token</h3>
      <p className="muted">
        Every client calls the API with the same kind of token. Yours carries only your user id and
        expires within 15 minutes.
      </p>
      <button onClick={fetchToken} disabled={pending}>
        Get a token
      </button>
      <ErrorText error={error} />
      {token && <Claims token={token} />}
    </section>
  );
}
