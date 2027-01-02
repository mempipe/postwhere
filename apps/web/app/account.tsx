import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { useAuth } from "./auth-client";
import { useOrganizations } from "./organizations";
import { Claims, ErrorText, Icon, Initials, useAction } from "./ui";

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The person's own settings, which no organization holds. */
export function Account() {
  const { client } = useAuth();
  const { parts, problem, reload } = useOrganizations();
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const { pending, error, run } = useAction();

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(async () => {
      const result = await client.organization.create({ name, slug });
      if (result.error) return result;
      await reload();
      router.push(`/orgs/${result.data.id}`);
    });
  }

  return (
    <>
      <header className="page-heading">
        <h1>{parts && !parts.length ? "Create your first organization" : "Your settings"}</h1>
      </header>
      <ErrorText error={problem} />
      {!!parts?.length && (
        <section>
          <h2>Your organizations</h2>
          <ul className="list organizations">
            {parts.map(({ organization: { id, name } }) => (
              <li key={id}>
                <Initials name={name} />
                <strong className="grow">{name}</strong>
                <Link href={`/orgs/${id}`}>Open</Link>
                <Link href={`/orgs/${id}?settings`}>
                  Settings <Icon name="right" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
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
