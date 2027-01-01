import Link from "next/link";

import { displayProfiles } from "./artwork";
import { useAuth } from "./auth-client";
import { elsewhereLabel, inProfile, type Elsewhere } from "./entries";
import { Swap, useHere } from "./here";
import { useOrganizations } from "./organizations";
import { closeOnLink, Icon, Initials, Wordmark } from "./ui";
import { isUnsaved } from "./unsent";
import { useWork } from "./work";
import { useWriting } from "./writing";

function Count({ of }: { of: number }) {
  return of ? (
    <span className="count">
      {of}
      <span className="unseen"> {of === 1 ? "needs you" : "need you"}</span>
    </span>
  ) : null;
}

/** Says what waits in the composer while it is closed. */
function UnsentNote({ href }: { href: string }) {
  const { unsent } = useWriting();
  if (!isUnsaved(unsent)) return null;
  const { body, bodies } = unsent.draft;
  const text = [body, ...Object.values(bodies)].find((text) => text.trim()) ?? "";
  return (
    <Swap className={`unsent${unsent.sent ? " unanswered" : ""}`} href={href}>
      <strong>{unsent.sent ? "Not confirmed yet" : "Unsent writing"}</strong>
      <span>{text}</span>
    </Swap>
  );
}

/** Where the side bar and the phone's bars lead, keeping the chosen profile. */
function usePlaces() {
  const { organization, profile, all } = useWork();
  const { pathname, search, at } = useHere();
  const home = `/orgs/${organization.id}`;
  const kept = profile && { profile: profile.id };
  const settings = search.has("settings");
  const here =
    pathname === home
      ? settings
        ? "settings"
        : "today"
      : pathname.startsWith(`${home}/`)
        ? pathname.slice(home.length + 1)
        : null;
  const to = (path: string, query: Record<string, string> = {}) => {
    const params = new URLSearchParams({ ...query, ...kept });
    return path + (params.size ? `?${params}` : "");
  };
  const narrows = here === "today" || here === "schedule";
  return {
    here,
    needs: all.needs,
    today: to(home),
    schedule: to(`${home}/schedule`),
    activity: to(`${home}/activity`),
    settings: to(home, { settings: "" }),
    compose: at({ compose: "" }),
    narrows,
    /** The same page for another profile, or Schedule where no page is narrowed by one. */
    narrowed: (id: string | null) =>
      narrows
        ? at({ profile: id, item: null, sent: null })
        : `${home}/schedule${id ? `?profile=${encodeURIComponent(id)}` : ""}`,
    current: (place: string) => (here === place ? ("page" as const) : undefined),
  };
}

function useProfiles() {
  const { schedule, organization } = useWork();
  return displayProfiles(schedule?.list.profiles ?? [], organization.artwork);
}

export function SideBar() {
  const { organization, profile } = useWork();
  const { others } = useOrganizations();
  const { client } = useAuth();
  const user = client.useSession().data?.user;
  const places = usePlaces();
  const profiles = useProfiles();
  const Narrow = places.narrows ? Swap : Link;
  const elsewhere = elsewhereLabel(others);
  return (
    <div className="side-bar">
      <Link href={places.today} className="brand" aria-label="Postwhere home">
        <Wordmark />
      </Link>
      <button
        className="switcher"
        popoverTarget="organizations"
        aria-label={`${organization.name}, switch organization${elsewhere ? `. ${elsewhere}` : ""}`}
      >
        <Initials name={organization.name} />
        <span className="grow">
          <strong>{organization.name}</strong>
          {elsewhere && <small>{elsewhere}</small>}
        </span>
        <Icon name="down" />
      </button>
      <Swap className="primary" href={places.compose}>
        <Icon name="plus" />
        Post here
      </Swap>
      <UnsentNote href={places.compose} />
      <nav aria-label="Main">
        <Link href={places.today} aria-current={places.current("today")}>
          <Icon name="grid" />
          <span className="grow">Today</span>
          <Count of={places.needs.length} />
        </Link>
        <Link href={places.schedule} aria-current={places.current("schedule")}>
          <Icon name="calendar" />
          <span className="grow">Schedule</span>
        </Link>
      </nav>
      {profiles.length > 0 && (
        <nav className="profiles-nav" aria-label="Show one profile">
          <p>Show</p>
          <Narrow
            href={places.narrowed(null)}
            aria-current={places.narrows && !profile ? "true" : undefined}
          >
            <Icon name="profiles" />
            <span className="grow">All profiles</span>
          </Narrow>
          {profiles.map((other) => (
            <Narrow
              key={other.id}
              href={places.narrowed(other.id)}
              aria-current={places.narrows && other.id === profile?.id ? "true" : undefined}
            >
              <Initials name={other.name} profileId={other.id} />
              <span className="grow">{other.name}</span>
              <Count of={places.needs.filter((entry) => inProfile(entry, other)).length} />
            </Narrow>
          ))}
        </nav>
      )}
      <nav className="side-foot" aria-label="Organization">
        <Link href={places.activity} aria-current={places.current("activity")}>
          <Icon name="history" />
          Activity
        </Link>
        <Link href={places.settings} aria-current={places.current("settings")}>
          <Icon name="settings" />
          Settings
        </Link>
        {user && (
          <button popoverTarget="account-menu" aria-label={`${user.name}, your account`}>
            <Initials name={user.name || user.email} />
            <span className="grow">{user.name || user.email}</span>
          </button>
        )}
      </nav>
    </div>
  );
}

