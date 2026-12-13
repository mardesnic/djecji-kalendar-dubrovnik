-- Remove what the admin UI, news leads, change alerts and posters used to need.
DROP TABLE IF EXISTS leads;
DROP INDEX IF EXISTS idx_changes_at;
DROP INDEX IF EXISTS idx_changes_event;
DROP TABLE IF EXISTS event_changes;
ALTER TABLE events DROP COLUMN manual;
ALTER TABLE events DROP COLUMN locked;
ALTER TABLE events DROP COLUMN image_url;
ALTER TABLE subscriptions DROP COLUMN favorites;
-- Merging duplicates never needed a pointer row; run history is in the GitHub Actions logs.
ALTER TABLE events DROP COLUMN merged_into;
DROP INDEX IF EXISTS idx_runs_source;
DROP TABLE IF EXISTS scrape_runs;
-- News sources (DuList, dubrovnik.hr) were removed.
DELETE FROM sources WHERE id IN ('dulist', 'dubrovnik-hr');
-- Never used.
DROP TABLE IF EXISTS kv;
