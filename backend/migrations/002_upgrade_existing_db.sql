-- WorkTrack DTR — Safe Upgrade Migration for Existing Databases
-- BACK UP YOUR DATABASE BEFORE RUNNING THIS SCRIPT!
-- Run via phpMyAdmin or mysql CLI once after deploying the remediated code.

CREATE TABLE IF NOT EXISTS `user_sessions` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `user_id` INT(11) NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `csrf_token` CHAR(64) NOT NULL,
  `ip_address` VARCHAR(45) DEFAULT NULL,
  `user_agent` VARCHAR(500) DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_used_at` DATETIME DEFAULT NULL,
  `expires_at` DATETIME NOT NULL,
  `revoked_at` DATETIME DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_session_token_hash` (`token_hash`),
  KEY `idx_sessions_user_active` (`user_id`, `revoked_at`, `expires_at`),
  CONSTRAINT `fk_user_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `login_attempts` (
  `id` BIGINT(20) NOT NULL AUTO_INCREMENT,
  `identifier` VARCHAR(120) NOT NULL,
  `ip_address` VARCHAR(45) NOT NULL,
  `is_success` TINYINT(1) NOT NULL DEFAULT 0,
  `attempted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_login_attempts_ip_time` (`ip_address`, `is_success`, `attempted_at`),
  KEY `idx_login_attempts_ident_time` (`identifier`, `is_success`, `attempted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `dtr_grand_total_overrides` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `override_key` VARCHAR(160) NOT NULL,
  `user_id` INT(11) DEFAULT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `updated_by` INT(11) DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_override_key` (`override_key`),
  KEY `idx_override_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Ensure leave_credits supports decimal half-days
ALTER TABLE `users` MODIFY COLUMN `leave_credits` DECIMAL(10,2) NOT NULL DEFAULT 0.00;

-- Standardize defaults to match application logic
ALTER TABLE `leave_balances` MODIFY COLUMN `leave_type` VARCHAR(50) NOT NULL DEFAULT 'Leave';
ALTER TABLE `leave_requests` MODIFY COLUMN `leave_type` VARCHAR(50) NOT NULL DEFAULT 'Leave';

-- Add missing performance indexes (skip any that already exist on your DB)
ALTER TABLE `users` ADD INDEX `idx_users_email` (`email`);
ALTER TABLE `users` ADD INDEX `idx_users_is_active` (`is_active`);
ALTER TABLE `attendance` ADD INDEX `idx_attendance_date_status` (`date`, `status`);
ALTER TABLE `events` ADD INDEX `idx_events_date_status_del` (`event_date`, `status`, `is_deleted`);
ALTER TABLE `leave_requests` ADD INDEX `idx_leave_req_dates_status` (`start_date`, `end_date`, `status`, `is_deleted`);
ALTER TABLE `chat_messages` ADD INDEX `idx_chat_recv_send_read` (`receiver_id`, `sender_id`, `is_read`);

-- Optional: migrate existing Fixed-employee daily earnings stored as full weekly_rate -> weekly_rate / 5
-- Review affected rows BEFORE uncommenting:
-- SELECT a.id, a.user_id, a.date, a.earnings, u.weekly_rate FROM attendance a JOIN users u ON u.id = a.user_id WHERE u.employee_type = 'Fixed' AND a.earnings = u.weekly_rate AND u.weekly_rate > 0;
-- UPDATE attendance a JOIN users u ON u.id = a.user_id SET a.earnings = ROUND(u.weekly_rate / 5, 2) WHERE u.employee_type = 'Fixed' AND a.earnings = u.weekly_rate AND u.weekly_rate > 0;

-- Change historical FKs from ON DELETE CASCADE to ON DELETE RESTRICT (adjust constraint names from SHOW CREATE TABLE if different)
ALTER TABLE `attendance` DROP FOREIGN KEY `attendance_ibfk_1`, ADD CONSTRAINT `fk_attendance_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT;
ALTER TABLE `events` DROP FOREIGN KEY `events_ibfk_1`, ADD CONSTRAINT `fk_events_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT;
ALTER TABLE `government_ids` DROP FOREIGN KEY `government_ids_ibfk_1`, ADD CONSTRAINT `fk_gov_ids_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT;
ALTER TABLE `leave_balances` DROP FOREIGN KEY `leave_balances_ibfk_1`, ADD CONSTRAINT `fk_leave_balances_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT;
ALTER TABLE `leave_requests` DROP FOREIGN KEY `leave_requests_ibfk_1`, ADD CONSTRAINT `fk_leave_requests_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT;

-- Normalize government_ids file_path values to private storage relative paths (filename only / gov_ids/<filename>)
UPDATE `government_ids`
SET `file_path` = CONCAT('gov_ids/', SUBSTRING_INDEX(`file_path`, '/', -1))
WHERE `file_path` LIKE 'img/gov_ids/%';
