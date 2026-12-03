-- Table: phase_specialists
-- The specialists the admin (project leader) assigned to a phase. A phase with assigned specialists is taught only by them (they pick its modules and make their own module for each, and beneficiaries are matched to them); a phase with none is open to every specialist.
--
-- One table of the iELEVATE database (ielevate_db), structure only. To set up
-- the database, import ..\setup_fresh_database.sql: it has every table in one file.

CREATE TABLE `phase_specialists` (
  `phase_number` tinyint(3) unsigned NOT NULL,
  `specialist_id` bigint(20) unsigned NOT NULL,
  `assigned_by` bigint(20) unsigned DEFAULT NULL,
  `assigned_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`phase_number`,`specialist_id`),
  KEY `fk_phase_specialist_user` (`specialist_id`),
  KEY `fk_phase_specialist_assigner` (`assigned_by`),
  CONSTRAINT `fk_phase_specialist_assigner` FOREIGN KEY (`assigned_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_phase_specialist_phase` FOREIGN KEY (`phase_number`) REFERENCES `program_phases` (`number`) ON DELETE CASCADE,
  CONSTRAINT `fk_phase_specialist_user` FOREIGN KEY (`specialist_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
