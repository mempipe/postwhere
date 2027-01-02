import Link from "next/link";
import { useContext, useEffect, useRef, useState, type FormEvent } from "react";

import { answer } from "./api";
import { useApi } from "./api-client";
import { displayProfiles } from "./artwork";
import { accountOf, PROVIDER, STATUS, type ChannelList } from "./channels";
import { ErrorLine, TimingFields } from "./forms";
import { swap, useHere } from "./here";
import { useOrganizations } from "./organizations";
import {
  Submitter,
  channelsIn,
  draftChannels,
  draftRequest,
  formatTime,
  openDraft,
  placeName,
  placesOf,
  plannedAt,
  problemOf,
  publicationRequest,
  sendCreate,
  submitLabel,
  withPlace,
  type Draft,
  type Publication,
  type PublicationRequest,
  type Reminder,
  type SavedDraft,
} from "./publishing";
import { NetworkInput } from "./records";
import { TagFields } from "./tags";
import { Icon, Initials, Network, OrganizationArt } from "./ui";
import { useWork } from "./work";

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

/** Stays mounted while hidden, so writing and an unconfirmed submission survive moving around. */
export function Composer({ writing }: { writing: boolean }) {
  const { schedule } = useWork();
  if (!schedule) return writing && <p className="muted">Loading channels…</p>;
  return <Compose writing={writing} list={schedule.list} />;
}

function Compose({ writing, list: latest }: { writing: boolean; list: ChannelList }) {
  const api = useApi();
  const { organization, drafts, tags, reveal, reloadAll } = useWork();
  const { changeReminders, showPublication } = useOrganizations();
  const { search, at } = useHere();
  const { id: organizationId, name } = organization;
  const known = tags.loaded ?? [];
  const requested = search.get("draft");
  const [submitter] = useState(() => new Submitter(sendCreate(api, organizationId)));
  // The channels and the time when the draft was sent, kept until API settles
  // it: "Send again" repeats that request, so the form must go on showing it.
  const [submitted, setSubmitted] = useState<{ list: ChannelList; now: Date } | null>(null);
  const { list, now } = submitted ?? { list: latest, now: new Date() };
  const files = useContext(OrganizationArt);
  const [profileId, setProfileId] = useState(search.get("profile") ?? "");
  const profile = list.profiles.find(({ id }) => id === profileId);
  const [draft, setDraft] = useState<Draft>(BLANK);
  const text = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!writing) return;
    // Writing starts for the profile the page was narrowed to.
    if (!unsaved && !opened) setProfileId(search.get("profile") ?? "");
    text.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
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
    setAsking(null);
    // A chosen profile would mark the draft's other channels as outside it.
    setProfileId("");
    text.current?.focus();
  }

  const [asking, setAsking] = useState<SavedDraft | null>(null);
  const [missingDraft, setMissingDraft] = useState(false);
  useEffect(() => {
    if (!requested || !drafts.loaded) return;
    const saved = drafts.loaded.find(({ content_id }) => content_id === requested);
    swap(at({ draft: null, compose: "" }), true);
    setMissingDraft(!saved);
    if (!saved || saved.content_id === opened?.content_id) return;
    if (unsaved || busy) setAsking(saved);
    else open(saved);
  }, [requested, drafts.loaded]);

  function back() {
    swap(at({ compose: null, draft: null }), true);
  }

  /** After a refusal, loads what changed, and stops the form if its draft did. */
  async function checkDraft(code: string) {
    const loaded = await drafts.refresh();
    if (!loaded || !opened || code !== "state_conflict") return;
    setStopped(true);
    reloadAll();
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
      reveal([sent.value]);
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
      for (const publication of sent.publications) showPublication(publication);
      reveal([...sent.publications, ...sent.reminders]);
      // A repeated request can answer reminders that are listed already, or have ended.
      if (sent.reminders.length) changeReminders((reminders) => reminders);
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
            Back
          </button>
          <h1>Post here</h1>
        </div>
        {missingDraft && <ErrorLine problem="The requested draft is no longer available." />}
        {asking && (
          <div className="notice" role="alert">
            <p>
              {busy
                ? "Another draft cannot open until this one is settled."
                : "Your current text is not saved. Replace it with the draft you opened?"}
            </p>
            <div className="row">
              <button type="button" className="ghost" onClick={() => open(asking)} disabled={busy}>
                Yes, replace it
              </button>
              <button type="button" className="ghost" onClick={() => setAsking(null)}>
                Keep writing
              </button>
            </div>
          </div>
        )}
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
                After you discard it, sending this text again can post it twice. Check Schedule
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
    </>
  );
}

function publicationsCreated(publications: Publication[], request: PublicationRequest) {
  if (!publications.length) return "";
  if (publications.length > 1) {
    return `Created ${publications.length} publications. Schedule shows when each one goes out.`;
  }
  return request.publications[0].planned_at
    ? `Scheduled for ${formatTime(publications[0].planned_at)}.`
    : "Sent to be published now. Schedule shows when it goes out.";
}

function remindersCreated(reminders: Reminder[]) {
  if (!reminders.length) return "";
  return reminders.length > 1
    ? `Added ${reminders.length} reminders to publish by hand. Schedule shows when each one is due.`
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
