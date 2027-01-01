"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { answer } from "./api";
import { useApi } from "./api-client";
import { profileFor, type Art } from "./artwork";
import { useAuth } from "./auth-client";
import { useAutoRefresh } from "./auto-refresh";
import type { Profile } from "./channels";
import {
  arranged,
  entriesOf,
  entryOf,
  inProfile,
  isPublication,
  tagged,
  type Arranged,
  type Entry,
} from "./entries";
import { swapNow, useHere } from "./here";
import type { Organization as Details } from "./members";
import { useOrganizations } from "./organizations";
import {
  loadThrough,
  merged,
  retagged,
  type ManualRecord,
  type Page,
  type Publication,
  type SavedDraft,
} from "./publishing";
import { daysBefore, type Part } from "./schedules";
import type { OnTagged } from "./tags";
import { OrganizationArt } from "./ui";
import { useApprovalTime } from "./use-approval-time";
import { useWholeList, type WholeList } from "./whole-list";

interface Work extends Part {
  /** Its members and invitations. Null until Auth answers. */
  details: Details | null;
  reloadDetails: () => Promise<void>;
  now: Date;
  /** Everything that needs a person or waits, whatever the page is narrowed to. */
  all: Arranged;
  /** What the chosen profile and tag leave. */
  shown: Arranged;
  drafts: WholeList<SavedDraft>;
  shownDrafts: SavedDraft[];
  records: WholeList<ManualRecord>;
  tags: WholeList<string>;
  profile: Profile | undefined;
  tag: string;
  /** Posts with the chosen tag, from before the finished work shown, are still loading. */
  searching: boolean;
  /** Why they could not be loaded. */
  searchProblem: string | null;
  /** Everything loaded, whatever the page is narrowed to. */
  entries: Entry[];
  /** What is open beside the list: an entry, or all that was made from what was just sent. */
  opened: Entry[];
  /** It is still loading. */
  opening: boolean;
  /** Where the finished work shown starts. */
  from: Date;
  /** What became of something, once its entry is gone. */
  said: string | null;
  say: (said: string | null) => void;
  onTagged: OnTagged;
  /** Stops narrowing to a tag when that would hide what was just made. */
  reveal: (made: { tags: string[] }[]) => void;
  reloadAll: () => void;
  identity: (channels: string[]) => { name: string; logo?: Art };
}

const Context = createContext<Work | null>(null);

export function useWork() {
  const value = useContext(Context);
  if (!value) throw new Error("useWork must be used inside WorkProvider");
  return value;
}

