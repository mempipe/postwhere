-- 00017 D4: the first publication of the batch that created this one, so a
-- repeated request finds exactly what its first one created. Null for a
-- publication created alone.
ALTER TABLE pipewhere.publication
    ADD COLUMN batch_id text REFERENCES pipewhere.publication (id);

-- Batches from before this column are found as they were until now: the oldest
-- publication for each channel, among those made from one content. One created
-- alone gets its own id, which nothing reads.
UPDATE pipewhere.publication SET batch_id = oldest.batch_id
FROM (
    SELECT DISTINCT ON (content_id, channel_id)
        id, min(id) OVER (PARTITION BY content_id) AS batch_id
    FROM pipewhere.publication
    ORDER BY content_id, channel_id, id
) AS oldest
WHERE publication.id = oldest.id;
