-- 00017 D3: the channels, texts and times planned for content that has no
-- publication yet. Content saved without a plan has no row here.
CREATE TABLE pipewhere.draft (
    content_id text PRIMARY KEY REFERENCES pipewhere.content (id),
    later boolean NOT NULL,
    -- Null under `later` until the writer chooses a time.
    planned_at timestamptz,
    CHECK (later OR planned_at IS NULL)
);

-- src/drafts.rs checks that the channels belong to the draft's organization.
-- A null `body` or `later` follows the draft's own.
CREATE TABLE pipewhere.draft_channel (
    content_id text NOT NULL REFERENCES pipewhere.draft (content_id),
    channel_id text NOT NULL REFERENCES pipewhere.channel (id),
    -- False for a channel the writer left out, but had written something for.
    chosen boolean NOT NULL,
    body text,
    later boolean,
    planned_at timestamptz,
    PRIMARY KEY (content_id, channel_id),
    CHECK (later IS TRUE OR planned_at IS NULL)
);
