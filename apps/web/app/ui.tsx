"use client";

import Link from "next/link";
import type { Art, Artwork } from "./artwork";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";

import { decodeClaims } from "./api";
import { useAuth } from "./auth-client";

const paths = {
  close: "M5 5l14 14 M19 5L5 19",
  settings:
    "M3 7h9 M18 7h3 M3 17h3 M12 17h9 M12 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M6 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  profiles:
    "M3 12a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0 M10 12a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  calendar: "M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4",
  plus: "M5 12h14 M12 5v14",
  right: "M4 12h16 M13 5l7 7-7 7",
  back: "M20 12H4 M11 5l-7 7 7 7",
  down: "M6 9l6 6 6-6",
  next: "M9 6l6 6-6 6",
  check: "M4 12l5 5L20 6",
  write: "M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4",
  history: "M3 4v6h6 M3 10a9 9 0 1 1 1 7 M12 7v5l3 2",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export const OrganizationArt = createContext<Artwork>({});

export function Initials({
  name,
  logo,
  profileId,
}: {
  name: string;
  logo?: Art;
  profileId?: string;
}) {
  const files = useContext(OrganizationArt);
  const file = (profileId ? files[profileId] : logo)?.file;
  const [failed, setFailed] = useState<string>();
  if (file && failed !== file) {
    return (
      <img
        alt=""
        className="initials"
        src={file.startsWith("data:image/jpeg;base64,") ? file : "/artwork/" + file}
        onError={() => setFailed(file)}
      />
    );
  }
  const words = name.trim().split(/\s+/);
  return (
    <span className="initials" aria-hidden="true">
      {words
        .slice(0, 2)
        .map((word) => Array.from(word)[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}

export function Dateline() {
  const now = new Date();
  const date = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const zone = new Intl.DateTimeFormat("en-GB", { timeZoneName: "shortOffset" })
    .formatToParts(now)
    .find((part) => part.type === "timeZoneName")?.value;
  return (
    <p className="eyebrow">
      {date.replace(" ", ", ")} · {zone?.replace("GMT", "UTC")}
    </p>
  );
}

export function Network({ name }: { name: string }) {
  const network = name.toLowerCase();
  return (
    <span aria-hidden="true" className="network" data-network={network}>
      {network === "mastodon" ? (
        "m"
      ) : network === "threads" ? (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="white"
          strokeWidth="2.1"
        >
          <path d="M20 8Q18 2 12 2Q3 2 3 12Q3 22 12 22C22 22 23 11 13 11C6 11 8 17 12 17C17 17 17 7 12 7Q9 7 8 9" />
        </svg>
      ) : network === "linkedin" ? (
        "in"
      ) : (
        Array.from(name)[0]?.toUpperCase()
      )}
    </span>
  );
}

export function Wordmark() {
  return (
    <picture className="wordmark">
      <source media="(prefers-color-scheme: dark)" srcSet="/brand/wordmark-dark.svg" />
      <img src="/brand/wordmark.svg" width={405} height={100} alt="" />
    </picture>
  );
}

/** Closes a popover once a link in it is followed, because the page stays mounted. */
export function closeOnLink(event: MouseEvent<HTMLElement>) {
  if ((event.target as Element).closest("a")) event.currentTarget.hidePopover();
}

/** The person's own menu, opened by any button that names it in `popoverTarget`. */
export function AccountMenu() {
  const { client } = useAuth();
  const user = client.useSession().data?.user;
  if (!user) return null;
  return (
    <div popover="auto" id="account-menu" className="card menu" onClick={closeOnLink}>
      <p>
        <strong>{user.name}</strong>
      </p>
      <p className="muted">{user.email}</p>
      <nav aria-label="Account">
        <Link href="/?settings">Your settings</Link>
      </nav>
      <button className="ghost" onClick={() => client.signOut()}>
        Sign out
      </button>
    </div>
  );
}

/** A page that belongs to no organization. */
export function Shell({ children }: { children: ReactNode }) {
  const { client } = useAuth();
  const user = client.useSession().data?.user;
  return (
    <div className="plain">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="plain-bar">
        <Link href="/" className="brand" aria-label="Postwhere home">
          <Wordmark />
        </Link>
        {user && (
          <button className="link account" popoverTarget="account-menu" aria-label="Your account">
            <Initials name={user.name || user.email} />
            <Icon name="down" />
          </button>
        )}
      </header>
      <AccountMenu />
      <main id="main-content" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

export function Claims({ token }: { token: string }) {
  const claims = decodeClaims(token);
  const expires =
    typeof claims.exp === "number" ? new Date(claims.exp * 1000).toLocaleTimeString() : null;
  return (
    <div className="claims">
      <pre>{JSON.stringify(claims, null, 2)}</pre>
      {expires && <p className="muted">Expires at {expires}.</p>}
    </div>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? <p className="error">{error}</p> : null;
}

export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<{ error?: { message?: string } | null } | void>) {
    setPending(true);
    setError(null);
    try {
      const result = await action();
      if (result && result.error) setError(result.error.message ?? "Something went wrong.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setPending(false);
    }
  }
  return { pending, error, run, clearError: () => setError(null) };
}

// While signed out, Better Auth marks every refetch as pending, such as the
// one on window focus. Waiting only for the first answer keeps a sign-in form
// mounted, with what the user typed.
export function useAnsweredSession() {
  const { client } = useAuth();
  const session = client.useSession();
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    if (!session.isPending) setAnswered(true);
  }, [session.isPending]);
  return { session, answered };
}
