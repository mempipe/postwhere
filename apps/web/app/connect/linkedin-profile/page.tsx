"use client";

import { FinishConnection } from "../finish-connection";

const REFUSED: Record<string, string> = {
  unauthorized_scope_error:
    "Your LinkedIn app may not post to profiles yet. Add the products “Share on LinkedIn” and “Sign In with LinkedIn using OpenID Connect” to it at LinkedIn, then start again.",
  authorization_not_found:
    "This connection was already finished, or it is over an hour old. Start again from Channels in organization settings.",
  authorization_refused:
    "LinkedIn refused the approval. Start again from Channels in organization settings.",
  instance_unavailable:
    "LinkedIn did not answer as expected. Try again later from Channels in organization settings.",
  linkedin_not_configured: "This Postwhere has no LinkedIn app for profiles.",
};

/** Where LinkedIn sends the browser after a person approves Postwhere for their profile. */
export default function ConnectLinkedInProfile() {
  return <FinishConnection connection="linkedin-profile" where="LinkedIn" refused={REFUSED} />;
}
