import type { ReactNode } from "react";

import { formatTime, plannedAt } from "./publishing";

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
