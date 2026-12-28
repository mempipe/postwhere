-- 00019 D1: a member's report of a post made outside Postwhere. It has no
-- channel, state or attempt, so nothing here can be sent.
CREATE TABLE pipewhere.manual_record (
    id text PRIMARY KEY CHECK (pipewhere.is_typeid(id, 'rec')),
    organization_id text NOT NULL REFERENCES auth.organization (id),
    network text NOT NULL,
    account text NOT NULL,
    body text NOT NULL,
    published_at timestamptz NOT NULL,
    remote_url text NOT NULL,
    -- A user's id. API's role may reference only organizations in auth, per
    -- 00001 D2.
    reported_by text NOT NULL
);
