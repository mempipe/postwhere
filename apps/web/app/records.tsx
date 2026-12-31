import { useId, useState } from "react";

import { answer } from "./api";
import { useApi } from "./api-client";
import {
  formatTime,
  localTime,
  problemOf,
  recordRequest,
  type ManualRecord,
  type RecordDraft,
} from "./publishing";
import { ContentTags, TagFields, type OnTagged } from "./tags";
import type { WholeList } from "./whole-list";

// The platforms in docs/product.md. Any other name can be typed.
const NETWORKS = [
  "Facebook",
  "Instagram",
  "Mastodon",
  "Reddit",
  "Threads",
  "TikTok",
  "X",
  "YouTube",
];

interface Props {
  organizationId: string;
  records: WholeList<ManualRecord>;
  known: string[];
}

export function NetworkInput({
  value,
  onChange,
  autoFocus,
  required,
}: {
  value: string;
  onChange: (network: string) => void;
  autoFocus?: boolean;
  required?: boolean;
}) {
  const id = useId();
  return (
    <label className="grow">
      Network
      <input
        autoFocus={autoFocus}
        list={id}
        value={value}
        required={required}
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={id}>
        {NETWORKS.map((network) => (
          <option key={network} value={network} />
        ))}
      </datalist>
    </label>
  );
}

/** Records a post somebody made outside Postwhere. */
export function RecordPost({
  organizationId,
  records,
  known,
  onRecorded,
}: Props & { onRecorded: (record: ManualRecord) => void }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  if (!open) {
    return (
      <div className="row tight record">
        <button
          className="ghost"
          onClick={() => {
            setOpen(true);
            setDone(null);
          }}
        >
          Record a post
        </button>
        <span className="muted" role="status">
          {done ?? "Published something yourself? Record it, so nobody posts it again."}
        </span>
      </div>
    );
  }
  return (
    <RecordForm
      organizationId={organizationId}
      initial={{ network: "", account: "", body: "", tags: { names: [], typed: "" } }}
      known={known}
      onRecorded={(record) => {
        setOpen(false);
        setDone(recorded(record));
        records.change((items) => [record, ...items.filter(({ id }) => id !== record.id)]);
        onRecorded(record);
      }}
      onUnconfirmed={records.refresh}
      close={() => setOpen(false)}
    />
  );
}

export function recorded({ published_at }: ManualRecord): string {
  return `Recorded, as live at ${formatTime(published_at)}.`;
}

