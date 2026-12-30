<?php
// backend/config/logger.php

if (!function_exists('normalizeLogDescription')) {
    function normalizeLogDescription($description): string {
        $clean = preg_replace('/\s+/', ' ', trim((string)$description));
        return str_replace(' .', '.', (string)$clean);
    }
}

if (!function_exists('logAction')) {
    function logAction($conn, $user_id, $action, $description): bool {
        try {
            $ip_address = substr((string)($_SERVER['REMOTE_ADDR'] ?? 'Unknown IP'), 0, 45);
            $user_agent = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? 'Unknown Device'), 0, 500);
            $clean_description = normalizeLogDescription($description);
            $uid = ($user_id !== null && (int)$user_id > 0) ? (int)$user_id : null;

            $query = "INSERT INTO system_logs (user_id, action, description, ip_address, user_agent) VALUES (:user_id, :action, :description, :ip, :ua)";
            $stmt = $conn->prepare($query);
            $stmt->bindValue(':user_id', $uid, $uid === null ? PDO::PARAM_NULL : PDO::PARAM_INT);
            $stmt->bindValue(':action', substr((string)$action, 0, 50), PDO::PARAM_STR);
            $stmt->bindValue(':description', $clean_description, PDO::PARAM_STR);
            $stmt->bindValue(':ip', $ip_address, PDO::PARAM_STR);
            $stmt->bindValue(':ua', $user_agent, PDO::PARAM_STR);

            return $stmt->execute();
        } catch (PDOException $exception) {
            error_log('Failed to insert system log: ' . $exception->getMessage());
            return false;
        }
    }
}
