import Link from "next/link";
import type { ReactNode } from "react";
import { formatTime } from "./publishing";
import { Icon, Initials } from "./ui";

export function Network({ name }: { name: string }) {
  const network = name.toLowerCase();
  return (
    <span aria-hidden="true" className="network" data-network={network}>
      {network === "mastodon"
        ? "m"
        : network === "threads"
          ? "@"
          : network === "linkedin"
            ? "in"
            : Array.from(name)[0]?.toUpperCase()}
    </span>
  );
}

const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

export function ScheduleRow({
  at,
  body,
  network,
  account,
  organizationName,
  organizationId,
  status,
  tone,
  children,
}: {
  at: string;
  body: string;
  network?: string;
  account?: string;
  organizationName?: string;
  organizationId?: string;
  status: string;
  tone: string;
  children: ReactNode;
}) {
  const date = new Date(at);
  const today = date.toDateString() === new Date().toDateString();
  return (
    <li className="publication">
      <details>
        <summary>
          <time dateTime={at} title={formatTime(at)}>
            {today ? "Today" : day.format(date)}
            <strong>{time.format(date)}</strong>
          </time>
          {organizationName && <Initials name={organizationName} />}
          <span className="entry-copy">
            <strong>{body}</strong>
            <span className="muted">{[organizationName, account].filter(Boolean).join(" · ")}</span>
          </span>
          {network && <Network name={network} />}
          <span className={`state ${tone}`}>{status}</span>
          <Icon name="next" />
        </summary>
        <div className="entry-detail">
          <div className="muted">
            {formatTime(at)}
            {account && ` · ${account}`}
            {organizationName && (
              <>
                {" · "}
                <Link href={`/orgs/${organizationId}`}>{organizationName}</Link>
              </>
            )}
          </div>
          <p className="body">{body}</p>
          {children}
        </div>
      </details>
    </li>
  );
}
