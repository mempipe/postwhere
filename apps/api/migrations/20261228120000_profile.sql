-- 00016 D2: named groups of an organization's channels. src/profiles.rs checks
-- that a profile's channels belong to its organization. A channel never moves
-- to another one.
CREATE TABLE pipewhere.profile (
    id text PRIMARY KEY CHECK (pipewhere.is_typeid(id, 'prof')),
    organization_id text NOT NULL REFERENCES auth.organization (id),
    name text NOT NULL
);

CREATE TABLE pipewhere.profile_channel (
    profile_id text NOT NULL REFERENCES pipewhere.profile (id) ON DELETE CASCADE,
    channel_id text NOT NULL REFERENCES pipewhere.channel (id),
    PRIMARY KEY (profile_id, channel_id)
);
