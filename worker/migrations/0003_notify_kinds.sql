-- Notifications are now chosen by kind (new events, weekend, weekly overview, reminder) instead of weekly/biweekly.
-- Each kind is sent at most once a day per subscriber: one morning message and one evening reminder.
ALTER TABLE subscriptions RENAME COLUMN last_digest_week TO last_morning_date;
ALTER TABLE subscriptions DROP COLUMN last_digest_hash;
ALTER TABLE subscriptions ADD COLUMN last_reminder_date TEXT;
