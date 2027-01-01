"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { decodeClaims } from "./api";
import { useAuth } from "./auth-client";

export function Shell({ children }: { children: ReactNode }) {
  const { client } = useAuth();
  const session = client.useSession();
  const pathname = usePathname();
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand" aria-label="Postwhere home">
            <picture>
              <source srcSet="/brand/wordmark-dark.svg" media="(prefers-color-scheme: dark)" />
              <img src="/brand/wordmark.svg" width={405} height={100} alt="" />
            </picture>
          </Link>
          {session.data && (
            <>
              <nav className="main-nav" aria-label="Main navigation">
                <Link
                  href="/"
                  aria-current={
                    pathname === "/" || pathname.startsWith("/orgs/") ? "page" : undefined
                  }
                >
                  Organizations
                </Link>
                <Link href="/my-view" aria-current={pathname === "/my-view" ? "page" : undefined}>
                  My view
                </Link>
              </nav>
              <div className="account">
                <span className="account-avatar" aria-hidden="true">
                  {session.data.user.email.slice(0, 1).toUpperCase()}
                </span>
                <span className="account-email">{session.data.user.email}</span>
                <button className="ghost" onClick={() => client.signOut()}>
                  Sign out
                </button>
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
  return { pending, error, run };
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
