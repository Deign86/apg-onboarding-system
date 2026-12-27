-- What interns send on their links may wait in Keystone's Firebase until a computer has Onboard open (the desktop app).

-- A new link replaces the intern's old one. Whose the old one was, and until when it was open, is kept, so what still
-- waits on it can be taken in.
CREATE TABLE replaced_links (
  token TEXT PRIMARY KEY,
  intern_id INTEGER NOT NULL REFERENCES interns(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  replaced_at TEXT NOT NULL
);
CREATE INDEX replaced_links_intern ON replaced_links(intern_id);

-- When the newest answer taken in for each thing was sent, so an older one, or the same one again, changes nothing.
CREATE TABLE sent_answers (
  intern_id INTEGER NOT NULL REFERENCES interns(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (intern_id, item)
);
