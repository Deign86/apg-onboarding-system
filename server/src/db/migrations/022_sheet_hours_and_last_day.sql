-- Hours that follow the INTERN DTR sheet by themselves (server/src/sheetHours.ts), and an intern's last day.
-- hours_source: where the hours came from: 'sheet' while they follow it, 'hand' once HR typed them over it, '' before.
-- sheet_extra_ok: how much more the sheet's total is than its days add up to, when HR said that is right.
-- last_day: the last day the intern comes in, set by HR. Reaching the required hours does not set it: they are a
-- minimum, and many interns stay on. Interns already here have none, so nothing changes for them.
ALTER TABLE interns ADD COLUMN hours_source TEXT NOT NULL DEFAULT '';
ALTER TABLE interns ADD COLUMN sheet_extra_ok REAL;
ALTER TABLE interns ADD COLUMN last_day TEXT;
