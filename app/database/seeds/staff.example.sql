-- Cleaning staff and the areas they receive tasks for, from the placement letter
-- "Penempatan Lokasi Kerja PHL dan OB 2026" (same people as the AI-complaint project), for Cloudflare D1.
--
-- Phone numbers are personal data, so they stay out of git:
--   cp database/seeds/staff.example.sql database/seeds/staff.sql   # git-ignored; fill in every phone number
--   npx wrangler d1 execute kato-upi --remote --file database/seeds/staff.sql      (from app/)
-- Run database/seeds/campus.sql first. Safe to re-run: staff are matched by name, their number and areas
-- are replaced with the ones listed. Rows without a number are skipped. Several staff may share a number.
-- Numbers: 0812…, 812… and 62812… all become 62812…; keep them 10-15 digits like the dashboard requires.
--
-- Iqbal and Feri also take Gedung A Lt. 1, which the letter leaves unassigned (decided 2026-12-09).
-- Zidan's title says "Gedung Lab" but his placement is Gedung Sutomo, which is Gedung I (confirmed 2026-12-09).
-- Romulus (technician and grass cutter for the whole campus) is left out: an area would put him in the
-- toilet-task rotation.

CREATE TABLE IF NOT EXISTS _seed_staff (name TEXT NOT NULL, whatsapp TEXT NOT NULL, area TEXT NOT NULL);
DELETE FROM _seed_staff;
INSERT INTO _seed_staff (name, whatsapp, area) VALUES
    ('Muhammad Iqbal Maulana', '', 'Gedung B – Masjid At-Tarbiyah'),
    ('Muhammad Iqbal Maulana', '', 'Gedung A – Isola Lt. 1'),
    ('Feri Agus Sobari', '', 'Gedung B – Masjid At-Tarbiyah'),
    ('Feri Agus Sobari', '', 'Gedung A – Isola Lt. 1'),
    ('Joko Waluyo', '', 'Gedung A – Isola Lt. 2'),
    ('Joko Waluyo', '', 'Gedung A – Isola Lt. 3'),
    ('Joko Waluyo', '', 'Gedung A – Isola Lt. 4'),
    ('Sri', '', 'Gedung C – Gedung Orange Lt. 1'),
    ('Sri', '', 'Gedung C – Gedung Orange Lt. 2'),
    ('Sri', '', 'Gedung C – Gedung Orange Lt. 3'),
    ('Miranda', '', 'Gedung C – Gedung Orange Lt. 1'),
    ('Miranda', '', 'Gedung C – Gedung Orange Lt. 2'),
    ('Miranda', '', 'Gedung C – Gedung Orange Lt. 3'),
    ('Jajang', '', 'Gedung C – Gedung Orange Lt. 4'),
    ('Jajang', '', 'Gedung C – Gedung Orange Lt. 5'),
    ('Rusman', '', 'Gedung G – Gedung Aula'),
    ('Riki Rukmantara', '', 'Gedung G – Gedung Aula'),
    ('Gilang Abdul Aziz', '', 'Gedung H – Gedung Lab'),
    ('Zidan Muhammad S', '', 'Gedung I – Gedung IoT Lt. 1'),
    ('Zidan Muhammad S', '', 'Gedung I – Gedung IoT Lt. 2');

UPDATE _seed_staff SET whatsapp = replace(replace(replace(replace(replace(replace(whatsapp, ' ', ''), '-', ''), '+', ''), '(', ''), ')', ''), '.', '');
UPDATE _seed_staff SET whatsapp = CASE
    WHEN whatsapp LIKE '0%' THEN '62' || substr(whatsapp, 2)
    WHEN whatsapp LIKE '8%' THEN '62' || whatsapp
    ELSE whatsapp END;
DELETE FROM _seed_staff WHERE whatsapp = '';

INSERT INTO staff (id, name, whatsapp, is_active, created_at)
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89AB', 1 + abs(random() % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))), x.name, x.whatsapp, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (SELECT DISTINCT name, whatsapp FROM _seed_staff) x
WHERE NOT EXISTS (SELECT 1 FROM staff s WHERE lower(s.name) = lower(x.name));

UPDATE staff SET whatsapp = (SELECT x.whatsapp FROM _seed_staff x WHERE lower(x.name) = lower(staff.name) LIMIT 1)
WHERE lower(name) IN (SELECT lower(name) FROM _seed_staff);

DELETE FROM staff_areas
WHERE staff_id IN (SELECT id FROM staff WHERE lower(name) IN (SELECT lower(name) FROM _seed_staff));

INSERT OR IGNORE INTO staff_areas (staff_id, area_id)
SELECT s.id, a.id
FROM _seed_staff x
JOIN staff s ON lower(s.name) = lower(x.name)
JOIN areas a ON lower(a.name) = lower(x.area);

-- Rows listed here name an area that does not exist; fix the spelling or run campus.sql first.
SELECT x.name, x.area AS unknown_area FROM _seed_staff x
WHERE NOT EXISTS (SELECT 1 FROM areas a WHERE lower(a.name) = lower(x.area));

DROP TABLE _seed_staff;

SELECT s.name, coalesce(group_concat(a.name, ', '), '-') AS areas
FROM staff s LEFT JOIN staff_areas sa ON sa.staff_id = s.id LEFT JOIN areas a ON a.id = sa.area_id
GROUP BY s.id ORDER BY s.name;
