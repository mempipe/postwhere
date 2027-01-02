import Link from "next/link";
import { useContext, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";

import { answer, type Answer } from "./api";
import { useApi } from "./api-client";
import { displayProfiles } from "./artwork";
import {
  AccessEnds,
  accountOf,
  PROVIDER,
  STATUS,
  type Channel,
  type ChannelList,
} from "./channels";
import { entryOf } from "./entries";
import { ErrorLine, TimingFields } from "./forms";
import { swapNow, useHere } from "./here";
import { useOrganizations } from "./organizations";
import {
  channelsIn,
  draftChannels,
  draftRequest,
  formatTime,
  loadPublications,
  openDraft,
  placeName,
  placesOf,
  problemOf,
  publicationRequest,
  sendCreate,
  submitLabel,
  timeOf,
  withPlace,
  type Draft,
  type Publication,
  type PublicationRequest,
  type SavedDraft,
} from "./publishing";
import { NetworkInput } from "./records";
import { TagFields } from "./tags";
import { Icon, Network, OrganizationArt } from "./ui";
import {
  afterAnswer,
  again,
  alreadyWent,
  forProfile,
  isUnsaved,
  needsKeeping,
  startWriting,
  submitting,
  type Unsent,
} from "./unsent";
import { useWork } from "./work";
import { useWriting } from "./writing";

/** Over whatever page the person is on, and mounted while closed, so a send can finish. */
export function Composer() {
  const { search } = useHere();
  const { schedule, failed } = useWork();
  const writing = search.has("compose") || search.has("draft") || search.has("reuse");
  const dialog = useRef<HTMLDialogElement>(null);
  // Before the form's own effect, which cannot focus the text until the dialog is open.
  useLayoutEffect(() => {
    if (writing && !dialog.current?.open) dialog.current?.showModal();
    if (!writing && dialog.current?.open) dialog.current.close();
  }, [writing]);
  const close = () => swapNow({ compose: null, draft: null, reuse: null });
  return (
    <dialog
      ref={dialog}
      className="composer"
      aria-labelledby="composer-heading"
      onClose={() => writing && close()}
    >
      {schedule ? (
        <Compose writing={writing} list={schedule.list} close={close} />
      ) : (
        <header>
          <h1 id="composer-heading">Post here</h1>
          <span className="muted grow">
            {failed ? "Channels could not be loaded. Close this, then refresh." : "Loading…"}
          </span>
          <CloseButton close={close} />
        </header>
      )}
    </dialog>
  );
}

function CloseButton({ close }: { close: () => void }) {
  return (
    <button type="button" className="icon" onClick={close} aria-label="Close">
      <Icon name="close" />
    </button>
  );
}

/** A draft or an earlier text that waits for a yes before it replaces unsent writing. */
interface Waiting {
  what: string;
  next: Unsent;
}

function Compose({
  writing,
  list,
  close,
}: {
  writing: boolean;
  list: ChannelList;
  close: () => void;
}) {
  const api = useApi();
  const { organization, drafts, tags, reveal, reloadAll, entries } = useWork();
  const { changeReminders, showPublication } = useOrganizations();
  const { search } = useHere();
  const { unsent, update, kept, endedElsewhere } = useWriting();
  const { id: organizationId, name } = organization;
  const files = useContext(OrganizationArt);
  const { draft, profileId, opened, sent, stopped } = unsent;
  const profile = list.profiles.find(({ id }) => id === profileId);
  const text = useRef<HTMLTextAreaElement>(null);
  const unsaved = isUnsaved(unsent);
  // What was sent goes on showing with the time it was sent at.
  const now = sent ? new Date(sent.at) : new Date();
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = sent !== null || saving;
  // Not among the drafts, it was published or planned.
  const newest = drafts.loaded?.find(({ content_id }) => content_id === opened?.content_id);
  const conflict = stopped && drafts.loaded !== null;
  const [clearing, setClearing] = useState(false);
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const { usable, shown, targets } = draftChannels(list.channels, profile, draft.picked);
  const picked = targets.map(({ id }) => id);
  const named = targets.map((channel) => ({ id: channel.id, name: accountOf(channel) }));
  const places = placesOf(draft);
  const stuck = targets.some((channel) => !usable.includes(channel));
  const blocked = profile
    ? channelsIn(list.channels, profile).filter((channel) => !shown.includes(channel))
    : [];
  const made = useMadeFrom(unsent.source, writing);
  // Its warning has to come before the person can send.
  const checking = !!unsent.source && !made && targets.length > 0;

  function change(changed: Partial<Draft>) {
    update((unsent) => ({ ...unsent, draft: { ...unsent.draft, ...changed }, refusal: null }));
    setClearing(false);
    setProblem(null);
    setDone(null);
  }

  function chooseProfile(id: string) {
    const chosen = list.profiles.find((item) => item.id === id);
    const inside = channelsIn(list.channels, chosen).map(({ id }) => id);
    update((unsent) => forProfile(unsent, id, inside));
  }

  /** Puts a saved draft, an earlier text or nothing in the form. */
  function start(next: Unsent) {
    update(() => next);
    setClearing(false);
    setWaiting(null);
    setProblem(null);
    setDone(null);
    text.current?.focus();
  }

  function fromDraft(saved: SavedDraft): Unsent {
    return { ...startWriting(openDraft(saved)), opened: saved };
  }

  function offer(next: Waiting) {
    if (unsaved || busy) setWaiting(next);
    else start(next.next);
  }

  useEffect(() => {
    if (!writing) return setWaiting(null);
    // New writing starts for the profile the page was narrowed to.
    const narrowed = search.get("profile") ?? "";
    if (!needsKeeping(unsent) && narrowed !== profileId) chooseProfile(narrowed);
    const end = unsent.draft.body.length;
    text.current?.focus({ preventScroll: true });
    text.current?.setSelectionRange(end, end);
  }, [writing]);

  const draftId = search.get("draft");
  useEffect(() => {
    if (!draftId || !drafts.loaded) return;
    const saved = drafts.loaded.find(({ content_id }) => content_id === draftId);
    swapNow({ draft: null, compose: "" });
    if (!saved) setProblem("That draft is no longer available.");
    else if (draftId !== opened?.content_id) offer({ what: "the draft", next: fromDraft(saved) });
  }, [draftId, drafts.loaded]);

  const reuseId = search.get("reuse");
  useEffect(() => {
    const entry = reuseId && entryOf(entries, reuseId);
    if (!entry) return;
    swapNow({ reuse: null, compose: "" });
    offer({ what: "the earlier text", next: again(entry) });
  }, [reuseId, entries]);

  /** After a refusal, loads what changed, and stops the form if its draft did. */
  async function checkDraft(code: string) {
    const loaded = await drafts.refresh();
    if (!loaded || !opened || code !== "state_conflict") return;
    update((unsent) => ({ ...unsent, stopped: true }));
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
      const now = update((unsent) => ({
        ...unsent,
        opened: sent.value,
        refusal: null,
        base: saved,
        draft:
          unsent.draft === draft
            ? saved
            : unsent.draft.tags === draft.tags
              ? { ...unsent.draft, tags: saved.tags }
              : unsent.draft,
      }));
      const left =
        !draft.byHand &&
        draft.places.some(
          ({ id, network, account }) =>
            network || account || id in draft.bodies || id in draft.timings,
        );
      if (now.key === unsent.key) {
        setDone(
          `Draft saved${left ? ", without the places under “By hand”, because it is not ticked" : ""}. Nothing goes out until you publish it.`,
        );
      }
      drafts.refresh();
      reveal([sent.value]);
    } else {
      const refusal =
        sent.kind === "unconfirmed" && !opened
          ? `Postwhere did not confirm that the draft was saved. Look for it under Drafts before you save or publish this text again. (${sent.reason})`
          : problemOf(sent);
      update((unsent) => ({ ...unsent, refusal }));
      await checkDraft(sent.kind === "refused" ? sent.code : "");
    }
    setSaving(false);
  }

  async function send(request: PublicationRequest) {
    if (sending) return;
    const repeated = sent !== null;
    setSending(true);
    setProblem(null);
    setDone(null);
    // Kept before it is sent, so a reload can still repeat it.
    const pending = update((unsent) => submitting(unsent, request, new Date().toISOString()));
    if (!pending.sent) return setSending(false);
    const answered = await sendCreate(api, organizationId)(pending.key, pending.sent.request);
    setSending(false);
    // By now it can show in another composer than the one that sent it, or in none.
    const showing = document.querySelector(`.composer[open] [data-writing="${pending.key}"]`);
    update((unsent) => afterAnswer(unsent, answered, repeated));
    if (answered.kind === "created") {
      if (opened) drafts.refresh();
      for (const publication of answered.publications) showPublication(publication);
      // A repeated request can answer reminders that are listed already, or have ended.
      if (answered.reminders.length) {
        const { reminders } = answered;
        const ids = reminders.map(({ id }) => id);
        changeReminders((listed) => [
          ...listed.filter(({ id }) => !ids.includes(id)),
          ...reminders.filter(({ state }) => state === "waiting"),
        ]);
      }
      if (!showing) return;
      const made = [...answered.publications, ...answered.reminders];
      reveal(made);
      swapNow({ compose: null, item: null, sent: made[0].content_id });
    } else if (answered.kind === "refused" && !repeated && opened) {
      await checkDraft(answered.code);
    }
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

  const own = (
    channel: Channel | undefined,
    { id, name, byHand = false }: { id: string; name: string; byHand?: boolean },
  ) => (
    <OwnDraft
      key={id}
      channel={channel}
      id={id}
      name={name}
      byHand={byHand}
      draft={draft}
      now={now}
      onChange={change}
    />
  );

  return (
    <form onSubmit={submit} className="compose" data-writing={unsent.key}>
      <header>
        <h1 id="composer-heading">Post here</h1>
        {list.profiles.length ? (
          <label className="for">
            for
            <select
              value={profile?.id ?? ""}
              disabled={sent !== null}
              onChange={(event) => chooseProfile(event.target.value)}
            >
              <option value="">All of {name}</option>
              {displayProfiles(list.profiles, files).map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="muted">in {name}</span>
        )}
        <span className="grow" />
        <CloseButton close={close} />
      </header>
      <div className="composer-body">
        {waiting && (
          <div className="notice" role="alert">
            <p>
              {busy
                ? `${waiting.what[0].toUpperCase()}${waiting.what.slice(1)} cannot open until this writing is settled.`
                : `You have unsent writing here. Replace it with ${waiting.what}?`}
            </p>
            <div className="row tight">
              {!busy && (
                <button type="button" className="ghost" onClick={() => start(waiting.next)}>
                  Yes, replace it
                </button>
              )}
              <button type="button" className="ghost" onClick={() => setWaiting(null)}>
                Keep writing
              </button>
            </div>
          </div>
        )}
        {endedElsewhere && (
          <p className="muted" role="status">
            What was here was sent or cleared in another window.
          </p>
        )}
        {sent && !sending && (
          <div className="notice" role="alert">
            <p>
              <strong>Postwhere did not answer.</strong> This may have been created, all of it or
              none. Send it again to finish. Nothing is created twice.
            </p>
            <div className="row tight">
              <button type="button" onClick={() => send(sent.request)}>
                Send again
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  // Its key may have made a post, so what is sent next needs its own.
                  update((unsent) => ({
                    ...unsent,
                    sent: null,
                    refusal: null,
                    key: startWriting().key,
                  }))
                }
              >
                Change it instead
              </button>
            </div>
            <p className="muted">
              If you change it, sending it can post it twice. Check Schedule first.
            </p>
          </div>
        )}
        {conflict && (
          <div className="notice" role="alert">
            <p>
              {newest
                ? "This draft has changed since you opened it, so your text cannot be saved over it or published from it."
                : "This draft was already published, or planned for someone to publish by hand. Check Schedule before you use this text again."}
            </p>
            <div className="row tight">
              {newest && (
                <button type="button" onClick={() => start(fromDraft(newest))}>
                  Replace my text with the latest
                </button>
              )}
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  update(({ draft, profileId, source }) => ({
                    ...startWriting(undefined, profileId),
                    draft,
                    source,
                  }));
                  setProblem(null);
                }}
              >
                Keep my text as new writing
              </button>
            </div>
          </div>
        )}
        <fieldset disabled={sent !== null} className="destinations">
          <legend>Where does it go?</legend>
          {shown.map((channel) => (
            <label key={channel.id} className="option">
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
              <Network name={PROVIDER[channel.provider]} />
              <span>
                {PROVIDER[channel.provider]}
                <small>{channel.handle ?? "the account"}</small>
                {!usable.includes(channel) && (
                  <small className="error">
                    {channel.status === "active"
                      ? `No longer in ${profile?.name}.`
                      : STATUS[channel.status]}
                  </small>
                )}
              </span>
            </label>
          ))}
          <PlaceFields draft={draft} onChange={change} />
          {targets.length < shown.length && shown.length > 1 && (
            <button
              type="button"
              className="link"
              onClick={() => change({ picked: shown.map(({ id }) => id) })}
            >
              Select all
            </button>
          )}
          {blocked.map((channel) => (
            <p key={channel.id} className="channel error">
              {accountOf(channel)}: {STATUS[channel.status]}
            </p>
          ))}
          {!usable.length && (
            <p className="muted">
              {profile
                ? `No channel in ${profile.name} can publish. `
                : "No connected channel can publish. "}
              <Link href={`/orgs/${organizationId}?settings#channels`}>Connect an account</Link> in
              Settings. You can already write, save a draft, and plan a post to publish by hand.
            </p>
          )}
        </fieldset>
        <div className="split">
          <fieldset className="stack" disabled={sent !== null}>
            <label>
              What you want to say
              <textarea
                ref={text}
                value={draft.body}
                required
                rows={8}
                onChange={(event) =>
                  change({
                    body: event.target.value,
                    // The text now belongs to the channel shown, even if nobody picked it.
                    picked,
                  })
                }
              />
            </label>
            {!kept ? (
              <p className="error" role="alert">
                This browser cannot keep your text. Copy it, or save it as a draft, before you
                reload or close this page.
              </p>
            ) : (
              unsaved && (
                <p className="muted hint">
                  Kept in this browser until you send it, save it as a draft or clear it.
                </p>
              )
            )}
            <TagFields
              value={draft.tags}
              known={tags.loaded ?? []}
              onChange={(tags) => change({ tags })}
            />
          </fieldset>
          <section>
            <h2>What each place gets</h2>
            {targets.length + places.length ? (
              <fieldset disabled={sent !== null}>
                <ul className="previews">
                  {named.map((place, index) => own(targets[index], place))}
                  {places.map((place) =>
                    own(undefined, { id: place.id, name: placeName(place), byHand: true }),
                  )}
                </ul>
              </fieldset>
            ) : (
              <p className="nowhere">Choose where it goes to see what is sent there.</p>
            )}
          </section>
        </div>
      </div>
      <footer>
        {!sent && unsent.source && <Repeats made={made} channels={targets} />}
        <div className="ending">
          {targets.map((channel) => {
            const time = timeOf(draft, channel.id, now);
            return (
              (!time || "plannedAt" in time) && (
                <AccessEnds key={channel.id} channel={channel} at={time?.plannedAt ?? now} />
              )
            );
          })}
        </div>
        {stuck && (
          <ErrorLine problem="A ticked channel cannot be used now. Untick it to go on without it." />
        )}
        <ErrorLine problem={conflict ? null : (problem ?? unsent.refusal)} />
        {done && (
          <p className="muted" role="status">
            {unsaved ? "Draft saved, without what you have typed since." : done}
          </p>
        )}
        {clearing ? (
          <div className="row tight">
            <span className="grow">
              {opened ? "Close this draft without saving your changes?" : "Clear this writing?"}
            </span>
            <button type="button" className="ghost" onClick={() => start(startWriting())}>
              {opened ? "Yes, close it" : "Yes, clear it"}
            </button>
            <button type="button" className="ghost" onClick={() => setClearing(false)}>
              Keep writing
            </button>
          </div>
        ) : (
          <fieldset className="composer-actions" disabled={busy}>
            <div className="row tight">
              <button type="button" className="ghost" onClick={save} disabled={stopped}>
                {opened ? "Save changes" : "Save draft"}
              </button>
              {(opened || unsaved) && (
                <button
                  type="button"
                  className="link"
                  onClick={() => (unsaved ? setClearing(true) : start(startWriting()))}
                >
                  {opened ? "Close draft" : "Clear"}
                </button>
              )}
            </div>
            <TimingFields
              timing={draft.timing}
              now={now}
              byHand={!targets.length && places.length > 0}
              onChange={(timing) => change({ timing })}
            />
            <button
              type="submit"
              disabled={stuck || stopped || checking || !(usable.length || places.length)}
            >
              {sending ? "Sending…" : submitLabel(draft, targets, places)}
            </button>
          </fieldset>
        )}
      </footer>
    </form>
  );
}

