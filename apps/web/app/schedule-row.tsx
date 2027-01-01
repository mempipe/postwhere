import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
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

const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric" });
const fullDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

export function ScheduleRow({
  id,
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
  id?: string;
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
  return (
    <li className="publication">
      <details ref={detail}>
        <summary>
          <time dateTime={at} title={formatTime(at)}>
            {today ? "Today" : (organizationName ? day : fullDay).format(date)}
            <strong>{time.format(date)}</strong>
          </time>
          {organizationName && <Initials name={organizationName} />}
          <span className="entry-copy">
            <strong>{body.trim().split("\n")[0]}</strong>
            <span className="muted">
              {[organizationName, organizationName ? (network ?? account) : account]
                .filter(Boolean)
                .join(" · ")}
            </span>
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
