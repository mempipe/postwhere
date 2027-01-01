"use client";

import { displayProfiles, profileFor, type Art } from "./artwork";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { Dateline, Icon, Initials, OrganizationArt } from "./ui";
import { Network, ScheduleRow } from "./schedule-row";
import { answer, type ApiRequest } from "./api";
import { useApi } from "./api-client";
import { accountOf, PROVIDER, STATUS, type Channel, type ChannelList } from "./channels";
import { Cover } from "./work-card";
import { DraftList } from "./drafts";
import { ErrorLine, FixForm, TimeField } from "./forms";
import type { Member } from "./members";
import {
  Submitter,
  TOO_LATE,
  approvalTooLate,
  channelsIn,
  chronological,
  describeState,
  draftChannels,
  draftRequest,
  editRequest,
  fixFor,
  formatTime,
  canStillGoOut,
  isDue,
  loadThrough,
  localTime,
  merged,
  newIdempotencyKey,
  openDraft,
  placeName,
  placesOf,
  plannedAt,
  postAddress,
  problemOf,
  publicationRequest,
  type Draft,
  type Fix,
  type ManualRecord,
  type Page,
  type Publication,
  type PublicationAttempt,
  type PublicationRequest,
  type Reminder,
  type SavedDraft,
  type Scheduler,
  type Timing,
  retagged,
  retryRequest,
  schedulerWarning,
  sendCreate,
  submitLabel,
  withPlace,
} from "./publishing";
import { NetworkInput, RecordItem, RecordPost } from "./records";
import { ReminderItem } from "./reminders";
import { ContentTags, TagFields, TagFilter, type OnTagged } from "./tags";
import { useWholeList, type WholeList } from "./whole-list";
import { useApprovalTime } from "./use-approval-time";

// Worker looks for due work every 5 seconds, so a publication sent now shows
// its outcome within one or two refreshes.
const REFRESH_MS = 10_000;

/**
 * Loads a list on opening and on return to the page, and refreshes it while
 * anything in it is waiting.
 */
export function useAutoRefresh(load: () => void, refresh: () => void, waiting: boolean) {
  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [waiting, refresh]);

  // With nothing waiting, no timer runs, so an agent's first publication would
  // stay hidden until a reload. Returning to the page loads it instead. Only
  // visibilitychange is heard: adding focus would start a second refresh on
  // the same return, and the two could answer out of order.
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, [load]);
}

function cannotPublish(channel: Channel) {
  return channel.status === "disconnected"
    ? "Its channel is not connected."
    : `${PROVIDER[channel.provider]} no longer accepts Postwhere's access to its channel.`;
}

