<?php
// backend/api/notifications.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/logger.php';

enforceHttpMethod(['GET', 'POST', 'PUT']);
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$data = json_decode((string)file_get_contents('php://input'));

try {
    if ($method === 'GET') {
        $authUser = requireAuth($conn);
        $targetUserId = isset($_GET['user_id']) && $_GET['user_id'] !== '' ? (int)$_GET['user_id'] : (int)$authUser['id'];
        // Enforce strict ownership (even heartbeat only updates own account)
        if ($targetUserId !== (int)$authUser['id'] && $authUser['role'] !== 'admin') {
            wtJsonResponse(['status' => 'error', 'message' => 'Forbidden.'], 403);
        }

        // Update last_active heartbeat for authenticated actor only
        $conn->prepare("UPDATE users SET last_active = NOW() WHERE id = :user_id")
             ->execute([':user_id' => (int)$authUser['id']]);

        $stmt = $conn->prepare("
            SELECT id, user_id, type, message, is_read, created_at
            FROM notifications
            WHERE user_id = :user_id
            ORDER BY created_at DESC
            LIMIT 50
        ");
        $stmt->execute([':user_id' => $targetUserId]);
        wtJsonResponse(['status' => 'success', 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($method === 'POST') {
        $admin = requireAdmin($conn);
        $user_id = isset($data->user_id) ? (int)$data->user_id : 0;
        $type = in_array($data->type ?? 'info', ['info', 'success', 'warning', 'error'], true) ? $data->type : 'info';
        $message = trim((string)($data->message ?? ''));

        if ($user_id <= 0 || $message === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Missing required parameters.'], 400);
        }

        $stmt = $conn->prepare("INSERT INTO notifications (user_id, type, message) VALUES (:user_id, :type, :message)");
        $stmt->execute([
            ':user_id' => $user_id,
            ':type' => $type,
            ':message' => $message,
        ]);

        logAction($conn, $admin['id'], 'CREATE_NOTIFICATION', "Admin created notification for user ID {$user_id}.");
        wtJsonResponse(['status' => 'success', 'message' => 'Notification created.', 'id' => (int)$conn->lastInsertId()], 201);
    }

    if ($method === 'PUT') {
        $authUser = requireAuth($conn);
        $notification_id = isset($data->id) && $data->id !== '' ? (int)$data->id : null;

        if ($notification_id !== null && $notification_id > 0) {
            $stmt = $conn->prepare("UPDATE notifications SET is_read = 1 WHERE id = :id AND user_id = :user_id");
            $stmt->execute([':id' => $notification_id, ':user_id' => (int)$authUser['id']]);
        } else {
            $stmt = $conn->prepare("UPDATE notifications SET is_read = 1 WHERE user_id = :user_id AND is_read = 0");
            $stmt->execute([':user_id' => (int)$authUser['id']]);
        }

        wtJsonResponse(['status' => 'success', 'message' => 'Notifications marked as read.']);
    }
} catch (Throwable $e) {
    wtServerError($e, 'Could not process notifications request.');
}
