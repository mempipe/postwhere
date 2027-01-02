"use client";

import { FinishConnection } from "../finish-connection";

const REFUSED: Record<string, string> = {
  authorization_not_found:
    "This connection was already finished, or it is over an hour old. Start again from Channels in organization settings.",
  authorization_refused:
    "The instance refused the approval. Start again from Channels in organization settings.",
  instance_unavailable:
    "The instance did not answer. Try again from Channels in organization settings.",
};

/** Where a Mastodon instance sends the browser after the operator approves Postwhere. */
export default function ConnectMastodon() {
  return <FinishConnection connection="mastodon" where="the instance" refused={REFUSED} />;
}
