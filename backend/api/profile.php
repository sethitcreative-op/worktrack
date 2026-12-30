<?php
// backend/api/profile.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/upload.php';
require_once '../config/logger.php';

enforceHttpMethod(['POST']);

try {
    $authUser = requireAuth($conn);
    $requestedId = isset($_POST['id']) && $_POST['id'] !== '' ? (int)$_POST['id'] : (int)$authUser['id'];
    requireOwnerOrAdmin($conn, $requestedId);

    $username = trim((string)($_POST['username'] ?? ''));
    $full_name = trim((string)($_POST['full_name'] ?? ''));
    $password = (string)($_POST['password'] ?? '');
    $currentPassword = (string)($_POST['current_password'] ?? '');
    $sexRaw = trim((string)($_POST['sex'] ?? ''));
    $sex = in_array($sexRaw, ['Male', 'Female', 'Other'], true) ? $sexRaw : null;
    $phone = trim((string)($_POST['phone'] ?? '')) ?: null;

    if ($username === '' || $full_name === '') {
        wtJsonResponse(['status' => 'error', 'message' => 'Username and full name are required.'], 400);
    }

    // Check username uniqueness
    $check_stmt = $conn->prepare("SELECT id FROM users WHERE username = :username AND id != :id LIMIT 1");
    $check_stmt->execute([':username' => $username, ':id' => $requestedId]);
    if ($check_stmt->fetch()) {
        wtJsonResponse(['status' => 'error', 'message' => 'Username already taken.'], 409);
    }

    $passwordHash = null;
    if ($password !== '') {
        $pwdErr = wtValidatePassword($password);
        if ($pwdErr !== null) {
            wtJsonResponse(['status' => 'error', 'message' => $pwdErr], 400);
        }

        // Users changing their own password must verify current password
        if ($requestedId === (int)$authUser['id']) {
            if ($currentPassword === '') {
                wtJsonResponse(['status' => 'error', 'message' => 'Current password is required to set a new password.'], 400);
            }
            $pwdStmt = $conn->prepare("SELECT password_hash FROM users WHERE id = :id LIMIT 1");
            $pwdStmt->execute([':id' => $requestedId]);
            $existingHash = (string)$pwdStmt->fetchColumn();
            if ($existingHash === '' || !password_verify($currentPassword, $existingHash)) {
                wtJsonResponse(['status' => 'error', 'message' => 'Current password is incorrect.'], 403);
            }
        }
        $passwordHash = password_hash($password, PASSWORD_DEFAULT);
    }

    $profile_picture = null;
    if (isset($_FILES['profile_picture']) && ($_FILES['profile_picture']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
        $upload = wtValidateAndStoreUpload(
            $_FILES['profile_picture'],
            dirname(__DIR__, 2) . '/img/profiles/',
            wtAllowedImageMimes(),
            5 * 1024 * 1024,
            'profile_',
            false,
            true
        );
        if (!$upload['ok']) {
            wtJsonResponse(['status' => 'error', 'message' => $upload['error']], 400);
        }
        $profile_picture = 'img/profiles/' . $upload['filename'];
    }

    $setClauses = [
        'username = :username',
        'full_name = :name',
        'sex = :sex',
        'phone = :phone',
    ];
    $params = [
        ':username' => $username,
        ':name' => $full_name,
        ':sex' => $sex,
        ':phone' => $phone,
        ':id' => $requestedId,
    ];

    if ($passwordHash !== null) {
        $setClauses[] = 'password_hash = :pass';
        $params[':pass'] = $passwordHash;
    }
    if ($profile_picture !== null) {
        $setClauses[] = 'profile_picture = :pic';
        $params[':pic'] = $profile_picture;
    }

    $stmt = $conn->prepare("UPDATE users SET " . implode(', ', $setClauses) . " WHERE id = :id");
    $stmt->execute($params);

    if ($passwordHash !== null) {
        $keepSession = ($requestedId === (int)$authUser['id']) ? (int)$authUser['_session_id'] : null;
        wtRevokeAllUserSessions($conn, $requestedId, $keepSession);
    }

    $fetch_stmt = $conn->prepare("
        SELECT id, username, role, full_name, hourly_rate, weekly_rate, ot_rate,
               employee_type, profile_picture, email, phone, address, id_number, sex,
               is_active, leave_credits, last_active, created_at
        FROM users
        WHERE id = :id
        LIMIT 1
    ");
    $fetch_stmt->execute([':id' => $requestedId]);
    $updated_user = $fetch_stmt->fetch(PDO::FETCH_ASSOC);

    logAction($conn, $authUser['id'], 'UPDATE_PROFILE', "User {$authUser['full_name']} updated profile for {$full_name} (ID: {$requestedId}).");

    wtJsonResponse([
        'status' => 'success',
        'message' => 'Profile updated successfully.',
        'user' => $updated_user ? wtSanitizeUser($updated_user) : null,
    ]);
} catch (Throwable $e) {
    wtServerError($e, 'Could not update profile.');
}
