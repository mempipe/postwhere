"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { AccountMenu } from "./account-menu";
import { useAuth } from "./auth-client";
import { Icon, Initials, Wordmark } from "./ui";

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
