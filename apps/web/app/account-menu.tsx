import Link from "next/link";
import { useState } from "react";

import { useAuth } from "./auth-client";
import { closeOnLink, ErrorText, useAction } from "./ui";
import { unsentStore } from "./writing";

/** The person's own menu, opened by any button that names it in `popoverTarget`. */
export function AccountMenu() {
  const { client } = useAuth();
  const user = client.useSession().data?.user;
  const [losing, setLosing] = useState(0);
  const { pending, error, run } = useAction();
  if (!user) return null;

  function signOut() {
    run(async () => {
      const result = await client.signOut();
      // Whoever uses this browser next must not find it.
      if (!result.error) unsentStore.clear(user!.id);
      return result;
    });
  }

  function ask() {
    const unsaved = unsentStore.unsaved(user!.id).length;
    if (unsaved) setLosing(unsaved);
    else signOut();
  }

  return (
    <div
      popover="auto"
      id="account-menu"
      className="card menu"
      onClick={closeOnLink}
      onToggle={(event) => {
        if (event.newState === "closed") setLosing(0);
      }}
    >
      <p>
        <strong>{user.name}</strong>
      </p>
      <p className="muted">{user.email}</p>
      <nav aria-label="Account">
        <Link href="/?settings">Your settings</Link>
      </nav>
      {losing ? (
        <div className="stack tight" role="alert">
          <p>
            You have unsent writing in{" "}
            {losing === 1 ? "an organization" : `${losing} organizations`}. Signing out removes it
            from this browser.
          </p>
          <button onClick={signOut} disabled={pending}>
            Remove it and sign out
          </button>
          <button className="ghost" onClick={() => setLosing(0)} disabled={pending}>
            Stay signed in
          </button>
        </div>
      ) : (
        <button className="ghost" onClick={ask} disabled={pending}>
          Sign out
        </button>
      )}
      <ErrorText error={error} />
    </div>
  );
}
