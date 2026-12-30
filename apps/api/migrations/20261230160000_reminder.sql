-- 00020 D1: a post that a person plans to publish outside Postwhere. It has no
-- channel or attempt, so nothing here can be sent. Adding a state means
-- extending this check and ReminderState in src/reminders.rs together.
CREATE TABLE pipewhere.reminder (
    id text PRIMARY KEY CHECK (pipewhere.is_typeid(id, 'rem')),
    organization_id text NOT NULL REFERENCES auth.organization (id),
    content_id text NOT NULL REFERENCES pipewhere.content (id),
    network text NOT NULL,
    account text NOT NULL,
    body text NOT NULL,
    planned_at timestamptz NOT NULL,
    state text NOT NULL CHECK (state IN ('waiting', 'done', 'cancelled'))
);

-- 00020 D3: the places a draft is planned to be published by hand. Either name
-- may be blank. A null `body` or `later` follows the draft's own.
CREATE TABLE pipewhere.draft_reminder (
    content_id text NOT NULL REFERENCES pipewhere.draft (content_id),
    position integer NOT NULL,
    network text NOT NULL,
    account text NOT NULL,
    body text,
    later boolean,
    planned_at timestamptz,
    PRIMARY KEY (content_id, position),
    CHECK (later IS TRUE OR planned_at IS NULL)
);

-- 00020 D2: a request that made no publication holds its first reminder.
ALTER TABLE pipewhere.idempotency_key
    ALTER COLUMN publication_id DROP NOT NULL,
    ADD COLUMN reminder_id text REFERENCES pipewhere.reminder (id) DEFERRABLE INITIALLY DEFERRED,
    ADD CONSTRAINT idempotency_key_subject_check
        CHECK (num_nonnulls(publication_id, reminder_id) = 1);

-- 00020 D7: a record made from a reminder names both.
ALTER TABLE pipewhere.activity
    ADD COLUMN reminder_id text REFERENCES pipewhere.reminder (id),
    DROP CONSTRAINT activity_subject_check,
    ADD CONSTRAINT activity_subject_check CHECK (
        (publication_id IS NULL) = (num_nonnulls(manual_record_id, reminder_id) > 0)
    );
