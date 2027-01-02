-- 00030 D1: a profile and a page are different accounts to post as, so each is
-- a provider of its own.
ALTER TABLE pipewhere.channel DROP CONSTRAINT channel_provider_check;
ALTER TABLE pipewhere.channel ADD CONSTRAINT channel_provider_check
    CHECK (provider IN ('mastodon', 'threads', 'linkedin_profile', 'linkedin_page'));

-- 00030 D3: a page's authorization holds the sealed token while the person
-- chooses pages.
CREATE TABLE pipewhere.linkedin_authorization (
    id text PRIMARY KEY CHECK (pipewhere.is_typeid(id, 'lauth')),
    organization_id text NOT NULL REFERENCES auth.organization (id),
    provider text NOT NULL CHECK (provider IN ('linkedin_profile', 'linkedin_page')),
    created_at timestamptz NOT NULL DEFAULT now(),
    access_token bytea,
    token_expires_at timestamptz,
    CHECK ((access_token IS NULL) = (token_expires_at IS NULL))
);

-- `author` is the URN that LinkedIn posts as. The token is sealed by
-- src/credentials.rs, per 00004 D5.
CREATE TABLE pipewhere.linkedin_channel (
    channel_id text PRIMARY KEY REFERENCES pipewhere.channel (id),
    author text NOT NULL,
    access_token bytea NOT NULL,
    token_expires_at timestamptz NOT NULL
);
