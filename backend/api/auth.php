<?php
// backend/api/auth.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/logger.php';

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$data = json_decode((string)file_get_contents('php://input'));
$action = strtolower(trim((string)($_GET['action'] ?? ($data->action ?? ''))));

try {
    if ($action === 'me') {
        enforceHttpMethod(['GET']);
        $authUser = requireAuth($conn, false);
        wtJsonResponse([
            'status' => 'success',
            'user' => wtSanitizeUser($authUser),
            'csrf_token' => $authUser['_csrf_token'],
        ]);
    }

    if ($action === 'logout') {
        enforceHttpMethod(['POST']);
        $authUser = wtGetAuthUser($conn);
        if ($authUser) {
            logAction($conn, $authUser['id'], 'LOGOUT', "User {$authUser['full_name']} (Username: {$authUser['username']}) logged out.");
        }
        wtRevokeCurrentSession($conn);
        wtJsonResponse(['status' => 'success', 'message' => 'Logged out successfully.']);
    }

    if ($action === 'login') {
        enforceHttpMethod(['POST']);
        $login = trim((string)($data->email ?? $data->username ?? ''));
        $password = (string)($data->password ?? '');
        $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');

        if ($login === '' || $password === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Username/email and password are required.'], 400);
        }

        $rate = wtCheckLoginRateLimit($conn, $login, $ip);
        if (!$rate['allowed']) {
            header('Retry-After: ' . $rate['retry_after']);
            logAction($conn, null, 'LOGIN_RATE_LIMITED', "Rate limit triggered for login attempt '{$login}' from IP {$ip}.");
            wtJsonResponse([
                'status' => 'error',
                'message' => 'Too many failed login attempts. Please try again later.',
            ], 429);
        }

        $query = "
            SELECT id, username, password_hash, role, full_name, hourly_rate, weekly_rate, ot_rate,
                   employee_type, profile_picture, email, phone, address, id_number, sex,
                   is_active, leave_credits, last_active, created_at
            FROM users
            WHERE email = :login_email OR username = :login_user
            LIMIT 1
        ";
        $stmt = $conn->prepare($query);
        $stmt->execute([':login_email' => $login, ':login_user' => $login]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row || !password_verify($password, (string)$row['password_hash'])) {
            wtRecordLoginAttempt($conn, $login, $ip, false);
            logAction($conn, $row ? (int)$row['id'] : null, 'LOGIN_FAILED', "Failed login attempt for identifier '{$login}'.");
            wtJsonResponse(['status' => 'error', 'message' => 'Invalid credentials.'], 401);
        }

        if (isset($row['is_active']) && (int)$row['is_active'] === 0) {
            wtRecordLoginAttempt($conn, $login, $ip, false);
            logAction($conn, (int)$row['id'], 'LOGIN_BLOCKED', "Blocked login attempt for deactivated account '{$row['username']}'.");
            wtJsonResponse(['status' => 'error', 'message' => 'Invalid credentials.'], 403);
        }

        // Upgrade legacy password hash transparently if needed
        if (password_needs_rehash((string)$row['password_hash'], PASSWORD_DEFAULT)) {
            $newHash = password_hash($password, PASSWORD_DEFAULT);
            $conn->prepare("UPDATE users SET password_hash = :hash WHERE id = :id")
                 ->execute([':hash' => $newHash, ':id' => (int)$row['id']]);
        }

        wtRecordLoginAttempt($conn, $login, $ip, true);
        $session = wtCreateAuthSession($conn, $row);
        $safeUser = wtSanitizeUser($row);

        logAction($conn, $safeUser['id'], 'LOGIN', "User {$safeUser['full_name']} (Username: {$safeUser['username']}, Role: {$safeUser['role']}) successfully logged into the system.");

        wtJsonResponse([
            'status' => 'success',
            'token' => $session['token'],
            'csrf_token' => $session['csrf_token'],
            'expires_in' => $session['expires_in'],
            'user' => $safeUser,
        ]);
    }

    wtJsonResponse(['status' => 'error', 'message' => 'Invalid authentication action.'], 400);
} catch (Throwable $e) {
    wtServerError($e, 'Authentication service error.');
}
