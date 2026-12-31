-- 00021 D1: the names a member labels content with. Everything made from the
-- content reads them here.
ALTER TABLE pipewhere.content ADD COLUMN tags text[] NOT NULL DEFAULT '{}';

-- 00021 D2: a record that finished a reminder shares its content. Any other
-- gets content of its own, whose id takes the record's suffix.
ALTER TABLE pipewhere.manual_record ADD COLUMN content_id text;

UPDATE pipewhere.manual_record SET content_id = reminder.content_id
FROM pipewhere.activity JOIN pipewhere.reminder ON reminder.id = activity.reminder_id
WHERE activity.manual_record_id = manual_record.id;

INSERT INTO pipewhere.content (id, organization_id, body)
SELECT 'cnt' || substr(id, 4), organization_id, body
FROM pipewhere.manual_record WHERE content_id IS NULL;

UPDATE pipewhere.manual_record SET content_id = 'cnt' || substr(id, 4) WHERE content_id IS NULL;

ALTER TABLE pipewhere.manual_record
    ALTER COLUMN content_id SET NOT NULL,
    ADD FOREIGN KEY (content_id) REFERENCES pipewhere.content (id);