export function Publications({
  name,
  organizationId,
  members,
  list,
  reloadChannels,
}: {
  organizationId: string;
  name: string;
  members: Member[];
  list: ChannelList | null;
  reloadChannels: () => Promise<void>;
}) {
  const api = useApi();
  const files = useContext(OrganizationArt);
  function profileIdentity(channelId: string) {
    const profile = profileFor(list?.profiles ?? [], [channelId]);
    return profile ? { name: profile.name, logo: files[profile.id] } : { name };
  }
  const [publications, setPublications] = useState<Publication[] | null>(null);
  // The cursor after the oldest page shown: undefined until the first page
  // loads, and null once every page is shown. The ref lets a refresh read it
  // without being remade.
  const [older, setOlder] = useState<string | null | undefined>(undefined);
  const shownThrough = useRef<string | null | undefined>(undefined);
  // Counts the answers that changed the list outside a refresh.
  const changes = useRef(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [scheduler, setScheduler] = useState<Scheduler | null>(null);
  // The tag the page is narrowed to. The ref lets a refresh or an answer that
  // was on its way read a new choice.
  const [tag, setTag] = useState("");
  const chosenTag = useRef("");
  const [loadedTag, setLoadedTag] = useState("");
  const tags = useWholeList<string>(`/v1/orgs/${organizationId}/tags`, "tags", "Tags");
  const known = tags.loaded ?? [];
  const drafts = useWholeList<SavedDraft>(`/v1/orgs/${organizationId}/drafts`, "drafts", "Drafts");
  const records = useWholeList<ManualRecord>(
    `/v1/orgs/${organizationId}/manual-records`,
    "manual_records",
    "Posts recorded by hand",
  );
  const reminders = useWholeList<Reminder>(
    `/v1/orgs/${organizationId}/reminders`,
    "reminders",
    "Posts to publish by hand",
  );
  // What became of a reminder, once its card is gone.
  const [said, setSaid] = useState<string | null>(null);
  const refreshDrafts = drafts.refresh;
  const refreshRecords = records.refresh;
  const refreshReminders = reminders.refresh;
  const refreshTags = tags.refresh;

  const fetchPage = useCallback(
    (cursor: string | null) =>
      api<Page>(
        `/v1/orgs/${organizationId}/publications?${new URLSearchParams({
          ...(cursor && { cursor }),
          ...(chosenTag.current && { tag: chosenTag.current }),
        })}`,
      ),
    [api, organizationId],
  );

  const refresh = useCallback(async () => {
    const seen = changes.current;
    try {
      const [loaded, health] = await Promise.all([
        loadThrough(fetchPage, shownThrough.current),
        api<Scheduler>(`/v1/orgs/${organizationId}/scheduler`),
        reloadChannels(),
      ]);
      // While this refresh ran, a create, a cancel, a new tag or "Show older" was
      // answered, or another tag chosen. Its answer may predate that change, and
      // replacing the list with it would undo the change, so load again.
      if (changes.current !== seen) {
        await refresh();
        return;
      }
      setScheduler(health);
      setLoadedTag(chosenTag.current);
      setPublications(loaded.publications);
      shownThrough.current = loaded.older;
      setOlder(loaded.older);
      setProblem(null);
    } catch (caught) {
      setProblem(
        `The list could not be loaded: ${caught instanceof Error ? caught.message : String(caught)}`,
      );
    }
  }, [api, fetchPage, organizationId, reloadChannels]);

  const refreshHistory = useCallback(() => {
    refresh();
    refreshRecords();
    refreshReminders();
    refreshTags();
  }, [refresh, refreshRecords, refreshReminders, refreshTags]);

  // The timer leaves drafts out: API refuses an open one that changed, per 00017 D4.
  const refreshAll = useCallback(() => {
    refreshHistory();
    refreshDrafts();
  }, [refreshHistory, refreshDrafts]);

  useAutoRefresh(
    refreshAll,
    refreshHistory,
    (publications?.some(canStillGoOut) || !!reminders.loaded?.length) ?? false,
  );

  async function loadOlder() {
    const cursor = shownThrough.current;
    if (!cursor) return;
    try {
      const page = await fetchPage(cursor);
      if (chosenTag.current !== tag) return;
      changes.current++;
      setPublications((loaded) => merged(loaded ?? [], page.publications));
      shownThrough.current = page.next_cursor;
      setOlder(page.next_cursor);
    } catch (caught) {
      setProblem(
        `Older publications could not be loaded: ${caught instanceof Error ? caught.message : String(caught)}`,
      );
    }
  }

  function show(created: Publication[]) {
    changes.current++;
    setPublications((loaded) => merged(loaded ?? [], created));
  }

  function choose(tag: string) {
    changes.current++;
    chosenTag.current = tag;
    setTag(tag);
    shownThrough.current = undefined;
    setOlder(undefined);
    refresh();
  }

  // The chosen tag's last use can go, or change its spelling.
  useEffect(() => {
    if (tag && tags.loaded && !tags.loaded.includes(tag)) choose("");
  }, [tag, tags.loaded]);

  /** Stops narrowing when that would hide what was just made. */
  function reveal(made: { tags: string[] }[]) {
    const tag = chosenTag.current;
    if (tag && made.some(({ tags }) => !tags.includes(tag))) choose("");
    refreshTags();
  }

  const onTagged: OnTagged = (contentId, tags) => {
    changes.current++;
    setPublications((loaded) => loaded && retagged(loaded, contentId, tags));
    records.change((items) => retagged(items, contentId, tags));
    reminders.change((items) => retagged(items, contentId, tags));
    refreshTags();
    // A tag just added can bring in posts that this narrowed list never loaded.
    refresh();
  };

  /** Loads the tags again too, because the last use of one can go with an item. */
  function withTags<T>(list: WholeList<T>): WholeList<T> {
    return {
      ...list,
      change(update) {
        list.change(update);
        refreshTags();
      },
    };
  }

  const handles = new Map(list?.channels.map((channel) => [channel.id, channel]));
  const warning = scheduler && schedulerWarning(scheduler);
  const entries = chronological([
    ...(publications ?? []),
    ...(records.loaded ?? []),
    ...(reminders.loaded ?? []),
  ]).filter(({ tags }) => !tag || tags.includes(tag));
  const loading =
    ((!publications || loadedTag !== tag) && !problem) || records.loading || reminders.loading;
  const search = useSearchParams();
  const writing = search.has("compose");
  function compose() {
    if (!writing) window.history.pushState(null, "", "?compose");
  }
  const postButton = useRef<HTMLButtonElement>(null);
  const now = useApprovalTime(publications ?? []);
  const due = reminders.loaded?.filter((reminder) => isDue(reminder, now)).length ?? 0;

  return (
    <section id="publications" tabIndex={-1}>
      {writing &&
        !list &&
        (problem ? <ErrorLine problem={problem} /> : <p className="muted">Loading channels…</p>)}
      <header hidden={writing} className="page-heading">
        <div>
          <Dateline />
          <h1>{name}</h1>
        </div>
        <button className="primary" ref={postButton} disabled={!list} onClick={compose}>
          <Icon name="plus" />
          Post here
        </button>
      </header>
      {warning && (
        <div className="notice" role="alert">
          <p>{warning}</p>
        </div>
      )}
      {/* Kept mounted when no channel can publish, so writing and an unconfirmed submission survive a refresh. */}
      {list && (
        <Compose
          writing={writing}
          name={name}
          show={compose}
          back={() => {
            window.history.replaceState(null, "", window.location.pathname);
            requestAnimationFrame(() => postButton.current?.focus());
          }}
          organizationId={organizationId}
          list={list}
          drafts={drafts}
          known={known}
          tag={tag}
          filter={
            <>
              <TagFilter known={known} tag={tag} onChoose={choose} />
              <ErrorLine problem={tags.problem} />
            </>
          }
          onSaved={(draft) => reveal([draft])}
          onCreated={(publications, planned) => {
            show(publications);
            reveal([...publications, ...planned]);
            // A repeated request can answer reminders that are listed already, or have ended.
            if (planned.length) refreshReminders();
          }}
          refresh={refreshHistory}
        />
      )}
      <div hidden={writing}>
        <div className="heading section-heading">
          <h2>Schedule</h2>
          <div className="tools">
            <a href={`/orgs/${organizationId}/activity`} target="_blank" rel="noreferrer">
              <Icon name="history" /> Activity
            </a>
            <button className="link" onClick={refreshAll}>
              Refresh
            </button>
          </div>
        </div>

        <RecordPost
          organizationId={organizationId}
          records={records}
          known={known}
          onRecorded={(record) => reveal([record])}
        />
        {due > 0 && (
          <div className="notice">
            <p>
              {due === 1 ? "1 post is" : `${due} posts are`} due for someone to publish by hand.{" "}
              <Link href="/my-view">Schedule</Link> lists what is due first.
            </p>
          </div>
        )}
        <p className="muted said" role="status">
          {said}
        </p>
        <ErrorLine problem={problem} />
        <ErrorLine problem={records.problem} />
        <ErrorLine problem={reminders.problem} />
        {loading && <p className="muted">Loading. This list is not complete yet.</p>}
        {entries.length ? (
          <ul className="timeline">
            {entries.map((entry) =>
              "published_at" in entry ? (
                <RecordItem
                  key={entry.id}
                  organizationId={organizationId}
                  record={entry}
                  reporter={members.find(({ userId }) => userId === entry.reported_by)?.user.name}
                  records={withTags(records)}
                  known={known}
                  onTagged={onTagged}
                />
              ) : "network" in entry ? (
                <ReminderItem
                  key={entry.id}
                  organizationId={organizationId}
                  reminder={entry}
                  change={withTags(reminders).change}
                  say={setSaid}
                  loadRecords={refreshRecords}
                  known={known}
                  onTagged={onTagged}
                />
              ) : (
                <PublicationItem
                  key={entry.id}
                  organizationId={organizationId}
                  publication={entry}
                  now={now}
                  identity={profileIdentity(entry.channel_id)}
                  channel={handles.get(entry.channel_id)}
                  known={known}
                  onTagged={onTagged}
                  onChanged={(changed) => {
                    if (changed) show([changed]);
                    refresh();
                  }}
                />
              ),
            )}
          </ul>
        ) : (
          !loading &&
          publications &&
          records.loaded &&
          reminders.loaded && (
            <p>{tag ? `Nothing in this list is tagged “${tag}”.` : "No publications yet."}</p>
          )
        )}
        {older && (
          <button className="ghost older" onClick={loadOlder}>
            Show older
          </button>
        )}
      </div>
    </section>
  );
}

const BLANK: Draft = {
  picked: null,
  body: "",
  timing: { when: "now", local: "" },
  bodies: {},
  timings: {},
  byHand: false,
  places: [],
  tags: { names: [], typed: "" },
};

function Compose({
  writing,
  name,
  show,
  back,
  organizationId,
  list: latest,
  drafts,
  known,
  tag,
  filter,
  onSaved,
  onCreated,
  refresh,
}: {
  organizationId: string;
  writing: boolean;
  name: string;
  show: () => void;
  back: () => void;
  list: ChannelList;
  drafts: WholeList<SavedDraft>;
  known: string[];
  /** The tag the page is narrowed to. */
  tag: string;
  /** Sits above everything it narrows. */
  filter: ReactNode;
  onSaved: (draft: SavedDraft) => void;
  onCreated: (publications: Publication[], reminders: Reminder[]) => void;
  refresh: () => void;
}) {
  const api = useApi();
  const [submitter] = useState(() => new Submitter(sendCreate(api, organizationId)));
  // The channels and the time when the draft was sent, kept until API settles
  // it: "Send again" repeats that request, so the form must go on showing it.
  const [submitted, setSubmitted] = useState<{ list: ChannelList; now: Date } | null>(null);
  const { list, now } = submitted ?? { list: latest, now: new Date() };
  const search = useSearchParams();
  const files = useContext(OrganizationArt);
  const [profileId, setProfileId] = useState(search.get("profile") ?? "");
  const profile = list.profiles.find(({ id }) => id === profileId);
  const [draft, setDraft] = useState<Draft>(BLANK);
  const text = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (writing) {
      text.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [writing]);
  // The saved draft being written, as it was opened or last saved.
  const [opened, setOpened] = useState<SavedDraft | null>(null);
  // API refused the open draft, because somebody saved, published or planned it since.
  const [stopped, setStopped] = useState(false);
  // Not among the drafts, it was published or planned.
  const newest = drafts.loaded?.find(({ content_id }) => content_id === opened?.content_id);
  // The draft as it was last saved, opened or cleared.
  const [kept, setKept] = useState(draft);
  const unsaved =
    draft !== kept && [draft.body, ...Object.values(draft.bodies)].some((body) => body.trim());
  const [closing, setClosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const { usable, shown, targets } = draftChannels(list.channels, profile, draft.picked);
  const picked = targets.map(({ id }) => id);
  const named = targets.map((channel) => ({ id: channel.id, name: accountOf(channel) }));
  const places = placesOf(draft);
  const stuck = targets.some((channel) => !usable.includes(channel));
  const blocked = profile
    ? channelsIn(list.channels, profile).filter((channel) => !shown.includes(channel))
    : [];
  const [sending, setSending] = useState(false);
  const busy = submitted !== null || saving;
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function change(changed: Partial<Draft>) {
    setDraft((draft) => ({ ...draft, ...changed }));
    setClosing(false);
    setProblem(null);
    setDone(null);
  }

  /** Puts a saved draft in the form, or clears the form. */
  function open(saved: SavedDraft | null) {
    const next = saved ? openDraft(saved) : BLANK;
    change({});
    setDraft(next);
    setKept(next);
    setOpened(saved);
    setStopped(false);
    // A chosen profile would mark the draft's other channels as outside it.
    setProfileId("");
    if (saved && !writing) {
      if (search.has("draft")) window.history.replaceState(null, "", "?compose");
      else show();
    }
    text.current?.focus();
  }

  const requested = useRef(search.get("draft"));
  const [missingDraft, setMissingDraft] = useState(false);
  useEffect(() => {
    if (!requested.current || !drafts.loaded) return;
    const saved = drafts.loaded.find((d) => d.content_id === requested.current);
    requested.current = null;
    if (!saved) setMissingDraft(true);
    else if (!writing && !unsaved && !opened) open(saved);
  }, [drafts.loaded]);

  /** After a refusal, loads what changed, and stops the form if its draft did. */
  async function checkDraft(code: string) {
    const loaded = await drafts.refresh();
    if (!loaded || !opened || code !== "state_conflict") return;
    setStopped(true);
    refresh();
  }

  async function save() {
    if (saving) return;
    const read = draftRequest(draft, named);
    if ("problem" in read) return setProblem(read.problem);
    setSaving(true);
    setProblem(null);
    setDone(null);
    const sent = await answer(() =>
      opened
        ? api<SavedDraft>(`/v1/orgs/${organizationId}/drafts/${opened.content_id}`, {
            method: "PATCH",
            body: { ...read.request, expected_revision: opened.revision },
          })
        : api<SavedDraft>(`/v1/orgs/${organizationId}/drafts`, {
            method: "POST",
            body: read.request,
          }),
    );
    if (sent.kind === "answered") {
      // API settles two tags that differ only in case. What was typed since stays.
      const saved = { ...draft, tags: { names: sent.value.tags, typed: "" } };
      setOpened(sent.value);
      setKept(saved);
      setDraft((now) => {
        if (now === draft) return saved;
        return now.tags === draft.tags ? { ...now, tags: saved.tags } : now;
      });
      const left =
        !draft.byHand &&
        draft.places.some(
          ({ id, network, account }) =>
            network || account || id in draft.bodies || id in draft.timings,
        );
      setDone(
        `Draft saved${left ? ", without the places under “By hand”, because it is not ticked" : ""}. Nothing goes out until you publish it.`,
      );
      drafts.refresh();
      onSaved(sent.value);
    } else {
      setProblem(
        sent.kind === "unconfirmed" && !opened
          ? `Postwhere did not confirm that the draft was saved. Look for it under Drafts before you save or publish this text again. (${sent.reason})`
          : problemOf(sent),
      );
      await checkDraft(sent.kind === "refused" ? sent.code : "");
    }
    setSaving(false);
  }

  function settle() {
    setSubmitted(null);
    setUnconfirmed(null);
  }

  async function send(request: PublicationRequest) {
    setSending(true);
    setSubmitted({ list, now });
    setProblem(null);
    setDone(null);
    const sent = await submitter.submit(request);
    // An earlier submission is still unanswered, and its own call settles the form.
    if (!sent) return;
    if (sent.kind === "created") {
      settle();
      const next = {
        ...BLANK,
        picked: draft.picked,
        timing: { when: draft.timing.when, local: "" },
        byHand: draft.byHand,
        places: draft.places,
      };
      setDraft(next);
      setKept(next);
      if (opened) {
        setOpened(null);
        drafts.refresh();
      }
      setDone(
        [publicationsCreated(sent.publications, request), remindersCreated(sent.reminders)]
          .filter(Boolean)
          .join(" "),
      );
      onCreated(sent.publications, sent.reminders);
    } else if (sent.kind === "unconfirmed") {
      setUnconfirmed(sent.reason);
    } else {
      setProblem(problemOf(sent));
      // A refused resend leaves the first send unconfirmed, and its notice stays.
      if (!submitter.unconfirmed) {
        if (opened) await checkDraft(sent.code);
        settle();
      }
    }
    setSending(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const read = publicationRequest(draft, named, new Date());
    if ("problem" in read) return setProblem(read.problem);
    send({
      ...read.request,
      ...(opened && {
        draft: { content_id: opened.content_id, expected_revision: opened.revision },
      }),
    });
  }

  function resend() {
    const request = submitter.unconfirmed;
    if (request) send(request);
  }

  function discard() {
    submitter.discard();
    settle();
  }

  return (
    <>
      <form hidden={!writing} onSubmit={submit} className="compose stack">
        <div className="editor-heading">
          <button type="button" className="link" onClick={back} disabled={busy}>
            <Icon name="back" />
            Back to publications
          </button>
          <h1>Post here</h1>
        </div>
        {opened && (
          <div className="row spread tight">
            {closing && unsaved ? (
              <>
                <span className="grow">Close this draft without saving your changes?</span>
                <button type="button" className="ghost" onClick={() => open(null)} disabled={busy}>
                  Yes, close it
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => setClosing(false)}
                  disabled={busy}
                >
                  Keep writing
                </button>
              </>
            ) : (
              <>
                <span className="muted grow">You are writing a saved draft.</span>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => (unsaved ? setClosing(true) : open(null))}
                  disabled={busy}
                >
                  Close draft
                </button>
              </>
            )}
          </div>
        )}
        <div className="split">
          <div className="card stack">
            <fieldset className="stack profiles" disabled={submitted !== null}>
              <legend>Publishing profile</legend>
              {[{ id: "", name }, ...displayProfiles(list.profiles, files)].map(
                ({ id, name: label }) => (
                  <label className="option" key={id}>
                    <Initials name={label} profileId={id} />
                    <span>
                      {label}
                      {!id && <small>All channels</small>}
                    </span>
                    <input
                      type="radio"
                      name="profile"
                      checked={id === (profile?.id ?? "")}
                      onChange={() => {
                        const chosen = list.profiles.find((item) => item.id === id);
                        const inside = channelsIn(list.channels, chosen).map(({ id }) => id);
                        const picked = draft.picked?.filter((id) => inside.includes(id));
                        setProfileId(id);
                        // With nothing written, a profile's only channel stands picked again.
                        change({ picked: picked?.length || draft.body ? picked : null });
                      }}
                    />
                    <Icon name="check" />
                  </label>
                ),
              )}
            </fieldset>
            {!usable.length && (
              <p className="muted">
                {profile
                  ? `No channel in ${profile.name} can publish. `
                  : "No connected channel can publish. "}
                Check{" "}
                <Link href={`/orgs/${organizationId}?settings#channels`}>
                  organization settings
                </Link>{" "}
                to connect an account. You can already write, save a draft, and plan a post to
                publish by hand.
              </p>
            )}
            <p className="muted team-note">Shared with {name}.</p>
            <fieldset disabled={submitted !== null} className="stack">
              <fieldset className="stack destinations">
                <legend>Channels</legend>
                {targets.length < shown.length && shown.length > 1 && (
                  <button
                    type="button"
                    className="link choose-all"
                    onClick={() => change({ picked: shown.map(({ id }) => id) })}
                  >
                    Select all
                  </button>
                )}
                {!shown.length ? (
                  <span className="value">None can publish</span>
                ) : (
                  shown.map((channel) => (
                    <label key={channel.id} className="option">
                      <Network name={PROVIDER[channel.provider]} />
                      <input
                        type="checkbox"
                        checked={picked.includes(channel.id)}
                        onChange={(event) =>
                          change({
                            picked: event.target.checked
                              ? [...picked, channel.id]
                              : picked.filter((id) => id !== channel.id),
                          })
                        }
                      />
                      <span>
                        {PROVIDER[channel.provider]}
                        <small>{channel.handle ?? "the account"}</small>
                      </span>
                      {!usable.includes(channel) && (
                        <span className="error">
                          {" "}
                          {channel.status === "active"
                            ? `No longer in ${profile?.name}.`
                            : STATUS[channel.status]}
                        </span>
                      )}
                    </label>
                  ))
                )}
                {blocked.map((channel) => (
                  <p key={channel.id} className="channel error">
                    {accountOf(channel)}: {STATUS[channel.status]}
                  </p>
                ))}
                <PlaceFields draft={draft} onChange={change} />
              </fieldset>
            </fieldset>
          </div>
          <div className="stack writing-panel">
            <fieldset className="card stack" disabled={submitted !== null}>
              <label>
                Post text
                <textarea
                  ref={text}
                  value={draft.body}
                  required
                  rows={7}
                  placeholder="What would you like to share?"
                  onChange={(event) =>
                    change({
                      body: event.target.value,
                      // The text now belongs to the channel shown, even if nobody picked it.
                      picked,
                    })
                  }
                />
              </label>
              <TagFields value={draft.tags} known={known} onChange={(tags) => change({ tags })} />
              <TimingFields
                timing={draft.timing}
                now={now}
                byHand={!targets.length && places.length > 0}
                onChange={(timing) => change({ timing })}
              />
            </fieldset>
            <fieldset className="stack" disabled={submitted !== null}>
              {(targets.length + places.length > 1 ||
                [...targets, ...places].some(
                  ({ id }) => id in draft.bodies || id in draft.timings,
                )) && (
                <fieldset className="stack tight">
                  <legend>What goes where</legend>
                  <ul className="list">
                    {named.map(({ id, name }) => (
                      <OwnDraft
                        key={id}
                        id={id}
                        name={name}
                        draft={draft}
                        now={now}
                        onChange={change}
                      />
                    ))}
                    {places.map((place) => (
                      <OwnDraft
                        key={place.id}
                        id={place.id}
                        name={placeName(place)}
                        byHand
                        draft={draft}
                        now={now}
                        onChange={change}
                      />
                    ))}
                  </ul>
                </fieldset>
              )}
              <div className="row tight composer-actions">
                <button type="button" className="ghost" onClick={save} disabled={stopped}>
                  Save draft
                </button>
                <button
                  type="submit"
                  disabled={stuck || saving || stopped || !(usable.length || places.length)}
                >
                  {submitLabel(draft, targets, places)} <Icon name="right" />
                </button>
              </div>
              {stuck && (usable.length > 0 || places.length > 0) && (
                <ErrorLine problem="A ticked channel cannot be used now. Untick it to go on without it." />
              )}
            </fieldset>
          </div>
        </div>
        {unconfirmed !== null && (
          <div className="notice" role="alert">
            <p>
              Postwhere did not confirm this, so it may have been created, all of it or none. Send
              it again to finish: if it was not created, it is created now. Nothing is created
              twice.
            </p>
            <p className="muted">{unconfirmed}</p>
            <div className="row">
              <button type="button" onClick={resend} disabled={sending}>
                Send again
              </button>
              <button type="button" className="ghost" onClick={discard} disabled={sending}>
                Discard
              </button>
            </div>
            {!opened && (
              <p className="muted">
                After you discard it, sending this text again can post it twice. Check the list
                first.
              </p>
            )}
          </div>
        )}
        {stopped && (
          <div className="notice" role="alert">
            <p>
              {newest
                ? "This draft has changed since you opened it, so your text cannot be saved over it or published from it."
                : "This draft was already published, or planned for someone to publish by hand. Check the schedule before you use this text again."}
            </p>
            <div className="row">
              {newest && (
                <button type="button" onClick={() => open(newest)}>
                  Replace my text with the latest
                </button>
              )}
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  setOpened(null);
                  setStopped(false);
                  setKept(BLANK);
                  change({});
                }}
              >
                Keep my text as new writing
              </button>
            </div>
          </div>
        )}
        <ErrorLine problem={stopped ? null : problem} />
        {done && (
          <p className="muted">
            {unsaved ? "Draft saved, without what you have typed since." : done}
          </p>
        )}
      </form>
      <div hidden={writing}>
        <div className="heading section-heading">
          <h2 id="drafts">Drafts</h2>
          {missingDraft && <p role="alert">The requested draft is no longer available.</p>}
          {!writing && (opened || unsaved || busy) && (
            <button className="link" type="button" onClick={show}>
              {submitted ? "Return to submission" : "Continue writing"} <Icon name="right" />
            </button>
          )}
          {filter}
        </div>
        <DraftList
          name={name}
          drafts={drafts}
          tag={tag}
          list={latest}
          openId={opened?.content_id}
          unsaved={unsaved}
          busy={busy}
          onOpen={open}
        />
      </div>
    </>
  );
}

