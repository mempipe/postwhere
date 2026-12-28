-- 00024 D1: a published publication names its post by id, address, or both.
ALTER TABLE pipewhere.publication
    DROP CONSTRAINT publication_remote_id_check,
    ADD CONSTRAINT publication_remote_check
        CHECK ((state = 'published') = (remote_id IS NOT NULL OR remote_url IS NOT NULL));