export function PhoneTop() {
  const { organization, profile } = useWork();
  const { others } = useOrganizations();
  const { client } = useAuth();
  const user = client.useSession().data?.user;
  const places = usePlaces();
  const profiles = useProfiles();
  const elsewhere = elsewhereLabel(others);
  return (
    <div className="phone-top">
      <Link href={places.today} aria-label="Postwhere home">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcSet="/brand/mark-dark.svg" />
          <img src="/brand/mark.svg" width={28} height={28} alt="" />
        </picture>
      </Link>
      <button
        className="switcher"
        popoverTarget="organizations"
        aria-label={`${organization.name}, switch organization${elsewhere ? `. ${elsewhere}` : ""}`}
      >
        <Initials name={organization.name} />
        <strong className="grow">{organization.name}</strong>
        {elsewhere && <span className="dot" />}
        <Icon name="down" />
      </button>
      {places.narrows && profiles.length > 0 && (
        <select
          aria-label="Show one profile"
          value={profile?.id ?? ""}
          onChange={(event) =>
            window.history.pushState(null, "", places.narrowed(event.target.value || null))
          }
        >
          <option value="">All profiles</option>
          {profiles.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      )}
      {user && (
        <button className="link account" popoverTarget="account-menu" aria-label="Your account">
          <Initials name={user.name || user.email} />
        </button>
      )}
    </div>
  );
}

export function PhoneBottom() {
  const places = usePlaces();
  return (
    <nav className="phone-bottom" aria-label="Main">
      <UnsentNote href={places.compose} />
      <Link href={places.today} aria-current={places.current("today")}>
        <Icon name="grid" />
        Today
        <Count of={places.needs.length} />
      </Link>
      <Swap className="primary" href={places.compose}>
        Post here
      </Swap>
      <Link href={places.schedule} aria-current={places.current("schedule")}>
        <Icon name="calendar" />
        Schedule
      </Link>
    </nav>
  );
}

function standing({ count, unchecked }: Elsewhere) {
  const needs = count ? `${count} ${count === 1 ? "needs" : "need"} you` : null;
  if (unchecked) return needs ? `${needs}, last time it loaded` : "Could not be checked";
  return needs ?? (count === null ? "Checking…" : "Nothing needs you");
}

/** The organizations to switch to, and on a phone the pages its bars have no room for. */
export function OrganizationsMenu() {
  const { organization } = useWork();
  const { others, parts } = useOrganizations();
  const places = usePlaces();
  const page =
    places.here && places.here !== "today" && places.here !== "settings" ? places.here : "";
  return (
    <div popover="auto" id="organizations" className="card menu" onClick={closeOnLink}>
      <nav aria-label="Organizations">
        {parts?.map(({ organization: { id, name } }) => {
          const other = others.find((other) => other.organization.id === id);
          return (
            <Link
              key={id}
              href={`/orgs/${id}${page && `/${page}`}${places.here === "settings" ? "?settings" : ""}`}
              aria-current={id === organization.id ? "true" : undefined}
            >
              <Initials name={name} />
              <span className="grow">
                {name}
                <small>{other ? standing(other) : "You are here"}</small>
              </span>
              {!!other?.count && <span className="dot" />}
            </Link>
          );
        })}
      </nav>
      <nav className="phone-only" aria-label={organization.name}>
        <Link href={places.activity}>
          <Icon name="history" />
          Activity
        </Link>
        <Link href={places.settings}>
          <Icon name="settings" />
          Settings
        </Link>
      </nav>
      <nav aria-label="More">
        <Link href="/?settings#new-organization">
          <Icon name="plus" />
          Create an organization
        </Link>
      </nav>
    </div>
  );
}
