import { useContext, useState } from "react";
import type { Art } from "./artwork";
import Link from "next/link";

import { OrganizationArt, Icon, Initials } from "./ui";
import { Network } from "./schedule-row";

export function Cover({
  name,
  body,
  art,
  logo,
  contentId,
}: {
  name: string;
  body: string;
  art?: Art;
  contentId: string;
  logo?: Art;
}) {
  const files = useContext(OrganizationArt);
  const source = art ?? files[contentId];
  const [failed, setFailed] = useState<string>();
  if (source && failed !== source.file) {
    return (
      <div className="cover illustrated">
        <img
          loading="lazy"
          alt=""
          src={"/artwork/" + source.file}
          data-fit={source.fit}
          onError={() => setFailed(source.file)}
        />
      </div>
    );
  }
  return (
    <div
      className="cover letterpress"
      data-design={contentId.charCodeAt(contentId.length - 1) % 3}
      aria-hidden="true"
    >
      <span className="imprint">
        <Initials name={name} logo={logo} />
        {name}
      </span>
      <strong>{body.trim().split("\n")[0]}</strong>
    </div>
  );
}

export function WorkCard({
  contentId,
  name,
  logo,
  art,
  body,
  description,
  badge,
  tone,
  networks,
  action,
  href,
}: {
  name: string;
  logo?: Art;
  art?: Art;
  body: string;
  contentId: string;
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
        <Cover name={name} body={title} art={art} logo={logo} contentId={contentId} />
        <div className="tile-info">
          <div className="identity">
            <Initials name={name} logo={logo} />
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