const CHECK_MS = 5000;

/** Everything made from an earlier text, as API has it now. Null while it may still answer. */
function useMadeFrom(contentId: string | null, writing: boolean) {
  const api = useApi();
  const { id } = useWork().organization;
  const [made, setMade] = useState<Answer<Publication[]> | null>(null);
  useEffect(() => {
    if (!contentId || !writing) return;
    let current = true;
    setMade(null);
    // Sending waits for this, so a slow answer counts as none until it comes.
    const late = setTimeout(
      () => setMade((made) => made ?? { kind: "unconfirmed", reason: "No answer in time." }),
      CHECK_MS,
    );
    answer(() => loadPublications(api, id, { content_id: contentId })).then((made) => {
      if (current) setMade(made);
    });
    return () => {
      current = false;
      clearTimeout(late);
    };
  }, [api, id, contentId, writing]);
  return made;
}

/** Warns where sending this would repeat the post its text came from. */
function Repeats({ made, channels }: { made: Answer<Publication[]> | null; channels: Channel[] }) {
  if (!channels.length) return null;
  if (!made) return <p className="muted">Checking where this text already went…</p>;
  if (made.kind !== "answered") {
    return (
      <div className="notice" role="alert">
        <p>
          Postwhere could not check where this text already went. Look in Schedule before you send
          it.
        </p>
      </div>
    );
  }
  const went = alreadyWent(
    made.value,
    channels.map(({ id }) => id),
  );
  if (!went.length) return null;
  return (
    <div className="notice" role="status">
      {went.map(({ id, channel_id, state, planned_at }) => {
        const channel = channels.find(({ id }) => id === channel_id)!;
        const when = formatTime(planned_at);
        return (
          <p key={id}>
            The post this text came from{" "}
            {state === "published"
              ? `went to ${accountOf(channel)} on ${when}.`
              : state === "outcome_unknown"
                ? `may be on ${accountOf(channel)}. Nobody has settled that yet.`
                : `is already planned for ${accountOf(channel)} on ${when}.`}{" "}
            Sending this posts there again.
          </p>
        );
      })}
    </div>
  );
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
        <Icon name="write" />
        <span>
          By hand<small>You publish it</small>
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

/** One channel's or place's exact text and time, each shared until the person changes it. */
function OwnDraft({
  channel,
  id,
  name,
  byHand,
  draft,
  now,
  onChange,
}: {
  /** Left out for a place that a person publishes to. */
  channel: Channel | undefined;
  id: string;
  name: string;
  byHand: boolean;
  draft: Draft;
  now: Date;
  onChange: (changed: Partial<Draft>) => void;
}) {
  const { [id]: body, ...otherBodies } = draft.bodies;
  const { [id]: timing, ...otherTimings } = draft.timings;
  const time = timeOf(draft, id, now);
  return (
    <li>
      <div className="identity">
        {channel ? <Network name={PROVIDER[channel.provider]} /> : <Icon name="write" />}
        <strong>{channel ? PROVIDER[channel.provider] : name}</strong>
        <span className="muted">{channel ? (channel.handle ?? "the account") : "by hand"}</span>
      </div>
      {body === undefined ? (
        <p className={draft.body ? "body" : "muted"} dir="auto">
          {draft.body || "No text yet."}
        </p>
      ) : (
        <textarea
          aria-label={`Text for ${name}`}
          value={body}
          rows={4}
          onChange={(event) => onChange({ bodies: { ...otherBodies, [id]: event.target.value } })}
        />
      )}
      {timing && (
        <TimingFields
          timing={timing}
          now={now}
          byHand={byHand}
          onChange={(timing) => onChange({ timings: { ...otherTimings, [id]: timing } })}
        />
      )}
      <div className="preview-foot">
        <span className="muted grow">
          {timing
            ? "At its own time"
            : !time
              ? `${byHand ? "Due" : "Goes out"} now`
              : "plannedAt" in time
                ? `${byHand ? "Due" : "Goes out"} ${formatTime(time.plannedAt)}`
                : time.problem}
        </span>
        <button
          type="button"
          className="link"
          aria-label={`${body === undefined ? "Own text" : "Use the shared text"} for ${name}`}
          onClick={() =>
            onChange({
              bodies: body === undefined ? { ...otherBodies, [id]: draft.body } : otherBodies,
            })
          }
        >
          {body === undefined ? "Own text" : "Use the shared text"}
        </button>
        <button
          type="button"
          className="link"
          aria-label={`${timing ? "Use the shared time" : "Own time"} for ${name}`}
          onClick={() =>
            onChange({ timings: timing ? otherTimings : { ...otherTimings, [id]: draft.timing } })
          }
        >
          {timing ? "Use the shared time" : "Own time"}
        </button>
      </div>
    </li>
  );
}
