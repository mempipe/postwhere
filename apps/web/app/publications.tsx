import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";

import { answer, type ApiRequest } from "./api";
import { useApi } from "./api-client";
import { AccessEnds, accountOf, PROVIDER, type Channel } from "./channels";
import { ErrorLine, FixForm, TimeField, TimingFields } from "./forms";
import { follow } from "./here";
import { Leg } from "./leg";
import { useOrganizations } from "./organizations";
import {
  TOO_LATE,
  approvalTooLate,
  describeState,
  editRequest,
  fixFor,
  formatTime,
  localTime,
  newIdempotencyKey,
  plannedAt,
  postAddress,
  problemOf,
  retryRequest,
  submitLabel,
  type Fix,
  type Publication,
  type PublicationAttempt,
  type Timing,
} from "./publishing";
import { useWork } from "./work";

function cannotPublish(channel: Channel) {
  return channel.status === "disconnected"
    ? "Its channel is not connected."
    : `${PROVIDER[channel.provider]} no longer accepts Postwhere's access to its channel.`;
}

/** What one channel got, with what a person can do about it. */
export function PublicationLeg({
  publication,
  beside,
}: {
  publication: Publication;
  /** The ids of every item in its entry. */
  beside: string[];
}) {
  const { organization, schedule, now } = useWork();
  const { showPublication, refresh } = useOrganizations();
  const organizationId = organization.id;
  const channel = schedule?.list.channels.find(({ id }) => id === publication.channel_id);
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
    if (sent.kind === "answered") {
      setRevision(sent.value.revision);
      follow(beside, publication.id);
      if (!last) return sent.value;
      setActing(false);
      setOpen(null);
      showPublication(sent.value);
      refresh();
      return sent.value;
    }
    setActing(false);
    setProblem(problemOf(sent));
    refresh();
    return null;
  }

  function approve() {
    // The deadline may have passed since the last render.
    if (approvalTooLate(publication, new Date())) {
      setProblem(TOO_LATE);
      refresh();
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
    channel,
    stopped,
    acting,
    send,
    setProblem,
    close: () => show(null),
  };

  return (
    <Leg
      network={channel && PROVIDER[channel.provider]}
      account={channel ? (channel.handle ?? "the account") : "A channel that is gone"}
      status={view.label}
      tone={view.tone}
    >
      {view.detail && <p className="muted">{view.detail}</p>}
      {blocked && <p className="error">{blocked}</p>}
      {open !== "change" &&
        open !== "retry" &&
        (publication.state === "scheduled" || view.approvable) && (
          <AccessEnds channel={channel} at={publication.planned_at} />
        )}
      {(publication.state === "failed" || publication.state === "outcome_unknown") && (
        <Reason organizationId={organizationId} publication={publication} />
      )}
      {publication.state === "published" &&
        publication.remote_url &&
        /^https?:\/\//i.test(publication.remote_url) && (
          <a href={publication.remote_url} target="_blank" rel="noreferrer">
            View the post
          </a>
        )}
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
      {!open && (
        <p>
          <Link href={`/orgs/${organizationId}/activity?publication=${publication.id}`}>
            History
          </Link>
        </p>
      )}
    </Leg>
  );
}

const FIX_LABEL: Record<Fix, string> = {
  change: "Change",
  retry: "Send again",
  settle: "Say what happened",
};

interface FixFormProps {
  publication: Publication;
  channel: Channel | undefined;
  /** The publication changed since the form was opened. */
  stopped: boolean;
  acting: boolean;
  send: (request: ApiRequest, action?: string, last?: boolean) => Promise<Publication | null>;
  setProblem: (problem: string | null) => void;
  close: () => void;
}

function ChangeForm({
  publication,
  channel,
  stopped,
  acting,
  send,
  setProblem,
  close,
}: FixFormProps) {
  const [touched, setTouched] = useState<{ body?: string; local?: string }>({});
  const chosen = touched.local ? plannedAt(touched.local, new Date()) : null;
  const planned = chosen && "plannedAt" in chosen ? chosen.plannedAt : publication.planned_at;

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
      <AccessEnds channel={channel} at={planned} />
    </FixForm>
  );
}

function RetryForm({
  publication,
  channel,
  stopped,
  acting,
  send,
  setProblem,
  close,
}: FixFormProps) {
  const [body, setBody] = useState(publication.body);
  const [timing, setTiming] = useState<Timing>({ when: "now", local: "" });
  const chosen = timing.when === "later" ? plannedAt(timing.local, new Date(), timing.exact) : null;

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
      <AccessEnds
        channel={channel}
        at={chosen && "plannedAt" in chosen ? chosen.plannedAt : new Date()}
      />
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
