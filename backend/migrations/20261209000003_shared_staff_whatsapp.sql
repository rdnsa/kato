-- Several staff may share one WhatsApp number (a team phone, or one test number during trials).
-- Votes are matched by poll message, not by number, so this stays unambiguous.
ALTER TABLE staff DROP CONSTRAINT staff_whatsapp_key;
CREATE INDEX staff_whatsapp_idx ON staff (whatsapp);
