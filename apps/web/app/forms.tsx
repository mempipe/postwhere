import { useId, type ReactNode } from "react";

import { formatTime, plannedAt, type Timing } from "./publishing";

export function ErrorLine({ problem }: { problem: string | null }) {
  return problem ? (
    <p className="error" role="alert">
      {problem}
    </p>
  ) : null;
}

export function TimeField({
  local,
  exact,
  now,
  verb = "Goes out",
  onChange,
}: {
  local: string;
  exact?: string;
  /** Left out for a time that is not being chosen, so none is worked out. */
  now?: Date;
  verb?: string;
  onChange: (local: string) => void;
}) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const chosen = local && now ? plannedAt(local, now, exact) : null;
  return (
    <label>
      Date and time, in {zone}
      <input
        type="datetime-local"
        value={local}
        onChange={(event) => onChange(event.target.value)}
      />
      {chosen && "plannedAt" in chosen && (
        <span>
          {verb} {formatTime(chosen.plannedAt)}.
        </span>
      )}
    </label>
  );
}

export function FixForm({
  label,
  submit,
  stopped,
  acting,
  onSubmit,
  close,
  children,
}: {
  /** What it acts on changed since the form was opened. */
  stopped: boolean;
  acting: boolean;
  close: () => void;
  label: string;
  submit: string;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <form
      className="stack"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <fieldset className="stack" disabled={acting}>
        {children}
      </fieldset>
      {stopped && (
        <p className="error" role="alert">
          This has changed since you opened this form, so nothing more can be saved here. It is
          shown above as it is now. What you typed stays until you close this form.
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={stopped || acting}>
          {submit}
        </button>
        <button type="button" className="ghost" onClick={close} disabled={acting}>
          Close
        </button>
      </div>
    </form>
  );
}

export function TimingFields({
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
