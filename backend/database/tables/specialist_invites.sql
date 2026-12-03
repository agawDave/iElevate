-- Table: specialist_invites
-- Invites the admin (project leader) makes for specialists to join: a one-time sign-up link (only its SHA-256 hash is stored) for one email address, with the specialist's role, until it is used or expires.
--
-- One table of the iELEVATE database (ielevate_db), structure only. To set up
-- the database, import ..\setup_fresh_database.sql: it has every table in one file.

CREATE TABLE `specialist_invites` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `token_hash` char(64) NOT NULL,
  `email` varchar(190) NOT NULL,
  `full_name` varchar(150) DEFAULT NULL,
  `specialist_role` enum('lead_trainer','trainer','facilitator','resource_speaker') NOT NULL DEFAULT 'trainer',
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `expires_at` datetime NOT NULL,
  `used_at` datetime DEFAULT NULL,
  `used_by` bigint(20) unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_specialist_invite_token` (`token_hash`),
  KEY `idx_specialist_invite_email` (`email`),
  KEY `fk_specialist_invite_creator` (`created_by`),
  KEY `fk_specialist_invite_user` (`used_by`),
  CONSTRAINT `fk_specialist_invite_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_specialist_invite_user` FOREIGN KEY (`used_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