function publicationsCreated(publications: Publication[], request: PublicationRequest) {
  if (!publications.length) return "";
  if (publications.length > 1) {
    return `Created ${publications.length} publications. The list shows when each one goes out.`;
  }
  return request.publications[0].planned_at
    ? `Scheduled for ${formatTime(publications[0].planned_at)}.`
    : "Sent to be published now. The list shows when it goes out.";
}

function remindersCreated(reminders: Reminder[]) {
  if (!reminders.length) return "";
  return reminders.length > 1
    ? `Added ${reminders.length} reminders to publish by hand. The list shows when each one is due.`
    : `Added a reminder to publish by hand on ${formatTime(reminders[0].planned_at)}.`;
}

/** Where a person will publish by hand, per 00020 D2. */
function PlaceFields({
  draft: { byHand, places, bodies, timings },
  onChange,
}: {
  draft: Draft;
  onChange: (changed: Partial<Draft>) => void;
}) {
  function name(id: string, changed: { network?: string; account?: string }) {
    onChange({
      places: places.map((place) => (place.id === id ? { ...place, ...changed } : place)),
    });
  }

  function remove(id: string) {
    const { [id]: _body, ...otherBodies } = bodies;
    const { [id]: _timing, ...otherTimings } = timings;
    onChange({
      places: places.filter((place) => place.id !== id),
      bodies: otherBodies,
      timings: otherTimings,
    });
  }

  return (
    <>
      <label className="option">
        <Icon name="write" />
        <input
          type="checkbox"
          checked={byHand}
          onChange={(event) =>
            onChange({
              byHand: event.target.checked,
              places: places.length ? places : withPlace([]),
            })
          }
        />
        <span>
          By hand<small>Manual reminder</small>
        </span>
      </label>
      {byHand && (
        <div className="stack places">
          <p className="muted">
            You publish this yourself. Postwhere sends nothing, and shows it as due until you record
            the post.
          </p>
          {places.map((place) => (
            <div key={place.id} className="row tight">
              <NetworkInput
                value={place.network}
                onChange={(network) => name(place.id, { network })}
              />
              <label className="grow">
                Account
                <input
                  value={place.account}
                  onChange={(event) => name(place.id, { account: event.target.value })}
                />
              </label>
              {places.length > 1 && (
                <button
                  type="button"
                  className="ghost"
                  aria-label={`Remove ${placeName(place)}`}
                  onClick={() => remove(place.id)}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
          <div>
            <button
              type="button"
              className="ghost"
              onClick={() => onChange({ places: withPlace(places) })}
            >
              Add another place
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function TimingFields({
  timing,
  now,
  byHand,
  onChange,
}: {
  timing: Timing;
  now?: Date;
  /** A person publishes it, so nothing goes out. */
  byHand?: boolean;
  onChange: (timing: Timing) => void;
}) {
  const name = useId();
  return (
    <>
      <div className="choices" role="radiogroup" aria-label="When to publish">
        <label>
          <input
            type="radio"
            name={name}
            checked={timing.when === "now"}
            onChange={() => onChange({ ...timing, when: "now" })}
          />
          {byHand ? "Due now" : "Publish now"}
        </label>
        <label>
          <input
            type="radio"
            name={name}
            checked={timing.when === "later"}
            onChange={() => onChange({ ...timing, when: "later" })}
          />
          {byHand ? "Due at a time" : "Schedule for a time"}
        </label>
      </div>
      {timing.when === "later" && (
        <TimeField
          local={timing.local}
          exact={timing.exact}
          now={now}
          verb={byHand ? "Due" : undefined}
          onChange={(local) => onChange({ when: timing.when, local })}
        />
      )}
    </>
  );
}

/** One channel's or place's exact text and time, each shared until the operator changes it. */
function OwnDraft({
  id,
  name,
  byHand,
  draft,
  now,
  onChange,
}: {
  id: string;
  name: string;
  /** A person publishes it. */
  byHand?: boolean;
  draft: Draft;
  now: Date;
  onChange: (changed: Partial<Draft>) => void;
}) {
  const { [id]: body, ...otherBodies } = draft.bodies;
  const { [id]: timing, ...otherTimings } = draft.timings;
  const { when, local, exact } = draft.timing;
  const time = when === "later" ? plannedAt(local, now, exact) : null;
  return (
    <li className="publication">
      <strong>{byHand && name !== "By hand" ? `${name}, by hand` : name}</strong>
      {body === undefined ? (
        <p className={draft.body ? "body" : "muted"}>{draft.body || "No text yet."}</p>
      ) : (
        <textarea
          aria-label={`Text for ${name}`}
          value={body}
          rows={4}
          onChange={(event) => onChange({ bodies: { ...otherBodies, [id]: event.target.value } })}
        />
      )}
      {timing ? (
        <TimingFields
          timing={timing}
          now={now}
          byHand={byHand}
          onChange={(timing) => onChange({ timings: { ...otherTimings, [id]: timing } })}
        />
      ) : (
        <p className="muted">
          {!time
            ? `${byHand ? "Due" : "Goes out"} now.`
            : "plannedAt" in time
              ? `${byHand ? "Due" : "Goes out"} ${formatTime(time.plannedAt)}.`
              : time.problem}
        </p>
      )}
      <div className="row tight">
        <button
          type="button"
          className="ghost"
          onClick={() =>
            onChange({
              bodies: body === undefined ? { ...otherBodies, [id]: draft.body } : otherBodies,
            })
          }
        >
          {body === undefined ? "Change text" : "Use the shared text"}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() =>
            onChange({ timings: timing ? otherTimings : { ...otherTimings, [id]: draft.timing } })
          }
        >
          {timing ? "Use the shared time" : "Change time"}
        </button>
      </div>
    </li>
  );
}

export function PublicationItem({
  organizationId,
  organizationName,
  identity,
  art,
  publication,
  now,
  channel,
  onChanged,
  known,
  onTagged,
}: {
  organizationId: string;
  /** Given where a list holds several organizations. */
  organizationName?: string;
  identity?: { name: string; logo?: Art };
  art?: Art;
  publication: Publication;
  now: Date;
  channel: Channel | undefined;
  onChanged: (publication: Publication | null) => void;
  known?: string[];
  /** Given where its tags can be changed. */
  onTagged?: OnTagged;
}) {
  const api = useApi();
  const account = channel && accountOf(channel);
  const view = describeState(publication, now, account);
  const fix = fixFor(publication.state);
  const [open, setOpen] = useState<Fix | "cancel" | null>(null);
  const [acting, setActing] = useState(false);
  // A form acts on the revision it was opened on, or on its own last save. A
  // refresh can show that save before its answer arrives.
  const [revision, setRevision] = useState(publication.revision);
  const stopped =
    open !== null && open !== "cancel" && !acting && publication.revision !== revision;
  const [problem, setProblem] = useState<string | null>(null);

  /** Closes what is open once API confirms the last step. Null when it did not confirm. */
  async function send(request: ApiRequest, action = "", last = true) {
    setActing(true);
    setProblem(null);
    const sent = await answer(() =>
      api<Publication>(
        `/v1/orgs/${organizationId}/publications/${publication.id}${action}`,
        request,
      ),
    );
    setActing(false);
    if (sent.kind === "answered") {
      if (last) setOpen(null);
      setRevision(sent.value.revision);
      onChanged(sent.value);
      return sent.value;
    }
    setProblem(problemOf(sent));
    onChanged(null);
    return null;
  }

  function approve() {
    // The deadline may have passed since the last render.
    if (approvalTooLate(publication, new Date())) {
      setProblem(TOO_LATE);
      onChanged(null);
    } else {
      send({ method: "POST", body: { expected_revision: publication.revision } }, "/approve");
    }
  }

  async function cancel() {
    await send({ method: "POST" }, "/cancel");
    setOpen(null);
  }

  function show(next: typeof open) {
    setProblem(null);
    setOpen(next);
    setRevision(publication.revision);
  }

  const blocked =
    channel && channel.status !== "active"
      ? publication.state === "scheduled"
        ? `${cannotPublish(channel)} It fails at its planned time unless the account is connected again.`
        : publication.state === "awaiting_approval"
          ? view.approvable
            ? `${cannotPublish(channel)} If approved, it fails unless the account is connected again before it is sent.`
            : cannotPublish(channel)
          : publication.state === "failed"
            ? `${cannotPublish(channel)} Sent again, it fails unless the account is connected first.`
            : null
      : null;
  const form = {
    publication,
    stopped,
    acting,
    send,
    setProblem,
    close: () => show(null),
  };

  return (
    <ScheduleRow
      id={publication.id}
      at={publication.planned_at}
      body={publication.body}
      network={channel && PROVIDER[channel.provider]}
      account={account}
      handle={channel?.handle ?? undefined}
      organizationName={organizationName}
      identity={identity}
      publishedCover={
        publication.state === "published" &&
        identity && (
          <Cover
            {...identity}
            body={publication.body}
            art={art}
            contentId={publication.content_id}
          />
        )
      }
      organizationId={organizationId}
      status={view.label}
      tone={view.tone}
    >
      <ContentTags {...{ organizationId, known, onTagged }} item={publication} />
      {view.detail && <p className="muted">{view.detail}</p>}
      {blocked && <p className="error">{blocked}</p>}
      {(publication.state === "failed" || publication.state === "outcome_unknown") && (
        <Reason organizationId={organizationId} publication={publication} />
      )}
      {publication.state === "published" &&
        publication.remote_url &&
        /^https?:\/\//i.test(publication.remote_url) && (
          <a
            className="primary live-link"
            href={publication.remote_url}
            target="_blank"
            rel="noreferrer"
          >
            View the post <Icon name="right" />
          </a>
        )}
      <p>
        {/* A new tab, so nothing being written on this page is lost. */}
        <a
          href={`/orgs/${organizationId}/activity?publication=${publication.id}`}
          target="_blank"
          rel="noreferrer"
        >
          History
        </a>
      </p>
      {open === "change" && <ChangeForm {...form} />}
      {open === "retry" && <RetryForm {...form} />}
      {open === "settle" && <SettleForm {...form} account={account ?? "the channel's account"} />}
      {open === "cancel" && view.cancellable && (
        <div className="row">
          <span>Cancel this publication? It cannot be resumed.</span>
          <button className="ghost" onClick={cancel} disabled={acting}>
            Yes, cancel it
          </button>
          <button className="ghost" onClick={() => show(null)} disabled={acting}>
            Keep it
          </button>
        </div>
      )}
      {(!open || (open === "cancel" && !view.cancellable)) && (fix || view.cancellable) && (
        <div className="row">
          {view.approvable && (
            <button onClick={approve} disabled={acting}>
              Approve
            </button>
          )}
          {fix && (
            <button className="ghost" onClick={() => show(fix)} disabled={acting}>
              {FIX_LABEL[fix]}
            </button>
          )}
          {view.cancellable && (
            <button className="ghost" onClick={() => show("cancel")} disabled={acting}>
              Cancel publication
            </button>
          )}
        </div>
      )}
      <ErrorLine problem={stopped ? null : problem} />
    </ScheduleRow>
  );
}

const FIX_LABEL: Record<Fix, string> = {
  change: "Change",
  retry: "Send again",
  settle: "Say what happened",
};

interface FixFormProps {
  publication: Publication;
  /** The publication changed since the form was opened. */
  stopped: boolean;
  acting: boolean;
  send: (request: ApiRequest, action?: string, last?: boolean) => Promise<Publication | null>;
  setProblem: (problem: string | null) => void;
  close: () => void;
}

function ChangeForm({ publication, stopped, acting, send, setProblem, close }: FixFormProps) {
  const [touched, setTouched] = useState<{ body?: string; local?: string }>({});

  async function save() {
    const read = editRequest(touched, new Date());
    if ("problem" in read) setProblem(read.problem);
    else if (!read.edit) close();
    else {
      await send({
        method: "PATCH",
        body: { ...read.edit, expected_revision: publication.revision },
      });
    }
  }

  return (
    <FixForm
      label="Change this publication"
      submit="Save"
      {...{ stopped, acting, close }}
      onSubmit={save}
    >
      <label>
        Text
        <textarea
          autoFocus
          value={touched.body ?? publication.body}
          rows={4}
          onChange={(event) => setTouched({ ...touched, body: event.target.value })}
        />
      </label>
      <TimeField
        local={touched.local ?? localTime(publication.planned_at)}
        now={touched.local === undefined || stopped ? undefined : new Date()}
        onChange={(local) => setTouched({ ...touched, local })}
      />
    </FixForm>
  );
}

function RetryForm({ publication, stopped, acting, send, setProblem, close }: FixFormProps) {
  const [body, setBody] = useState(publication.body);
  const [timing, setTiming] = useState<Timing>({ when: "now", local: "" });

  async function sendAgain() {
    const now = new Date();
    const text = editRequest({ body }, now);
    const again = retryRequest(timing, now);
    if ("problem" in text) return setProblem(text.problem);
    if ("problem" in again) return setProblem(again.problem);
    // Saved even when untouched, so each press sends a new revision. An
    // earlier press then cannot take effect as well, whenever it arrives.
    const saved = await send(
      { method: "PATCH", body: { ...text.edit, expected_revision: publication.revision } },
      "",
      false,
    );
    if (!saved) return;
    await send(
      {
        method: "POST",
        body: { ...again.retry, expected_revision: saved.revision },
        headers: { "idempotency-key": newIdempotencyKey() },
      },
      "/retry",
    );
  }

  return (
    <FixForm
      label="Send this publication again"
      submit={submitLabel({ timing, timings: {} }, [])}
      {...{ stopped, acting, close }}
      onSubmit={sendAgain}
    >
      <label>
        Text
        <textarea
          autoFocus
          value={body}
          rows={4}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      <TimingFields timing={timing} now={stopped ? undefined : new Date()} onChange={setTiming} />
    </FixForm>
  );
}

function SettleForm({
  publication,
  account,
  stopped,
  acting,
  send,
  setProblem,
  close,
}: FixFormProps & { account: string }) {
  const name = useId();
  const [found, setFound] = useState<boolean | null>(null);
  const [link, setLink] = useState("");

  async function save() {
    if (found === null) return setProblem("Choose what you found.");
    const read = found ? postAddress(link) : null;
    if (read && "problem" in read) return setProblem(read.problem);
    const body = read ? { outcome: "published", remote_url: read.url } : { outcome: "failed" };
    await send(
      { method: "POST", body: { ...body, expected_revision: publication.revision } },
      "/resolve",
    );
  }

  return (
    <FixForm
      label="Say what happened"
      submit="Save"
      {...{ stopped, acting, close }}
      onSubmit={save}
    >
      <p>Look for the post on {account} first.</p>
      <div className="choices" role="radiogroup" aria-label="What you found">
        <label>
          <input
            autoFocus
            type="radio"
            name={name}
            checked={found === true}
            onChange={() => setFound(true)}
          />
          The post is there
        </label>
        <label>
          <input
            type="radio"
            name={name}
            checked={found === false}
            onChange={() => setFound(false)}
          />
          Nothing was posted
        </label>
      </div>
      {found === true && (
        <label>
          Link to the post
          <input type="url" value={link} onChange={(event) => setLink(event.target.value)} />
          <span>You cannot change it after you save it.</span>
        </label>
      )}
      {found === false && (
        <p>You can then send it again. If the post was there after all, that posts it twice.</p>
      )}
    </FixForm>
  );
}

/** Why the newest attempt failed or left its outcome unknown, per 00002 D19 and D20. */
function Reason({
  organizationId,
  publication,
}: {
  organizationId: string;
  publication: Publication;
}) {
  const api = useApi();
  const [attempt, setAttempt] = useState<PublicationAttempt | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    setProblem(null);
    return api<{ attempts: PublicationAttempt[] }>(
      `/v1/orgs/${organizationId}/publications/${publication.id}/attempts`,
    )
      .then(({ attempts }) => setAttempt(attempts[0] ?? null))
      .catch((caught) =>
        setProblem(
          `The reason could not be loaded: ${caught instanceof Error ? caught.message : String(caught)}`,
        ),
      );
  }, [api, organizationId, publication.id]);

  // A change can come with a new attempt.
  useEffect(() => {
    load();
  }, [load, publication.revision]);

  if (problem) {
    return (
      <p className="error">
        {problem}{" "}
        <button className="link" onClick={load}>
          Try again
        </button>
      </p>
    );
  }
  if (!attempt?.reason) return null;
  if (publication.state === "failed" && attempt.result === "outcome_unknown") {
    return (
      <p className="reason">A member checked the account and confirmed that nothing was posted.</p>
    );
  }
  return (
    <p className="reason">
      {attempt.reason}
      <span className="muted">
        Attempt ended {formatTime(attempt.ended_at ?? attempt.started_at)}.
      </span>
    </p>
  );
}