export function RecordForm({
  organizationId,
  initial,
  known = [],
  reminderId,
  onRecorded,
  onUnconfirmed,
  onEnded,
  close,
}: {
  organizationId: string;
  initial: Pick<RecordDraft, "network" | "account" | "body" | "tags">;
  known?: string[];
  /** The reminder that the post finishes, per 00020 D4. */
  reminderId?: string;
  onRecorded: (record: ManualRecord) => void;
  /** Loads the list that says whether the post was recorded. */
  onUnconfirmed: () => Promise<unknown>;
  /** The reminder was finished or cancelled before this. Loads that list too. */
  onEnded?: () => Promise<unknown>;
  close: () => void;
}) {
  const api = useApi();
  const [draft, setDraft] = useState<RecordDraft>(() => ({
    ...initial,
    local: localTime(new Date().toISOString()),
    link: "",
  }));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    const read = recordRequest(draft, new Date());
    if ("problem" in read) return setProblem(read.problem);
    setSaving(true);
    setProblem(null);
    const sent = await answer(() =>
      api<ManualRecord>(`/v1/orgs/${organizationId}/manual-records`, {
        method: "POST",
        body: { ...read.request, reminder_id: reminderId },
      }),
    );
    // What to say next sends the member to the list.
    if (sent.kind === "unconfirmed") await onUnconfirmed();
    const ended = sent.kind === "refused" && sent.code === "state_conflict";
    if (ended) await onEnded?.();
    setSaving(false);
    if (ended) return;
    if (sent.kind === "answered") return onRecorded(sent.value);
    setProblem(
      sent.kind === "unconfirmed"
        ? reminderId
          ? `Postwhere did not confirm that this was recorded. Try again: a reminder is never recorded twice. (${sent.reason})`
          : `Postwhere did not confirm that this was recorded. Look for it in the list before you record it again. (${sent.reason})`
        : sent.code === "invalid_body"
          ? "Postwhere refused this. By its clock, that time may not have come yet."
          : problemOf(sent),
    );
  }

  const change = (changed: Partial<RecordDraft>) => {
    setDraft({ ...draft, ...changed });
    setProblem(null);
  };
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <form
      className="stack record"
      aria-label="Record a post"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p>Record a post that you published yourself. Postwhere sends nothing.</p>
      <fieldset className="stack" disabled={saving}>
        <NetworkInput
          autoFocus={!reminderId}
          required
          value={draft.network}
          onChange={(network) => change({ network })}
        />
        <label>
          Account that posted it
          <input
            value={draft.account}
            required
            onChange={(event) => change({ account: event.target.value })}
          />
        </label>
        <label>
          What was published
          <textarea
            value={draft.body}
            required
            rows={4}
            onChange={(event) => change({ body: event.target.value })}
          />
        </label>
        <label>
          When it went live, in {zone}
          <input
            type="datetime-local"
            value={draft.local}
            required
            onChange={(event) => change({ local: event.target.value })}
          />
        </label>
        <label>
          Link to the post
          <input
            autoFocus={!!reminderId}
            type="url"
            value={draft.link}
            required
            onChange={(event) => change({ link: event.target.value })}
          />
        </label>
        {draft.tags && (
          <TagFields value={draft.tags} known={known} onChange={(tags) => change({ tags })} />
        )}
      </fieldset>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={saving}>
          Record it
        </button>
        <button type="button" className="ghost" onClick={close} disabled={saving}>
          Close
        </button>
      </div>
    </form>
  );
}

export function RecordItem({
  organizationId,
  record,
  reporter,
  records,
  known,
  onTagged,
}: Props & {
  record: ManualRecord;
  /** Undefined for someone who is not in the member list. */
  reporter: string | undefined;
  onTagged: OnTagged;
}) {
  const api = useApi();
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove() {
    setRemoving(true);
    setProblem(null);
    const sent = await answer(() =>
      api<ManualRecord>(`/v1/orgs/${organizationId}/manual-records/${record.id}`, {
        method: "DELETE",
      }),
    );
    setRemoving(false);
    setConfirming(false);
    if (sent.kind === "answered") {
      records.change((items) => items.filter(({ id }) => id !== record.id));
    } else {
      setProblem(problemOf(sent));
      records.refresh();
    }
  }

  return (
    <li className="publication">
      <div className="head">
        <span className="state reported">Reported by hand</span>
        <span className="muted">
          {formatTime(record.published_at)} · {record.account} on {record.network}
        </span>
      </div>
      <p className="body">{record.body}</p>
      <ContentTags {...{ organizationId, known, onTagged }} item={record} />
      <p className="muted">
        {reporter ?? "Someone not listed under Members"} reported this post. Postwhere did not
        publish it, and has not checked it.
      </p>
      {/^https?:\/\//i.test(record.remote_url) && (
        <a href={record.remote_url} target="_blank" rel="noreferrer">
          View the post
        </a>
      )}
      <div className="row">
        {confirming ? (
          <>
            <span>Remove this record for everyone? The post itself stays where it is.</span>
            <button className="ghost" onClick={remove} disabled={removing}>
              Yes, remove it
            </button>
            <button className="ghost" onClick={() => setConfirming(false)} disabled={removing}>
              Keep it
            </button>
          </>
        ) : (
          <button className="ghost" onClick={() => setConfirming(true)}>
            Remove record
          </button>
        )}
      </div>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
    </li>
  );
}
