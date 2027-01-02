import { useId, useState } from "react";

import { answer } from "./api";
import { useApi } from "./api-client";
import { swap, useHere } from "./here";
import { Leg } from "./leg";
import {
  formatTime,
  localTime,
  problemOf,
  recordRequest,
  type ManualRecord,
  type RecordDraft,
} from "./publishing";
import { TagFields } from "./tags";
import { useWork } from "./work";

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

/** Records a post somebody made outside Postwhere, then opens it. */
export function RecordPost({ close }: { close: () => void }) {
  const { organization, records, tags, reveal, say } = useWork();
  const { at } = useHere();
  return (
    <RecordForm
      organizationId={organization.id}
      initial={{ network: "", account: "", body: "", tags: { names: [], typed: "" } }}
      known={tags.loaded ?? []}
      onRecorded={(record) => {
        close();
        say(recorded(record));
        records.change((items) => [record, ...items.filter(({ id }) => id !== record.id)]);
        swap(at({ item: record.id }));
        reveal([record]);
      }}
      onUnconfirmed={records.refresh}
      close={close}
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

export function RecordLeg({ record }: { record: ManualRecord }) {
  const { organization, records, tags, details, say } = useWork();
  const organizationId = organization.id;
  const reporter = details?.members.find(({ userId }) => userId === record.reported_by)?.user.name;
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
      say("Removed the record. The post itself stays where it is.");
      records.change((items) => items.filter(({ id }) => id !== record.id));
      // The last use of a tag can go with it.
      tags.refresh();
    } else {
      setProblem(problemOf(sent));
      records.refresh();
    }
  }

  return (
    <Leg
      network={record.network}
      account={record.account}
      status="Reported by hand"
      tone="reported"
    >
      <p className="muted">
        {reporter ?? (details ? "Someone not listed under Members" : "Somebody")} reported this
        post. Postwhere did not publish it, and has not checked it.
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
    </Leg>
  );
}