/** One organization's work, and how the page's address narrows it. */
export function WorkProvider({ part, children }: { part: Part; children: ReactNode }) {
  const { id, name, artwork = {} } = part.organization;
  const api = useApi();
  const { client } = useAuth();
  const session = client.useSession();
  const { reload, changeReminders, showPublication, showEarlier } = useOrganizations();
  const { search } = useHere();
  const path = `/v1/orgs/${id}`;
  const drafts = useWholeList<SavedDraft>(`${path}/drafts`, "drafts", "Drafts");
  const tags = useWholeList<string>(`${path}/tags`, "tags", "Tags");
  const records = useWholeList<ManualRecord>(
    `${path}/manual-records`,
    "manual_records",
    "Posts recorded by hand",
  );
  const [details, setDetails] = useState<Details | null>(null);
  const [said, say] = useState<string | null>(null);

  const reloadDetails = useCallback(async () => {
    const { data } = await client.organization
      .getFullOrganization({ query: { organizationId: id } })
      .catch(() => ({ data: null }));
    if (data) setDetails(data as unknown as Details);
  }, [client, id]);

  // Better Auth refetches the session when the window regains focus, so a role
  // changed elsewhere shows on return.
  useEffect(() => {
    if (session.data) reloadDetails();
  }, [reloadDetails, session.data]);

  const refreshDrafts = drafts.refresh;
  const refreshRecords = records.refresh;
  const refreshTags = tags.refresh;
  const loadLists = useCallback(() => {
    refreshDrafts();
    refreshRecords();
    refreshTags();
  }, [refreshDrafts, refreshRecords, refreshTags]);
  useAutoRefresh(loadLists);

  const list = part.schedule?.list;
  const profile = list?.profiles.find((profile) => profile.id === search.get("profile"));
  const asked = search.get("tag") ?? "";
  // The chosen tag's last use can go, or change its spelling.
  const tag = tags.loaded && !tags.loaded.includes(asked) ? "" : asked;

  // Finding everything with a tag is what a tag is for, so its posts load
  // whatever their time.
  const [found, setFound] = useState<{ tag: string; publications: Publication[] } | null>(null);
  const [searchProblem, setSearchProblem] = useState<string | null>(null);
  const searches = useRef(0);
  const find = useCallback(async () => {
    const number = ++searches.current;
    setSearchProblem(null);
    if (!tag) return setFound(null);
    try {
      const { publications } = await loadThrough((cursor) => {
        const query = new URLSearchParams({ tag, ...(cursor && { cursor }) });
        return api<Page>(`${path}/publications?${query}`);
      }, null);
      if (number === searches.current) setFound({ tag, publications });
    } catch (caught) {
      if (number !== searches.current) return;
      const reason = caught instanceof Error ? caught.message : String(caught);
      setSearchProblem(`Older posts tagged “${tag}” could not be loaded: ${reason}`);
    }
  }, [api, path, tag]);
  useEffect(() => {
    find();
  }, [find]);

  const itemId = search.get("item");
  const from = part.schedule?.from ?? daysBefore(new Date(), 7);
  const publications = part.schedule?.publications ?? [];
  const older = found?.tag === tag ? found.publications : [];
  const now = useApprovalTime(publications);
  const entries = entriesOf([
    ...merged(older, publications),
    ...(part.schedule?.reminders ?? []),
    ...(records.loaded ?? []).filter(
      (record) => tag || record.id === itemId || Date.parse(record.published_at) >= from.getTime(),
    ),
  ]);

  const sent = search.get("sent");
  const open = itemId ? entryOf(entries, itemId) : undefined;
  const opened = sent
    ? entries.filter(({ content_id }) => content_id === sent)
    : open
      ? [open]
      : [];

  // A link can name a post from before the finished work shown. Go back to it,
  // so it has its other channels beside it.
  const missing = itemId?.startsWith("pub_") && part.schedule && !open ? itemId : null;
  const [lost, setLost] = useState<string | null>(null);
  const fromTime = from.getTime();
  useEffect(() => {
    if (!missing) return;
    let current = true;
    answer(() => api<Publication>(`${path}/publications/${missing}`)).then((sent) => {
      if (!current) return;
      const day = sent.kind === "answered" && daysBefore(new Date(sent.value.planned_at), 0);
      if (day && day.getTime() < fromTime) showEarlier(day);
      else setLost(missing);
    });
    return () => {
      current = false;
    };
  }, [api, path, missing, fromTime]);

  const onTagged: OnTagged = (contentId, tags) => {
    for (const publication of retagged(publications, contentId, tags)) {
      if (publication.content_id === contentId) showPublication(publication);
    }
    setFound((found) => found && { ...found, publications: retagged(older, contentId, tags) });
    records.change((items) => retagged(items, contentId, tags));
    changeReminders((items) => retagged(items, contentId, tags));
    refreshTags();
  };

  return (
    <OrganizationArt value={artwork}>
      <Context
        value={{
          ...part,
          details,
          reloadDetails,
          now,
          all: arranged(entries, now),
          shown: arranged(
            entries.filter((entry) => inProfile(entry, profile) && tagged(entry, tag)),
            now,
          ),
          drafts,
          shownDrafts: (drafts.loaded ?? []).filter(
            (draft) =>
              tagged(draft, tag) &&
              (!profile ||
                draft.channels.some(
                  ({ chosen, channel_id }) => chosen && profile.channel_ids.includes(channel_id),
                )),
          ),
          records,
          tags,
          profile,
          tag,
          searching: !!tag && found?.tag !== tag && !searchProblem,
          searchProblem,
          entries,
          opened,
          opening:
            !!(itemId || sent) &&
            !opened.length &&
            (!part.schedule || records.loading || (!!missing && lost !== missing)),
          from,
          said,
          say,
          onTagged,
          reveal: (made) => {
            if (tag && made.some((item) => !tagged(item, tag))) swapNow({ tag: null });
            refreshTags();
          },
          reloadAll: () => {
            reload();
            loadLists();
            find();
          },
          identity: (channels) => {
            const profile = profileFor(list?.profiles ?? [], channels);
            return profile ? { name: profile.name, logo: artwork[profile.id] } : { name };
          },
        }}
      >
        {children}
      </Context>
    </OrganizationArt>
  );
}

/** The channels an entry went to, or a draft is meant for. */
export function channelsOf(work: { items: Entry["items"] } | SavedDraft): string[] {
  return "items" in work
    ? work.items.filter(isPublication).map(({ channel_id }) => channel_id)
    : work.channels.filter(({ chosen }) => chosen).map(({ channel_id }) => channel_id);
}
