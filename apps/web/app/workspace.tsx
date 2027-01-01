"use client";

import { useParams } from "next/navigation";
import type { ReactNode } from "react";

import { Composer } from "./compose";
import { useHere } from "./here";
import { OrganizationsProvider, useOrganizations } from "./organizations";
import { Panel } from "./panel";
import { OrganizationsMenu, PhoneBottom, PhoneTop, SideBar } from "./side-bar";
import { SignIn } from "./sign-in";
import { AccountMenu } from "./account-menu";
import { Shell } from "./shell";
import { ErrorText, useAnsweredSession } from "./ui";
import { WorkProvider } from "./work";
import { WritingProvider } from "./writing";

export function Workspace({ children }: { children: ReactNode }) {
  const { session, answered } = useAnsweredSession();
  const user = session.data?.user;
  if (!user) {
    return <Shell>{answered ? <SignIn /> : <p className="muted">Loading…</p>}</Shell>;
  }
  return (
    <OrganizationsProvider key={user.id} userId={user.id}>
      <Organization>{children}</Organization>
    </OrganizationsProvider>
  );
}

function Organization({ children }: { children: ReactNode }) {
  const { parts, current, problem } = useOrganizations();
  const { organizationId } = useParams<{ organizationId?: string }>();
  if (current) {
    return (
      <WorkProvider key={current.organization.id} part={current}>
        <Frame>{children}</Frame>
      </WorkProvider>
    );
  }
  if (!parts) {
    return (
      <Shell>{problem ? <ErrorText error={problem} /> : <p className="muted">Loading…</p>}</Shell>
    );
  }
  return (
    <Shell>
      {organizationId ? (
        <p>
          This organization does not exist, or you are not a member.{" "}
          <a href="/">{parts.length ? "Open another organization" : "Create one"}</a>
        </p>
      ) : (
        children
      )}
    </Shell>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { search } = useHere();
  const opened = search.has("item") || search.has("sent");
  return (
    <WritingProvider>
      <div className={`app-shell${opened ? " with-panel" : ""}`}>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <PhoneTop />
        <SideBar />
        <main id="main-content" tabIndex={-1}>
          {children}
        </main>
        {opened && <Panel />}
        <PhoneBottom />
        <OrganizationsMenu />
        <AccountMenu />
        <Composer />
      </div>
    </WritingProvider>
  );
}
