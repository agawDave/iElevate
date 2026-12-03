-- Table: objective_questions
-- The pre-assessment questions under each main objective, written by the admin: each is rated Never / With help / On my own and checks one module; a module's ratings are averaged to place the beneficiary.
--
-- One table of the iELEVATE database (ielevate_db), structure only. To set up
-- the database, import ..\setup_fresh_database.sql: it has every table in one file.

CREATE TABLE `objective_questions` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `goal_value` varchar(30) NOT NULL,
  `module_id` int(10) unsigned NOT NULL,
  `prompt` varchar(200) NOT NULL,
  `criteria` text DEFAULT NULL COMMENT 'What each answer means: JSON [never, with help, on my own]',
  `weight` tinyint(3) unsigned NOT NULL DEFAULT 1 COMMENT 'How much the answer counts toward its module''s score, 1 to 5',
  `sort_order` int(10) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_objective_questions_goal` (`goal_value`,`sort_order`),
  KEY `fk_objective_question_module` (`module_id`),
  CONSTRAINT `fk_objective_question_goal` FOREIGN KEY (`goal_value`) REFERENCES `program_goals` (`value`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_objective_question_module` FOREIGN KEY (`module_id`) REFERENCES `learning_modules` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
