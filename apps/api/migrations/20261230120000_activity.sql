-- 00010 D3 and D9: one row for each action through API on a publication or a
-- manual record, written in the transaction that made the change. Adding an
-- action means extending this check and Action in src/activity.rs together.
CREATE TABLE pipewhere.activity (
    id text PRIMARY KEY CHECK (pipewhere.is_typeid(id, 'act')),
    organization_id text NOT NULL REFERENCES auth.organization (id),
    publication_id text REFERENCES pipewhere.publication (id),
    -- No reference, because the row outlives a removed record.
    manual_record_id text CHECK (pipewhere.is_typeid(manual_record_id, 'rec')),
    action text NOT NULL CHECK (action IN (
        'create', 'edit', 'cancel', 'approve', 'retry', 'resolve', 'remove'
    )),
    -- A user's or an API key's id. Neither has a reference, per 00001 D2.
    actor_id text NOT NULL,
    -- now() would be when the transaction began, before any wait for the row.
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL,
    CONSTRAINT activity_subject_check CHECK (num_nonnulls(publication_id, manual_record_id) = 1)
);

REVOKE UPDATE, DELETE, TRUNCATE ON pipewhere.activity FROM CURRENT_USER;
