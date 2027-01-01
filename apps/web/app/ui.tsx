"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { Art, Artwork } from "./artwork";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { decodeClaims } from "./api";
import { useAuth } from "./auth-client";

const paths = {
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

export function Shell({ children }: { children: ReactNode }) {
  const { client } = useAuth();
  const session = client.useSession();
  const user = session.data?.user;
  const pathname = usePathname();
  const settings = useSearchParams().has("settings");
  const orgPage = pathname.startsWith("/orgs/") && !pathname.endsWith("/activity");
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand" aria-label="Postwhere home">
            <img src="/brand/wordmark-dark.svg" width={405} height={100} alt="" />
          </Link>
          {user && (
            <>
              <nav className="main-nav" aria-label="Main navigation">
                <Link href="/" aria-current={!settings && pathname === "/" ? "page" : undefined}>
                  <Icon name="grid" />
                  Today
                </Link>
                <Link href="/my-view" aria-current={pathname === "/my-view" ? "page" : undefined}>
                  <Icon name="calendar" />
                  Schedule
                </Link>
              </nav>
              <div className="account">
                <button popoverTarget="account-menu" aria-label="My view, Account">
                  <Initials name={user.name || user.email} />
                  <span>My view</span>
                  <Icon name="down" />
                </button>
                <div popover="auto" id="account-menu" className="card">
                  <p>
                    <strong>{user.name}</strong>
                  </p>
                  <p className="muted">{user.email}</p>
                  <nav
                    aria-label="Account links"
                    onClick={(event) =>
                      event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover()
                    }
                  >
                    {orgPage && <Link href={pathname}>Publications</Link>}
                    {orgPage && <Link href={pathname + "?settings"}>Organization settings</Link>}
                    <Link href="/?settings">Settings</Link>
                  </nav>
                  <button className="ghost" onClick={() => client.signOut()}>
                    Sign out
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </header>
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
