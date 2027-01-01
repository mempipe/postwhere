import type { Art } from "./artwork";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { formatTime } from "./publishing";
import { Icon, Initials } from "./ui";

export function Network({ name }: { name: string }) {
  const network = name.toLowerCase();
  return (
    <span aria-hidden="true" className="network" data-network={network}>
      {network === "mastodon" ? (
        "m"
      ) : network === "threads" ? (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="white"
          strokeWidth="2.1"
        >
          <path d="M20 8Q18 2 12 2Q3 2 3 12Q3 22 12 22C22 22 23 11 13 11C6 11 8 17 12 17C17 17 17 7 12 7Q9 7 8 9" />
        </svg>
      ) : network === "linkedin" ? (
        "in"
      ) : (
        Array.from(name)[0]?.toUpperCase()
      )}
    </span>
  );
}

const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric" });
const fullDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

export function ScheduleRow({
  id,
  href,
  at,
  body,
  network,
  account,
  handle,
  organizationName,
  identity,
  publishedCover,
  organizationId,
  status,
  tone,
  children,
}: {
  id?: string;
  href?: string;
  at: string;
  body: string;
  network?: string;
  account?: string;
  handle?: string;
  organizationName?: string;
  identity?: { name: string; logo?: Art };
  publishedCover?: ReactNode;
  organizationId?: string;
  status: string;
  tone: string;
  children?: ReactNode;
}) {
  const selected = useSearchParams().get("item") === id;
  const detail = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!selected || !detail.current) return;
    detail.current.open = true;
    detail.current.querySelector("summary")?.focus({ preventScroll: true });
    detail.current.scrollIntoView({ block: "center" });
  }, [selected]);
  const date = new Date(at);
  const today = date.toDateString() === new Date().toDateString();
  const summary = (
    <>
      <time dateTime={at} title={formatTime(at)}>
        {today ? "Today" : (organizationName ? day : fullDay).format(date)}
        <strong>{time.format(date)}</strong>
      </time>
      {organizationName && (
        <Initials name={identity?.name ?? organizationName} logo={identity?.logo} />
      )}
      <span className="entry-copy">
        <strong>{body.trim().split("\n")[0]}</strong>
        <span className="muted">
          {[
            organizationName && (identity?.name ?? organizationName),
            organizationName ? (network ?? account) : account,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      {network && <Network name={network} />}
      <span className={`state ${tone}`}>{status}</span>
      <Icon name="next" />
    </>
  );
  return (
    <li className="publication">
      {href ? (
        <Link className="upcoming" href={href}>
          {summary}
        </Link>
      ) : (
        <details ref={detail}>
          <summary>{summary}</summary>
          {publishedCover && identity ? (
            <div className="entry-detail published-detail">
              <div className="record-context">
                {publishedCover}
                <div className="identity">
                  <Initials {...identity} />
                  <strong>{identity.name}</strong>
                </div>
                {organizationName && (
                  <Link href={`/orgs/${organizationId}`}>{organizationName}</Link>
                )}
              </div>
              <div className="record-post">
                <div className="identity">
                  {network && <Network name={network} />}
                  <div className="grow">
                    <strong>{network ?? "Post"}</strong>
                    {handle && <div className="muted">{handle}</div>}
                  </div>
                  <span className="state published">{status}</span>
                </div>
                <p className="body" dir="auto">
                  {body}
                </p>
                <div className="muted">Planned for {formatTime(at)}</div>
                {children}
              </div>
            </div>
          ) : (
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
          )}
        </details>
      )}
    </li>
  );
}
