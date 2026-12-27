"use client";

import { FinishConnection } from "../finish-connection";

const REFUSED: Record<string, string> = {
  authorization_not_found:
    "This connection was already finished, or it is over an hour old. Start again from your organization's page.",
  authorization_refused: "Threads refused the approval. Start again from your organization's page.",
  instance_unavailable: "Threads did not answer. Try again from your organization's page.",
  threads_not_configured:
    "This Postwhere has no Meta app, so it cannot connect an account this way. Paste a token on your organization's page instead.",
};

/** Where Threads sends the browser after the operator approves Postwhere. */
export default function ConnectThreads() {
  return <FinishConnection provider="threads" where="Threads" refused={REFUSED} />;
}
