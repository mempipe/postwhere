import type { ReactNode } from "react";

import { Network } from "./ui";

/** One place an entry went to, and how it stands there. */
export function Leg({
  network,
  account,
  status,
  tone,
  children,
}: {
  network?: string;
  account: string;
  status: string;
  tone: string;
  children: ReactNode;
}) {
  return (
    <li className="leg">
      {network && <Network name={network} />}
      <div className="leg-head">
        <span>
          <strong>{network ?? "Post"}</strong> <span className="muted">{account}</span>
        </span>
        <span className={`state ${tone}`}>{status}</span>
      </div>
      <div className="leg-body">{children}</div>
    </li>
  );
}
