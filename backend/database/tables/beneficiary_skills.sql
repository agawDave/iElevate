-- Table: beneficiary_skills
-- Skills a beneficiary adds to their skill profile themselves (from work, school or life, outside ELEVATE), each with a level; shown on their learning plan and portfolio, to their specialist and the admin. They don't change which modules they get.
--
-- One table of the iELEVATE database (ielevate_db), structure only. To set up
-- the database, import ..\setup_fresh_database.sql: it has every table in one file.

CREATE TABLE `beneficiary_skills` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint(20) unsigned NOT NULL,
  `name` varchar(100) NOT NULL,
  `level` enum('beginner','good','very_good') NOT NULL DEFAULT 'good',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_beneficiary_skills_user` (`user_id`),
  CONSTRAINT `fk_beneficiary_skill_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
