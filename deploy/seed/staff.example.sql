-- Cleaning staff and the areas they receive tasks for, from the placement letter
-- "Penempatan Lokasi Kerja PHL dan OB 2026" (same people as the AI-complaint project).
--
-- Phone numbers are personal data, so they stay out of git:
--   cp deploy/seed/staff.example.sql deploy/seed/staff.sql   # git-ignored; fill in every WhatsApp number
--   docker compose -f /opt/kato/docker-compose.yml exec -T postgres psql -U kato -d kato -v ON_ERROR_STOP=1 < deploy/seed/staff.sql
-- Run deploy/seed/campus.sql first. Safe to re-run: staff are matched by name, their number and areas
-- are replaced with the ones listed. Rows without a number are skipped. Several staff may share a number.

DO $$
DECLARE
    r record;
    wa text;
    sid uuid;
    linked int;
BEGIN
    FOR r IN SELECT * FROM (VALUES
        -- The letter names nobody for Gedung A Lt. 1. Iqbal and Feri take it (decided 2026-12-09): they already
        -- work the ground level of Gedung A (yard, its windows, its rubbish) and had only the two mosque toilets.
        ('Muhammad Iqbal Maulana', '', ARRAY['Gedung B – Masjid At-Tarbiyah', 'Gedung A – Isola Lt. 1']),
        ('Feri Agus Sobari',       '', ARRAY['Gedung B – Masjid At-Tarbiyah', 'Gedung A – Isola Lt. 1']),
        ('Joko Waluyo',            '', ARRAY['Gedung A – Isola Lt. 2–4']),
        ('Sri',                    '', ARRAY['Gedung C – Gedung Orange Lt. 1–3']),
        ('Miranda',                '', ARRAY['Gedung C – Gedung Orange Lt. 1–3']),
        ('Jajang',                 '', ARRAY['Gedung C – Gedung Orange Lt. 4–5']),
        ('Rusman',                 '', ARRAY['Gedung G – Gedung Aula']),
        ('Riki Rukmantara',        '', ARRAY['Gedung G – Gedung Aula']),
        ('Gilang Abdul Aziz',      '', ARRAY['Gedung H – Gedung Lab']),
        -- Zidan's title says "Gedung Lab" but his placement is Gedung Sutomo, which is Gedung I (IoT) (confirmed 2026-12-09).
        ('Zidan Muhammad S',       '', ARRAY['Gedung I – Gedung IoT'])
        -- Romulus (technician and grass cutter for the whole campus) is left out: the app requires at least
        -- one area per staff member, and an area would put him in the toilet-task rotation.
    ) AS s(name, whatsapp, areas)
    LOOP
        -- Same rules as the API: 0812… and 812… become 62812…, 10 to 15 digits.
        wa := regexp_replace(r.whatsapp, '[\s().+-]', '', 'g');
        IF wa = '' THEN
            RAISE NOTICE 'skipped %: no WhatsApp number yet', r.name;
            CONTINUE;
        END IF;
        wa := regexp_replace(regexp_replace(wa, '^0', '62'), '^8', '628');
        IF wa !~ '^[0-9]{10,15}$' THEN
            RAISE EXCEPTION 'invalid WhatsApp number for %: %', r.name, r.whatsapp;
        END IF;
        IF cardinality(r.areas) = 0 THEN
            RAISE EXCEPTION '% needs at least one area, like in the app', r.name;
        END IF;

        SELECT id INTO sid FROM staff WHERE lower(name) = lower(r.name) ORDER BY created_at LIMIT 1;
        IF FOUND THEN
            UPDATE staff SET whatsapp = wa, updated_at = now() WHERE id = sid;
        ELSE
            INSERT INTO staff (id, name, whatsapp) VALUES (uuidv7(), r.name, wa) RETURNING id INTO sid;
        END IF;

        DELETE FROM staff_areas WHERE staff_areas.staff_id = sid;
        INSERT INTO staff_areas (staff_id, area_id)
        SELECT sid, a.id FROM areas a WHERE lower(a.name) IN (SELECT lower(x) FROM unnest(r.areas) AS x);
        GET DIAGNOSTICS linked = ROW_COUNT;
        IF linked <> cardinality(r.areas) THEN
            RAISE EXCEPTION 'unknown area for %: % (run deploy/seed/campus.sql first)', r.name, r.areas;
        END IF;
    END LOOP;
END $$;

SELECT s.name, s.whatsapp, coalesce(string_agg(a.name, ', ' ORDER BY a.name), '-') AS areas
FROM staff s LEFT JOIN staff_areas sa ON sa.staff_id = s.id LEFT JOIN areas a ON a.id = sa.area_id
GROUP BY s.id ORDER BY s.name;
