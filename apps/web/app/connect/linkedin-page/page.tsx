"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { ApiError } from "../../api";
import { useApi } from "../../api-client";
import { ErrorText, useAction } from "../../ui";
import { FinishConnection, type Approved } from "../finish-connection";

const REFUSED: Record<string, string> = {
  unauthorized_scope_error:
    "Your LinkedIn app may not post to pages. LinkedIn has to approve it for the Community Management API first.",
  authorization_not_found:
    "This connection was already finished, or it is over an hour old. Start again from Channels in organization settings.",
  authorization_refused:
    "LinkedIn refused the approval. Start again from Channels in organization settings.",
  instance_unavailable:
    "LinkedIn did not answer as expected. Try again later from Channels in organization settings.",
  linkedin_not_configured: "This Postwhere has no LinkedIn app for pages.",
};

const NOT_CONNECTED: Record<string, string> = {
  ...REFUSED,
  invalid_body:
    "You may no longer post to one of these pages. Choose only those you still manage, and connect again.",
  instance_unavailable: "LinkedIn did not answer as expected. Try again later.",
};

interface Page {
  id: string;
  name: string;
  /** The organization's channel for it, if it has one. */
  channel_id: string | null;
}

/** Where LinkedIn sends the browser after a person approves Postwhere for their pages. */
export default function ConnectLinkedInPage() {
  return (
    <FinishConnection
      connection="linkedin-page"
      path="linkedin-page/pages"
      where="LinkedIn"
      refused={REFUSED}
      next={choosePages}
    />
  );
}

function choosePages({ pages }: { pages: Page[] }, approved: Approved) {
  return pages.length ? (
    <ChoosePages pages={pages} {...approved} />
  ) : (
    <>
      <p className="error">
        LinkedIn lists no page that you may post to. You need to be a super admin or content admin
        of the page.
      </p>
      <Link replace href={approved.channels}>
        Back to Channels
      </Link>
    </>
  );
}

function ChoosePages({
  pages,
  organizationId,
  authorizationId,
  channels,
}: { pages: Page[] } & Approved) {
  const api = useApi();
  const router = useRouter();
  const { pending, error, run } = useAction();
  // Connecting a page again renews its access, so those already linked start chosen.
  const [chosen, setChosen] = useState(
    pages.filter(({ channel_id }) => channel_id || pages.length === 1).map(({ id }) => id),
  );

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(async () => {
      try {
        await api(`/v1/orgs/${organizationId}/channels/linkedin-page`, {
          method: "POST",
          body: { authorization_id: authorizationId, page_ids: chosen },
        });
      } catch (caught) {
        const known = caught instanceof ApiError ? NOT_CONNECTED[caught.code] : undefined;
        throw known ? new Error(known) : caught;
      }
      router.replace(channels);
    });
  }

  return (
    <form className="card stack" onSubmit={connect}>
      <h1>Which pages should Postwhere post to?</h1>
      <p className="muted">Posts go out as the company, not as you.</p>
      <fieldset className="stack" disabled={pending} aria-label="Pages">
        {pages.map(({ id, name, channel_id }) => (
          <label key={id} className="value">
            <input
              type="checkbox"
              checked={chosen.includes(id)}
              onChange={(event) =>
                setChosen(
                  event.target.checked ? [...chosen, id] : chosen.filter((other) => other !== id),
                )
              }
            />
            <span>
              {name}
              {channel_id && (
                <span className="muted"> Already connected. This renews its access.</span>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      <ErrorText error={error} />
      <div className="row tight">
        <button type="submit" disabled={pending || !chosen.length}>
          Connect
        </button>
        <Link replace href={channels}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
