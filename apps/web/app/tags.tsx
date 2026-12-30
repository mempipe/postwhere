import { useId, useRef, useState } from "react";

import { answer } from "./api";
import { useApi } from "./api-client";
import { ErrorLine } from "./forms";
import { problemOf, tagChange, tagsOf, type Tagging } from "./publishing";

export function TagFields({
  value: { names, typed },
  known,
  autoFocus,
  onChange,
}: {
  value: Tagging;
  /** The organization's tags, to choose from. */
  known: string[];
  autoFocus?: boolean;
  onChange: (tagging: Tagging) => void;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  // The button pressed goes or turns off, so the keyboard would lose its place.
  function change(tagging: Tagging) {
    onChange(tagging);
    field.current?.focus();
  }
  const add = () => change({ names: tagsOf({ names, typed }), typed: "" });
  return (
    <div className="stack tight">
      <div className="row tight add">
        <label className="grow">
          Tags
          <input
            ref={field}
            autoFocus={autoFocus}
            list={id}
            value={typed}
            placeholder="Such as Tutorial"
            onChange={(event) => {
              const typed = event.target.value;
              onChange(
                typed.includes(",")
                  ? { names: tagsOf({ names, typed }), typed: "" }
                  : { names, typed },
              );
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              // Enter would otherwise send the whole form.
              event.preventDefault();
              add();
            }}
          />
          <datalist id={id}>
            {known
              .filter((tag) => !names.includes(tag))
              .map((tag) => (
                <option key={tag} value={tag} />
              ))}
          </datalist>
        </label>
        <button type="button" className="ghost" onClick={add} disabled={!typed.trim()}>
          Add tag
        </button>
      </div>
      {names.length > 0 && (
        <div className="tags">
          {names.map((tag) => (
            <button
              key={tag}
              type="button"
              className="tag"
              aria-label={`Remove the tag ${tag}`}
              onClick={() => change({ names: names.filter((name) => name !== tag), typed })}
            >
              {tag} ×
            </button>
          ))}
        </div>
      )}
      <span className="muted hint">Only for finding it here. Never part of the post.</span>
    </div>
  );
}

export function TagNames({ tags }: { tags: string[] }) {
  return tags.length ? (
    <span className="tags">
      <span className="muted">Tags:</span>
      {tags.map((tag) => (
        <span key={tag} className="tag">
          {tag}
        </span>
      ))}
    </span>
  ) : null;
}

/** Shows a card's new tags, on every card made from the same content. */
export type OnTagged = (contentId: string, tags: string[]) => void;

/** A card's tags, and a form that changes them where `onTagged` is given. */
export function ContentTags({
  organizationId,
  item: { content_id, tags },
  known = [],
  onTagged,
}: {
  organizationId: string;
  item: { content_id: string; tags: string[] };
  known?: string[];
  onTagged?: OnTagged;
}) {
  const api = useApi();
  const [open, setOpen] = useState<{ before: string[]; now: Tagging } | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    const change = open && tagChange(open.before, open.now);
    setProblem(null);
    if (!change) return setOpen(null);
    setSaving(true);
    const sent = await answer(() =>
      api<{ tags: string[] }>(`/v1/orgs/${organizationId}/contents/${content_id}/tags`, {
        method: "PATCH",
        body: change,
      }),
    );
    setSaving(false);
    if (sent.kind !== "answered") return setProblem(problemOf(sent));
    setOpen(null);
    onTagged?.(content_id, sent.value.tags);
  }

  if (!open) {
    if (!onTagged) return <TagNames tags={tags} />;
    return (
      <div className="tags">
        <TagNames tags={tags} />
        <button
          className="link"
          onClick={() => setOpen({ before: tags, now: { names: tags, typed: "" } })}
        >
          {tags.length ? "Change tags" : "Add tags"}
        </button>
      </div>
    );
  }
  return (
    <form
      className="stack"
      aria-label="Change tags"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <fieldset className="stack tight" disabled={saving}>
        <TagFields
          autoFocus
          known={known}
          value={open.now}
          onChange={(now) => setOpen({ ...open, now })}
        />
        <span className="muted hint">Every post made from the same writing shares its tags.</span>
      </fieldset>
      <div className="row tight">
        <button type="submit" disabled={saving}>
          Save tags
        </button>
        <button
          type="button"
          className="ghost"
          disabled={saving}
          onClick={() => {
            setOpen(null);
            setProblem(null);
          }}
        >
          Close
        </button>
      </div>
      <ErrorLine problem={problem} />
    </form>
  );
}

/** Narrows what a page lists to one tag. Shows nothing until a tag is in use. */
export function TagFilter({
  known,
  tag,
  onChoose,
}: {
  known: string[];
  /** Empty for every tag. */
  tag: string;
  onChoose: (tag: string) => void;
}) {
  if (!known.length && !tag) return null;
  // Its last use can go while it is chosen.
  const gone = tag && !known.includes(tag);
  return (
    <label className="filter">
      Show only what is tagged
      <select value={tag} onChange={(event) => onChoose(event.target.value)}>
        <option value="">Everything, tagged or not</option>
        {[...known, ...(gone ? [tag] : [])].map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
