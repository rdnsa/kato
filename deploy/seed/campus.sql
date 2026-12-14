-- Areas and the 46 toilets of UPI Kampus Tasikmalaya (campus inventory, December 2026), for Cloudflare D1.
--
-- Safe to re-run: existing areas and toilets are left untouched, so printed QR codes keep working.
-- Toilets are labelled "WC 1", "WC 2" per floor and kind; rename them to their real position in
-- Manajemen > Toilet & QR. Run it after the migrations:
--   npx wrangler d1 execute kato-upi --remote --file ../deploy/seed/campus.sql      (from frontend/)
--
-- Building letters match the placement letter used by the AI-complaint project:
-- A Ki Hajar Dewantara (Isola), B Masjid At-Tarbiyah, C Dewi Sartika (Orange), G RA Kartini (Aula),
-- H Mohamad Yamin (Lab), I Dr. Sutomo (IoT). One area per floor, so staff can be given single floors.
-- Ids are random v4 UUIDs; QR tokens are 192 random bits in hex.

INSERT OR IGNORE INTO areas (id, name, created_at)
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89AB', 1 + abs(random() % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))), column1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (VALUES
    ('Gedung A – Isola Lt. 1'),
    ('Gedung A – Isola Lt. 2'),
    ('Gedung A – Isola Lt. 3'),
    ('Gedung A – Isola Lt. 4'),
    ('Gedung B – Masjid At-Tarbiyah'),
    ('Gedung C – Gedung Orange Lt. 1'),
    ('Gedung C – Gedung Orange Lt. 2'),
    ('Gedung C – Gedung Orange Lt. 3'),
    ('Gedung C – Gedung Orange Lt. 4'),
    ('Gedung C – Gedung Orange Lt. 5'),
    ('Gedung G – Gedung Aula'),
    ('Gedung H – Gedung Lab'),
    ('Gedung I – Gedung IoT Lt. 1'),
    ('Gedung I – Gedung IoT Lt. 2')
);

WITH RECURSIVE spec(area, building, floor, kind, n) AS (VALUES
    ('Gedung B – Masjid At-Tarbiyah',    'Gedung B – Masjid At-Tarbiyah', 1, 'male', 1),
    ('Gedung B – Masjid At-Tarbiyah',    'Gedung B – Masjid At-Tarbiyah', 1, 'female', 1),

    ('Gedung A – Isola Lt. 1',           'Gedung A – Isola', 1, 'male', 2),
    ('Gedung A – Isola Lt. 1',           'Gedung A – Isola', 1, 'female', 2),
    ('Gedung A – Isola Lt. 1',           'Gedung A – Isola', 1, 'guest', 1),
    ('Gedung A – Isola Lt. 2',             'Gedung A – Isola', 2, 'male', 2),
    ('Gedung A – Isola Lt. 2',             'Gedung A – Isola', 2, 'female', 2),
    ('Gedung A – Isola Lt. 3',             'Gedung A – Isola', 3, 'male', 1),
    ('Gedung A – Isola Lt. 3',             'Gedung A – Isola', 3, 'female', 1),
    ('Gedung A – Isola Lt. 4',             'Gedung A – Isola', 4, 'unisex', 1),

    ('Gedung C – Gedung Orange Lt. 1',     'Gedung C – Gedung Orange', 1, 'male', 2),
    ('Gedung C – Gedung Orange Lt. 1',     'Gedung C – Gedung Orange', 1, 'female', 2),
    ('Gedung C – Gedung Orange Lt. 1',     'Gedung C – Gedung Orange', 1, 'accessible', 1),
    ('Gedung C – Gedung Orange Lt. 2',     'Gedung C – Gedung Orange', 2, 'male', 2),
    ('Gedung C – Gedung Orange Lt. 2',     'Gedung C – Gedung Orange', 2, 'female', 2),
    ('Gedung C – Gedung Orange Lt. 2',     'Gedung C – Gedung Orange', 2, 'accessible', 1),
    ('Gedung C – Gedung Orange Lt. 3',     'Gedung C – Gedung Orange', 3, 'male', 2),
    ('Gedung C – Gedung Orange Lt. 3',     'Gedung C – Gedung Orange', 3, 'female', 2),
    ('Gedung C – Gedung Orange Lt. 3',     'Gedung C – Gedung Orange', 3, 'accessible', 1),
    ('Gedung C – Gedung Orange Lt. 4',     'Gedung C – Gedung Orange', 4, 'male', 2),
    ('Gedung C – Gedung Orange Lt. 4',     'Gedung C – Gedung Orange', 4, 'female', 2),
    ('Gedung C – Gedung Orange Lt. 4',     'Gedung C – Gedung Orange', 4, 'accessible', 1),
    ('Gedung C – Gedung Orange Lt. 5',     'Gedung C – Gedung Orange', 5, 'male', 2),
    ('Gedung C – Gedung Orange Lt. 5',     'Gedung C – Gedung Orange', 5, 'female', 2),

    ('Gedung I – Gedung IoT Lt. 1',             'Gedung I – Gedung IoT', 1, 'male', 1),
    ('Gedung I – Gedung IoT Lt. 1',             'Gedung I – Gedung IoT', 1, 'female', 1),
    ('Gedung I – Gedung IoT Lt. 2',             'Gedung I – Gedung IoT', 2, 'male', 1),
    ('Gedung I – Gedung IoT Lt. 2',             'Gedung I – Gedung IoT', 2, 'female', 1),

    ('Gedung G – Gedung Aula',           'Gedung G – Gedung Aula', 1, 'male', 1),
    ('Gedung G – Gedung Aula',           'Gedung G – Gedung Aula', 1, 'female', 1),

    ('Gedung H – Gedung Lab',            'Gedung H – Gedung Lab', 1, 'male', 1),
    ('Gedung H – Gedung Lab',            'Gedung H – Gedung Lab', 1, 'female', 1)
),
numbered(area, building, floor, kind, i, n) AS (
    SELECT area, building, floor, kind, 1, n FROM spec
    UNION ALL
    SELECT area, building, floor, kind, i + 1, n FROM numbered WHERE i < n
)
INSERT OR IGNORE INTO toilets (id, area_id, building, floor, kind, label, qr_token, is_active, created_at)
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89AB', 1 + abs(random() % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))), a.id, s.building, s.floor, s.kind, 'WC ' || s.i, lower(hex(randomblob(24))), 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM numbered s
JOIN areas a ON lower(a.name) = lower(s.area);

SELECT building, kind, count(*) AS toilets
FROM toilets
WHERE building LIKE 'Gedung _ – %' AND is_active = 1
GROUP BY building, kind
ORDER BY building, kind;
