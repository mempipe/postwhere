"use client";

import { FinishConnection } from "../finish-connection";

const REFUSED: Record<string, string> = {
  authorization_not_found:
    "This connection was already finished, or it is over an hour old. Start again from Channels in organization settings.",
  authorization_refused:
    "Threads refused the approval. Start again from Channels in organization settings.",
  instance_unavailable: "Threads did not answer. Try again from Channels in organization settings.",
  threads_not_configured:
    "This Postwhere has no Meta app, so it cannot connect an account this way. Paste a token under Channels in organization settings instead.",
};

/** Where Threads sends the browser after the operator approves Postwhere. */
export default function ConnectThreads() {
  return <FinishConnection connection="threads" where="Threads" refused={REFUSED} />;
}
