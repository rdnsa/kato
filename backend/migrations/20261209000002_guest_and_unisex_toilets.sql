-- Campus inventory (2026-12) has a guest toilet and a unisex toilet besides the men's, women's and accessible ones.
ALTER TABLE toilets DROP CONSTRAINT toilets_kind_check;
ALTER TABLE toilets ADD CONSTRAINT toilets_kind_check
    CHECK (kind IN ('male', 'female', 'accessible', 'guest', 'unisex'));

-- Two toilets with the same building, floor, kind and label would print indistinguishable QR stickers.
-- It also gives the campus seed (deploy/seed/campus.sql) a key to stay idempotent.
CREATE UNIQUE INDEX toilets_place_key ON toilets (lower(building), floor, kind, lower(label));
