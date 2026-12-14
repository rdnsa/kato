-- One area per floor, so staff can be given single floors. An area whose toilets span several floors
-- ("Gedung A – Isola Lt. 2–4") becomes one area per floor ("Gedung A – Isola Lt. 2", "Lt. 3", "Lt. 4").
-- Toilets keep their id and QR code; staff keep every floor they covered. Single-floor areas stay as they are.

CREATE TABLE _area_split (old_id TEXT NOT NULL, floor INTEGER NOT NULL, name TEXT NOT NULL, new_id TEXT);

INSERT INTO _area_split (old_id, floor, name)
SELECT a.id, t.floor,
       CASE WHEN instr(a.name, ' Lt.') > 0 THEN substr(a.name, 1, instr(a.name, ' Lt.') - 1) ELSE a.name END || ' Lt. ' || t.floor
FROM areas a JOIN (SELECT DISTINCT area_id, floor FROM toilets) t ON t.area_id = a.id
WHERE (SELECT count(DISTINCT floor) FROM toilets WHERE area_id = a.id) > 1;

-- Reuse an existing area that already has the per-floor name, otherwise create it.
UPDATE _area_split SET new_id = (SELECT id FROM areas WHERE lower(areas.name) = lower(_area_split.name));
UPDATE _area_split SET new_id = lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89AB', 1 + abs(random() % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))
WHERE new_id IS NULL;
INSERT OR IGNORE INTO areas (id, name, created_at)
SELECT new_id, name, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM _area_split;

UPDATE toilets SET area_id = (SELECT new_id FROM _area_split s WHERE s.old_id = toilets.area_id AND s.floor = toilets.floor)
WHERE area_id IN (SELECT old_id FROM _area_split);

INSERT OR IGNORE INTO staff_areas (staff_id, area_id)
SELECT sa.staff_id, s.new_id FROM staff_areas sa JOIN _area_split s ON s.old_id = sa.area_id;

DELETE FROM staff_areas WHERE area_id IN (SELECT old_id FROM _area_split);
DELETE FROM areas WHERE id IN (SELECT old_id FROM _area_split);
DROP TABLE _area_split;
