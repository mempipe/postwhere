"use client";

import { SignIn } from "../sign-in";
import { Shell, useAnsweredSession } from "../ui";
import { Desk } from "./desk";

export default function MyViewPage() {
  const { session, answered } = useAnsweredSession();
  if (!answered) {
    return (
      <Shell>
        <p className="muted">Loading…</p>
      </Shell>
    );
  }
  return <Shell>{session.data ? <Desk key={session.data.user.id} /> : <SignIn />}</Shell>;
}
