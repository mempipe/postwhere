import Link from "next/link";

import { Icon, Initials } from "./ui";
import { Network } from "./schedule-row";

export function Cover({ name, body }: { name: string; body: string }) {
  return (
    <div className="cover" aria-hidden="true">
      <span className="imprint">
        <Initials name={name} />
        {name}
      </span>
      <strong>{body}</strong>
    </div>
  );
}

export function WorkCard({
  name,
  body,
  description,
  badge,
  tone,
  networks,
  action,
  href,
}: {
  name: string;
  body: string;
  description: string;
  badge: string;
  tone: string;
  networks: string[];
  action: string;
  href: string;
}) {
  const title = body.trim().split("\n")[0];
  return (
    <li>
      <Link className="tile card" href={href}>
        <Cover name={name} body={title} />
        <div className="tile-info">
          <div className="identity">
            <Initials name={name} />
            <span>{name}</span>
            <span className={"state " + tone}>{badge}</span>
          </div>
          <div>
            <h2 className={title.length > 30 ? "long-title" : undefined} title={title}>
              {title}
            </h2>
            <p>{description}</p>
          </div>
          <div className="card-bottom">
            <span className="networks">
              {networks.slice(0, 3).map((network) => (
                <Network key={network} name={network} />
              ))}
              {networks.length > 3 && "+" + (networks.length - 3)}
            </span>
            <span className="tile-action">
              {action}
              <Icon name="right" />
            </span>
          </div>
        </div>
      </Link>
    </li>
  );
}
