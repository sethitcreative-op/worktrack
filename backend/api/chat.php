<?php
// backend/api/chat.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';

enforceHttpMethod(['POST']);

try {
    $authUser = requireAuth($conn);
    $uid = (int)$authUser['id'];
    $data = json_decode((string)file_get_contents('php://input'));
    $action = (string)($data->action ?? '');

    if ($action === 'get_messages') {
        $partnerId = (int)($data->chat_partner_id ?? 0);
        if ($partnerId <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Chat partner ID is required.'], 400);
        }

        $stmt = $conn->prepare("
            SELECT id, employee_id, sender_id, receiver_id, sender_name, sender_role, message, created_at, is_read, is_edited
            FROM chat_messages
            WHERE (sender_id = :uid1 AND receiver_id = :pid1)
               OR (sender_id = :pid2 AND receiver_id = :uid2)
            ORDER BY created_at ASC, id ASC
        ");
        $stmt->execute([
            ':uid1' => $uid,
            ':pid1' => $partnerId,
            ':pid2' => $partnerId,
            ':uid2' => $uid,
        ]);
        wtJsonResponse(['status' => 'success', 'messages' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($action === 'get_unread_counts') {
        $stmt = $conn->prepare("
            SELECT sender_id, COUNT(*) AS count
            FROM chat_messages
            WHERE receiver_id = :uid AND is_read = 0
            GROUP BY sender_id
        ");
        $stmt->execute([':uid' => $uid]);
        wtJsonResponse(['status' => 'success', 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($action === 'get_conversations') {
        $stmt = $conn->prepare("
            SELECT
                CASE WHEN m.sender_id = :uid1 THEN m.receiver_id ELSE m.sender_id END AS partner_id,
                m.message AS last_message,
                m.sender_id AS last_sender_id,
                m.created_at AS last_created_at,
                m.is_edited AS last_is_edited,
                COALESCE(u.unread_count, 0) AS unread_count
            FROM chat_messages m
            INNER JOIN (
                SELECT
                    CASE WHEN sender_id = :uid2 THEN receiver_id ELSE sender_id END AS pid,
                    MAX(id) AS max_id
                FROM chat_messages
                WHERE sender_id = :uid3 OR receiver_id = :uid4
                GROUP BY pid
            ) latest ON m.id = latest.max_id
            LEFT JOIN (
                SELECT sender_id, COUNT(*) AS unread_count
                FROM chat_messages
                WHERE receiver_id = :uid5 AND is_read = 0
                GROUP BY sender_id
            ) u ON u.sender_id = latest.pid
            ORDER BY m.created_at DESC
        ");
        $stmt->execute([
            ':uid1' => $uid,
            ':uid2' => $uid,
            ':uid3' => $uid,
            ':uid4' => $uid,
            ':uid5' => $uid,
        ]);
        wtJsonResponse(['status' => 'success', 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($action === 'mark_read') {
        $partnerId = (int)($data->chat_partner_id ?? 0);
        if ($partnerId <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Chat partner ID is required.'], 400);
        }

        $conn->prepare("UPDATE chat_messages SET is_read = 1 WHERE receiver_id = :uid AND sender_id = :pid AND is_read = 0")
             ->execute([':uid' => $uid, ':pid' => $partnerId]);

        $uStmt = $conn->prepare("SELECT full_name, username FROM users WHERE id = :pid LIMIT 1");
        $uStmt->execute([':pid' => $partnerId]);
        $partner = $uStmt->fetch(PDO::FETCH_ASSOC);

        if ($partner) {
            $senderName = $partner['full_name'] ?: $partner['username'];
            $notifMsg = 'New message from ' . $senderName;
            $conn->prepare("UPDATE notifications SET is_read = 1 WHERE user_id = :uid AND message = :msg AND is_read = 0")
                 ->execute([':uid' => $uid, ':msg' => $notifMsg]);
        }

        wtJsonResponse(['status' => 'success']);
    }

    if ($action === 'send_message') {
        $receiverId = (int)($data->receiver_id ?? 0);
        $message = trim((string)($data->message ?? ''));
        $employeeId = ($authUser['role'] === 'admin') ? $receiverId : $uid;
        $senderName = (string)($authUser['full_name'] ?: $authUser['username']);
        $senderRole = (string)$authUser['role'];

        if ($receiverId <= 0 || $message === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Recipient and message text are required.'], 400);
        }
        if (strlen($message) > 5000) {
            wtJsonResponse(['status' => 'error', 'message' => 'Message is too long (max 5000 characters).'], 400);
        }

        $stmt = $conn->prepare("
            INSERT INTO chat_messages (employee_id, sender_id, receiver_id, sender_name, sender_role, message)
            VALUES (:employee_id, :sender_id, :receiver_id, :sender_name, :sender_role, :message)
        ");
        $stmt->execute([
            ':employee_id' => $employeeId,
            ':sender_id' => $uid,
            ':receiver_id' => $receiverId,
            ':sender_name' => $senderName,
            ':sender_role' => $senderRole,
            ':message' => $message,
        ]);
        $newMessageId = (int)$conn->lastInsertId();

        $fetchStmt = $conn->prepare("SELECT * FROM chat_messages WHERE id = :id LIMIT 1");
        $fetchStmt->execute([':id' => $newMessageId]);
        $newMessage = $fetchStmt->fetch(PDO::FETCH_ASSOC);

        $notifMsg = 'New message from ' . $senderName;
        $checkStmt = $conn->prepare("SELECT id FROM notifications WHERE user_id = :uid AND message = :msg AND is_read = 0 LIMIT 1");
        $checkStmt->execute([':uid' => $receiverId, ':msg' => $notifMsg]);
        if (!$checkStmt->fetch()) {
            $conn->prepare("INSERT INTO notifications (user_id, type, message) VALUES (:uid, 'info', :msg)")
                 ->execute([':uid' => $receiverId, ':msg' => $notifMsg]);
        }

        wtJsonResponse(['status' => 'success', 'message' => 'Message sent.', 'data' => $newMessage], 201);
    }

    if ($action === 'edit_message') {
        $messageId = (int)($data->message_id ?? 0);
        $newText = trim((string)($data->message ?? ''));
        if ($messageId <= 0 || $newText === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Message ID and non-empty text are required.'], 400);
        }
        if (strlen($newText) > 5000) {
            wtJsonResponse(['status' => 'error', 'message' => 'Message is too long (max 5000 characters).'], 400);
        }

        $check = $conn->prepare("SELECT id FROM chat_messages WHERE id = :id AND sender_id = :sid LIMIT 1");
        $check->execute([':id' => $messageId, ':sid' => $uid]);
        if (!$check->fetch()) {
            wtJsonResponse(['status' => 'error', 'message' => 'You can only edit your own messages.'], 403);
        }

        $conn->prepare("UPDATE chat_messages SET message = :msg, is_edited = 1 WHERE id = :id")
             ->execute([':msg' => $newText, ':id' => $messageId]);
        wtJsonResponse(['status' => 'success', 'message' => 'Message updated.']);
    }

    if ($action === 'delete_message') {
        $messageId = (int)($data->message_id ?? 0);
        if ($messageId <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Message ID is required.'], 400);
        }

        $check = $conn->prepare("SELECT id FROM chat_messages WHERE id = :id AND sender_id = :sid LIMIT 1");
        $check->execute([':id' => $messageId, ':sid' => $uid]);
        if (!$check->fetch()) {
            wtJsonResponse(['status' => 'error', 'message' => 'You can only delete your own messages.'], 403);
        }

        $conn->prepare("DELETE FROM chat_messages WHERE id = :id")->execute([':id' => $messageId]);
        wtJsonResponse(['status' => 'success', 'message' => 'Message deleted.']);
    }

    wtJsonResponse(['status' => 'error', 'message' => 'Invalid chat action.'], 400);
} catch (Throwable $e) {
    wtServerError($e, 'Could not process chat request.');
}
