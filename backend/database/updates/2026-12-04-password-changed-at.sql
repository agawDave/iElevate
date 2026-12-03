-- 2026-12-04: a password change or an admin reset signs out the person's other
-- devices. Sign-ins from before password_changed_at stop working at their next
-- refresh (within 15 minutes).
--
-- Run once on a database made before this change (e.g. the live one), before
-- the backend with this change starts. A database made from
-- setup_fresh_database.sql already has it.

ALTER TABLE `users` ADD COLUMN `password_changed_at` datetime DEFAULT NULL COMMENT 'Last password change or reset; sign-ins from before it stop working' AFTER `password_hash`;
