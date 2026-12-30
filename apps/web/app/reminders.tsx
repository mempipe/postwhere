import Link from "next/link";
import { useState } from "react";

import { answer, type ApiRequest } from "./api";
import { useApi } from "./api-client";
import { ErrorLine, FixForm, TimeField } from "./forms";
import {
  formatTime,
  isDue,
  localTime,
  placeName,
  problemOf,
  reminderEdit,
  type Reminder,
  type ReminderEdit,
} from "./publishing";
import { NetworkInput, RecordForm, recorded } from "./records";
import { ContentTags, type OnTagged } from "./tags";

interface Props {
  organizationId: string;
  reminder: Reminder;
  /** Shows a change API confirmed, then loads the reminders again. */
  change: (update: (reminders: Reminder[]) => Reminder[]) => void;
  /** Says what happened where it stays, because an ended reminder's card goes. */
  say: (said: string | null) => void;
}

/** A post that a person still has to publish by hand, per 00020 D6. */
export function ReminderItem({
  organizationId,
  organizationName,
  reminder,
  change,
  say,
  loadRecords,
  known,
  onTagged,
}: Props & {
  /** Given where a list holds several organizations. */
  organizationName?: string;
  /** Given where the organization's records are listed too. */
  loadRecords?: () => Promise<unknown>;
  known?: string[];
  /** Given where its tags can be changed. */
  onTagged?: OnTagged;
}) {
  const api = useApi();
  const [open, setOpen] = useState<"record" | "change" | "cancel" | null>(null);
  const [acting, setActing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const due = isDue(reminder, new Date());
  const list = organizationName ? `${organizationName}'s own list` : "the list below";
  const without = (reminders: Reminder[]) => reminders.filter(({ id }) => id !== reminder.id);

  function show(next: typeof open) {
    setProblem(null);
    setCopied(null);
    say(null);
    setOpen(next);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(reminder.body);
      setCopied("Copied.");
    } catch {
      setCopied("Your browser did not allow copying. Select the text above instead.");
    }
  }

  async function send(request: ApiRequest, action = "") {
    setActing(true);
    setProblem(null);
    const sent = await answer(() =>
      api<Reminder>(`/v1/orgs/${organizationId}/reminders/${reminder.id}${action}`, request),
    );
    setActing(false);
    if (sent.kind === "answered") {
      setOpen(null);
      const { value } = sent;
      change((reminders) =>
        value.state === "waiting"
          ? reminders.map((other) => (other.id === value.id ? value : other))
          : without(reminders),
      );
      if (value.state === "cancelled") say(`Cancelled the reminder for ${placeName(value)}.`);
    } else {
      if (sent.kind === "refused" && sent.code === "state_conflict") {
        say(
          `The reminder for ${placeName(reminder)} was already changed, finished or cancelled, so nothing was saved. The organization's activity page says who did it.`,
        );
      } else {
        setProblem(problemOf(sent));
      }
      change((reminders) => reminders);
    }
  }

  return (
    <li className="publication">
      <div className="head">
        <span className={`state ${due ? "unknown" : "reported"}`}>
          {due ? "Due: publish by hand" : "Publish by hand"}
        </span>
        <span className="muted">
          {formatTime(reminder.planned_at)} · {placeName(reminder)}
          {organizationName && (
            <>
              {" · "}
              <Link href={`/orgs/${organizationId}`}>{organizationName}</Link>
            </>
          )}
        </span>
      </div>
      <p className="body">{reminder.body}</p>
      <ContentTags {...{ organizationId, known, onTagged }} item={reminder} />
      {open !== "record" && (
        <p className="muted">
          Postwhere does not send this. Publish it yourself, then record the post here.
        </p>
      )}
      {open === "record" && (
        <RecordForm
          organizationId={organizationId}
          initial={{
            network: reminder.network,
            account: reminder.account,
            body: reminder.body,
          }}
          reminderId={reminder.id}
          onRecorded={(record) => {
            change(without);
            say(recorded(record));
            loadRecords?.();
          }}
          onUnconfirmed={async () => {
            await loadRecords?.();
            say(
              `Postwhere did not confirm that the post was recorded. If its reminder is gone, look for the post in ${list}, and use “Record a post” there if it is missing.`,
            );
            change((reminders) => reminders);
          }}
          onEnded={async () => {
            await loadRecords?.();
            say(
              `That reminder was already finished or cancelled, so nothing was recorded. If your post is not in ${list}, use “Record a post” there.`,
            );
            change(without);
          }}
          close={() => show(null)}
        />
      )}
      {open === "change" && (
        <ChangeForm
          reminder={reminder}
          acting={acting}
          send={send}
          setProblem={setProblem}
          close={() => show(null)}
        />
      )}
      {open === "cancel" && (
        <div className="row">
          <span>Cancel this reminder? It goes from the list and cannot be resumed.</span>
          <button
            className="ghost"
            onClick={() => send({ method: "POST" }, "/cancel")}
            disabled={acting}
          >
            Yes, cancel it
          </button>
          <button className="ghost" onClick={() => show(null)} disabled={acting}>
            Keep it
          </button>
        </div>
      )}
      {!open && (
        <div className="row">
          <button className={due ? undefined : "ghost"} onClick={() => show("record")}>
            Record the post
          </button>
          <button className="ghost" onClick={copy}>
            Copy text
          </button>
          <button className="ghost" onClick={() => show("change")}>
            Change
          </button>
          <button className="ghost" onClick={() => show("cancel")}>
            Cancel reminder
          </button>
        </div>
      )}
      <p className="muted" role="status">
        {copied}
      </p>
      <ErrorLine problem={problem} />
    </li>
  );
}

function ChangeForm({
  reminder,
  acting,
  send,
  setProblem,
  close,
}: {
  reminder: Reminder;
  acting: boolean;
  send: (request: ApiRequest) => Promise<void>;
  setProblem: (problem: string | null) => void;
  close: () => void;
}) {
  // The form acts on the revision it was opened on.
  const [revision] = useState(reminder.revision);
  const stopped = !acting && reminder.revision !== revision;
  const [touched, setTouched] = useState<ReminderEdit>({});

  function save() {
    const read = reminderEdit(touched, new Date());
    if ("problem" in read) setProblem(read.problem);
    else if (!read.edit) close();
    else send({ method: "PATCH", body: { ...read.edit, expected_revision: revision } });
  }

  return (
    <FixForm
      label="Change this reminder"
      submit="Save"
      {...{ stopped, acting, close }}
      onSubmit={save}
    >
      <NetworkInput
        autoFocus
        value={touched.network ?? reminder.network}
        onChange={(network) => setTouched({ ...touched, network })}
      />
      <label>
        Account
        <input
          value={touched.account ?? reminder.account}
          onChange={(event) => setTouched({ ...touched, account: event.target.value })}
        />
      </label>
      <label>
        Text
        <textarea
          value={touched.body ?? reminder.body}
          rows={4}
          onChange={(event) => setTouched({ ...touched, body: event.target.value })}
        />
      </label>
      <TimeField
        local={touched.local ?? localTime(reminder.planned_at)}
        now={touched.local === undefined || stopped ? undefined : new Date()}
        verb="Due"
        onChange={(local) => setTouched({ ...touched, local })}
      />
    </FixForm>
  );
}
