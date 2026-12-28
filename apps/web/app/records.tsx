import { useState } from "react";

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
}

/** Records a post somebody made outside Postwhere. */
export function RecordPost({ organizationId, records }: Props) {
  const api = useApi();
  const [draft, setDraft] = useState<RecordDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function show(next: RecordDraft | null) {
    setDraft(next);
    setProblem(null);
    setDone(null);
  }

  async function save(draft: RecordDraft) {
    const read = recordRequest(draft, new Date());
    if ("problem" in read) return setProblem(read.problem);
    setSaving(true);
    setProblem(null);
    const sent = await answer(() =>
      api<ManualRecord>(`/v1/orgs/${organizationId}/manual-records`, {
        method: "POST",
        body: read.request,
      }),
    );
    // What to say next sends the member to the list.
    if (sent.kind === "unconfirmed") await records.refresh();
    setSaving(false);
    if (sent.kind === "answered") {
      const { value } = sent;
      setDraft(null);
      setDone(`Recorded, as live at ${formatTime(value.published_at)}.`);
      records.change((items) => [value, ...items.filter(({ id }) => id !== value.id)]);
    } else {
      setProblem(
        sent.kind === "unconfirmed"
          ? `Postwhere did not confirm that this was recorded. Look for it in the list before you record it again. (${sent.reason})`
          : sent.code === "invalid_body"
            ? "Postwhere refused this. By its clock, that time may not have come yet."
            : problemOf(sent),
      );
    }
  }

  if (!draft) {
    return (
      <div className="row tight record">
        <button
          className="ghost"
          onClick={() =>
            show({
              network: "",
              account: "",
              body: "",
              local: localTime(new Date().toISOString()),
              link: "",
            })
          }
        >
          Record a post
        </button>
        <span className="muted" role="status">
          {done ?? "Published something yourself? Record it, so nobody posts it again."}
        </span>
      </div>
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
        save(draft);
      }}
    >
      <p>Record a post that you published yourself. Postwhere sends nothing.</p>
      <fieldset className="stack" disabled={saving}>
        <label>
          Network
          <input
            autoFocus
            list="networks"
            value={draft.network}
            required
            onChange={(event) => change({ network: event.target.value })}
          />
          <datalist id="networks">
            {NETWORKS.map((network) => (
              <option key={network} value={network} />
            ))}
          </datalist>
        </label>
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
            type="url"
            value={draft.link}
            required
            onChange={(event) => change({ link: event.target.value })}
          />
        </label>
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
        <button type="button" className="ghost" onClick={() => show(null)} disabled={saving}>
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
}: Props & {
  record: ManualRecord;
  /** Undefined for someone who is not in the member list. */
  reporter: string | undefined;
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
