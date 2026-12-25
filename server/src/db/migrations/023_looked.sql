-- What an intern sent through their link waits for HR until someone opens their record: the activity log's place when
-- anyone last did. Everything already in the log counts as looked at, so nobody starts with a flood.
ALTER TABLE interns ADD COLUMN looked_activity_id INTEGER NOT NULL DEFAULT 0;
UPDATE interns SET looked_activity_id = (SELECT COALESCE(MAX(id), 0) FROM activity);
