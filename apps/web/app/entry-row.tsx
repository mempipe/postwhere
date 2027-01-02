import type { ReactNode } from "react";

import { PROVIDER } from "./channels";
import {
  askOf,
  isPublication,
  isRecord,
  statusOf,
  type Ask,
  type Entry,
  type Item,
} from "./entries";
import { Swap, useHere } from "./here";
import { formatTime } from "./publishing";
import { Initials, Network } from "./ui";
import { channelsOf, useWork } from "./work";

export const ASK_LABEL: Record<Ask, string> = {
  approve: "Review",
  publish: "Publish by hand",
  check: "Check outcome",
  retry: "Review failure",
  expired: "Change its time",
};

const CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The network and account an item is for. */
export function usePlaceOf() {
  const channels = useWork().schedule?.list.channels;
  return (item: Item) => {
    if (!isPublication(item)) {
      return { network: item.network, account: item.account, sharesIcon: false };
    }
    const channel = channels?.find(({ id }) => id === item.channel_id);
    return {
      network: channel && PROVIDER[channel.provider],
      account: channel?.handle ?? "the account",
      /** Both kinds of LinkedIn channel have one icon. */
      sharesIcon: channel?.provider === "linkedin_profile" || channel?.provider === "linkedin_page",
    };
  };
}

export function postLink(item: Item): string | null {
  const url = "remote_url" in item ? item.remote_url : null;
  return url && /^https?:\/\//i.test(url) ? url : null;
}

/** One post in a list, with how each of its channels stands. */
export function EntryRow({ entry }: { entry: Entry }) {
  const { identity, now, opened } = useWork();
  const { at } = useHere();
  const placeOf = usePlaceOf();
  const places = entry.items.map((item) => ({ item, ...placeOf(item) }));
  const asked = askOf(entry, now);
  return (
    <Row
      at={entry.at}
      who={identity(channelsOf(entry))}
      body={entry.body}
      href={at({ item: entry.id, sent: null })}
      id={entry.id}
      selected={opened.includes(entry)}
      action={asked && ASK_LABEL[asked.ask]}
    >
      <ul className="legs">
        {places.map(({ item, network, account, sharesIcon }) => {
          const { label, tone } = statusOf(item, now);
          const link = postLink(item);
          const shared = places.filter((other) => other.network === network).length > 1;
          return (
            <li key={item.id}>
              {network && <Network name={network} />}
              <span className={sharesIcon ? "muted" : "unseen"}>{network}</span>
              {(shared || isRecord(item)) && <span className="muted">{account}</span>}
              <span className={`standing ${tone}`}>{label}</span>
              {link && (
                <a href={link} target="_blank" rel="noreferrer">
                  View post
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </Row>
  );
}

export function Row({
  at,
  who,
  body,
  href,
  id,
  selected = false,
  action,
  children,
}: {
  /** Left out for a draft, which may have no time. */
  at?: string;
  who: Parameters<typeof Initials>[0];
  body: string;
  href: string;
  id: string;
  selected?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className={`entry${selected ? " selected" : ""}`}>
      {at && (
        <time dateTime={at} title={formatTime(at)}>
          {CLOCK.format(new Date(at))}
        </time>
      )}
      <Initials {...who} />
      <div className="grow">
        {/* Its link covers the whole row. */}
        <Swap
          className="entry-text"
          href={href}
          id={`entry-${id}`}
          aria-current={selected || undefined}
        >
          {body}
        </Swap>
        {children}
        <span className="muted who">{who.name}</span>
      </div>
      {action && (
        <span className="entry-action" aria-hidden="true">
          {action}
        </span>
      )}
    </li>
  );
}
