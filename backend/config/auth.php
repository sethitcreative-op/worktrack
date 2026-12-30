<?php
// backend/config/auth.php
// Centralized server-side authentication, RBAC, CSRF, session revocation, and rate limiting.

require_once __DIR__ . '/bootstrap.php';

if (!function_exists('wtStartSecureSession')) {
    function wtStartSecureSession(): void {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        $forceSecure = strtolower((string)wtEnv('FORCE_SECURE_COOKIES', 'auto'));
        $isSecure = ($forceSecure === 'true')
            ? true
            : (($forceSecure === 'false') ? false : (wtIsHttps() && !wtIsLocalEnv()));

        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        ini_set('session.cookie_httponly', '1');

        session_name('WT_SID');
        session_set_cookie_params([
            'lifetime' => (int)(wtEnv('SESSION_TTL_SECONDS', '28800') ?? 28800),
            'path' => '/',
            'secure' => $isSecure,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        @session_start();
    }
}

if (!function_exists('wtSanitizeUser')) {
    function wtSanitizeUser(array $row): array {
        return [
            'id' => (int)($row['id'] ?? 0),
            'username' => (string)($row['username'] ?? ''),
            'role' => strtolower((string)($row['role'] ?? 'user')) === 'admin' ? 'admin' : 'user',
            'full_name' => (string)($row['full_name'] ?? ''),
            'hourly_rate' => (string)($row['hourly_rate'] ?? '0.00'),
            'weekly_rate' => (string)($row['weekly_rate'] ?? '0.00'),
            'ot_rate' => (string)($row['ot_rate'] ?? '0.00'),
            'employee_type' => ($row['employee_type'] ?? 'Timed') === 'Fixed' ? 'Fixed' : 'Timed',
            'profile_picture' => $row['profile_picture'] ?? null,
            'email' => $row['email'] ?? null,
            'phone' => $row['phone'] ?? null,
            'address' => $row['address'] ?? null,
            'id_number' => $row['id_number'] ?? null,
            'sex' => $row['sex'] ?? null,
            'is_active' => isset($row['is_active']) ? (int)$row['is_active'] : 1,
            'leave_credits' => isset($row['leave_credits']) ? (float)$row['leave_credits'] : 0.0,
            'last_active' => $row['last_active'] ?? null,
            'created_at' => $row['created_at'] ?? null,
        ];
    }
}

if (!function_exists('wtExtractBearerToken')) {
    function wtExtractBearerToken(): ?string {
        $header = $_SERVER['HTTP_AUTHORIZATION']
            ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
            ?? '';

        if ($header === '' && function_exists('apache_request_headers')) {
            $headers = apache_request_headers();
            foreach ($headers as $k => $v) {
                if (strtolower($k) === 'authorization') {
                    $header = (string)$v;
                    break;
                }
            }
        }

        if (preg_match('/^Bearer\s+([a-f0-9]{64})$/i', trim($header), $m)) {
            return strtolower($m[1]);
        }
        return null;
    }
}

if (!function_exists('wtCreateAuthSession')) {
    function wtCreateAuthSession(PDO $conn, array $user): array {
        wtStartSecureSession();
        @session_regenerate_id(true);

        $ttl = max(300, (int)(wtEnv('SESSION_TTL_SECONDS', '28800') ?? 28800));
        $token = bin2hex(random_bytes(32));
        $tokenHash = hash('sha256', $token);
        $csrfToken = bin2hex(random_bytes(32));
        $expiresAt = date('Y-m-d H:i:s', time() + $ttl);
        $ip = substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45);
        $ua = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 500);

        $stmt = $conn->prepare("
            INSERT INTO user_sessions (user_id, token_hash, csrf_token, ip_address, user_agent, expires_at, last_used_at)
            VALUES (:user_id, :token_hash, :csrf_token, :ip, :ua, :expires_at, NOW())
        ");
        $stmt->execute([
            ':user_id' => (int)$user['id'],
            ':token_hash' => $tokenHash,
            ':csrf_token' => $csrfToken,
            ':ip' => $ip,
            ':ua' => $ua,
            ':expires_at' => $expiresAt,
        ]);

        $_SESSION['wt_user_id'] = (int)$user['id'];
        $_SESSION['wt_token_hash'] = $tokenHash;
        $_SESSION['wt_csrf_token'] = $csrfToken;
        $_SESSION['wt_expires_at'] = time() + $ttl;
        $_SESSION['wt_last_seen'] = time();

        return [
            'token' => $token,
            'csrf_token' => $csrfToken,
            'expires_in' => $ttl,
            'expires_at' => $expiresAt,
        ];
    }
}

if (!function_exists('wtGetAuthUser')) {
    function wtGetAuthUser(PDO $conn): ?array {
        static $resolved = false;
        static $cachedUser = null;
        if ($resolved) {
            return $cachedUser;
        }
        $resolved = true;

        $authMethod = null;
        $tokenHash = wtExtractBearerToken();
        if ($tokenHash !== null) {
            $tokenHash = hash('sha256', $tokenHash);
            $authMethod = 'bearer';
        } else {
            wtStartSecureSession();
            if (!empty($_SESSION['wt_token_hash']) && !empty($_SESSION['wt_user_id'])) {
                $idleMax = max(300, (int)(wtEnv('SESSION_IDLE_SECONDS', '7200') ?? 7200));
                if (time() > (int)($_SESSION['wt_expires_at'] ?? 0) || (time() - (int)($_SESSION['wt_last_seen'] ?? 0)) > $idleMax) {
                    $_SESSION = [];
                    @session_destroy();
                    return null;
                }
                $tokenHash = (string)$_SESSION['wt_token_hash'];
                $authMethod = 'cookie';
            }
        }

        if ($tokenHash === null) {
            return null;
        }

        $stmt = $conn->prepare("
            SELECT s.id AS session_id, s.csrf_token, s.expires_at,
                   u.id, u.username, u.role, u.full_name, u.hourly_rate, u.weekly_rate, u.ot_rate,
                   u.employee_type, u.profile_picture, u.email, u.phone, u.address, u.id_number,
                   u.sex, u.is_active, u.leave_credits, u.last_active, u.created_at
            FROM user_sessions s
            INNER JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = :token_hash
              AND s.revoked_at IS NULL
              AND s.expires_at > NOW()
              AND COALESCE(u.is_active, 1) = 1
            LIMIT 1
        ");
        $stmt->execute([':token_hash' => $tokenHash]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            return null;
        }

        if ($authMethod === 'cookie') {
            $_SESSION['wt_last_seen'] = time();
        }

        $user = wtSanitizeUser($row);
        $user['_auth_method'] = $authMethod;
        $user['_session_id'] = (int)$row['session_id'];
        $user['_csrf_token'] = (string)$row['csrf_token'];
        $cachedUser = $user;
        return $cachedUser;
    }
}

if (!function_exists('wtGetRequestCsrfToken')) {
    function wtGetRequestCsrfToken(): string {
        $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if ($token === '' && function_exists('apache_request_headers')) {
            foreach (apache_request_headers() as $k => $v) {
                if (strtolower($k) === 'x-csrf-token') {
                    $token = (string)$v;
                    break;
                }
            }
        }
        return trim($token);
    }
}

if (!function_exists('requireAuth')) {
    function requireAuth(PDO $conn, bool $checkCsrf = true): array {
        $user = wtGetAuthUser($conn);
        if (!$user) {
            wtJsonResponse([
                'status' => 'error',
                'message' => 'Authentication required. Please log in.',
            ], 401);
        }

        // Enforce CSRF token for cookie-authenticated state-changing requests
        $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
        $isSafe = in_array($method, ['GET', 'HEAD', 'OPTIONS'], true);
        if ($checkCsrf && !$isSafe && ($user['_auth_method'] ?? '') === 'cookie') {
            $provided = wtGetRequestCsrfToken();
            $expected = (string)($user['_csrf_token'] ?? '');
            if ($provided === '' || $expected === '' || !hash_equals($expected, $provided)) {
                wtJsonResponse([
                    'status' => 'error',
                    'message' => 'Invalid or missing CSRF token.',
                ], 403);
            }
        }

        return $user;
    }
}

if (!function_exists('requireAdmin')) {
    function requireAdmin(PDO $conn): array {
        $user = requireAuth($conn);
        if (($user['role'] ?? 'user') !== 'admin') {
            wtJsonResponse([
                'status' => 'error',
                'message' => 'Administrator privileges are required for this action.',
            ], 403);
        }
        return $user;
    }
}

if (!function_exists('requireOwnerOrAdmin')) {
    function requireOwnerOrAdmin(PDO $conn, int $targetUserId): array {
        $user = requireAuth($conn);
        if (($user['role'] ?? 'user') !== 'admin' && (int)$user['id'] !== $targetUserId) {
            wtJsonResponse([
                'status' => 'error',
                'message' => 'You are not authorized to access or modify this resource.',
            ], 403);
        }
        return $user;
    }
}

if (!function_exists('enforceHttpMethod')) {
    function enforceHttpMethod(array $allowed): void {
        $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
        $allowedUpper = array_map('strtoupper', $allowed);
        if (!in_array($method, $allowedUpper, true)) {
            if (!headers_sent()) {
                header('Allow: ' . implode(', ', $allowedUpper));
            }
            wtJsonResponse([
                'status' => 'error',
                'message' => 'Method not allowed.',
            ], 405);
        }
    }
}

if (!function_exists('wtRevokeCurrentSession')) {
    function wtRevokeCurrentSession(PDO $conn): void {
        $bearer = wtExtractBearerToken();
        $hashes = [];
        if ($bearer !== null) {
            $hashes[] = hash('sha256', $bearer);
        }
        wtStartSecureSession();
        if (!empty($_SESSION['wt_token_hash'])) {
            $hashes[] = (string)$_SESSION['wt_token_hash'];
        }
        foreach (array_unique($hashes) as $hash) {
            $stmt = $conn->prepare("UPDATE user_sessions SET revoked_at = NOW() WHERE token_hash = :hash AND revoked_at IS NULL");
            $stmt->execute([':hash' => $hash]);
        }
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => $params['path'],
                'domain' => $params['domain'],
                'secure' => $params['secure'],
                'httponly' => $params['httponly'],
                'samesite' => 'Lax',
            ]);
        }
        @session_destroy();
    }
}

if (!function_exists('wtRevokeAllUserSessions')) {
    function wtRevokeAllUserSessions(PDO $conn, int $userId, ?int $exceptSessionId = null): void {
        if ($exceptSessionId) {
            $stmt = $conn->prepare("UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = :uid AND id != :sid AND revoked_at IS NULL");
            $stmt->execute([':uid' => $userId, ':sid' => $exceptSessionId]);
        } else {
            $stmt = $conn->prepare("UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = :uid AND revoked_at IS NULL");
            $stmt->execute([':uid' => $userId]);
        }
    }
}

if (!function_exists('wtCheckLoginRateLimit')) {
    function wtCheckLoginRateLimit(PDO $conn, string $identifier, string $ip): array {
        $maxAttempts = max(3, (int)(wtEnv('AUTH_RATE_LIMIT_MAX', '10') ?? 10));
        $windowSec = max(60, (int)(wtEnv('AUTH_RATE_LIMIT_WINDOW', '900') ?? 900));
        $since = date('Y-m-d H:i:s', time() - $windowSec);
        $identNorm = strtolower(trim($identifier));

        $stmt = $conn->prepare("
            SELECT COUNT(*) AS cnt
            FROM login_attempts
            WHERE is_success = 0
              AND attempted_at >= :since
              AND (ip_address = :ip OR identifier = :identifier)
        ");
        $stmt->execute([
            ':since' => $since,
            ':ip' => $ip,
            ':identifier' => $identNorm,
        ]);
        $count = (int)($stmt->fetchColumn() ?: 0);

        return [
            'allowed' => $count < $maxAttempts,
            'retry_after' => $windowSec,
            'failed_count' => $count,
        ];
    }
}

if (!function_exists('wtRecordLoginAttempt')) {
    function wtRecordLoginAttempt(PDO $conn, string $identifier, string $ip, bool $success): void {
        try {
            $stmt = $conn->prepare("
                INSERT INTO login_attempts (identifier, ip_address, is_success, attempted_at)
                VALUES (:identifier, :ip, :success, NOW())
            ");
            $stmt->execute([
                ':identifier' => substr(strtolower(trim($identifier)), 0, 120),
                ':ip' => substr($ip, 0, 45),
                ':success' => $success ? 1 : 0,
            ]);
            // Opportunistic cleanup of old attempts (> 7 days)
            if (random_int(1, 50) === 1) {
                $conn->exec("DELETE FROM login_attempts WHERE attempted_at < DATE_SUB(NOW(), INTERVAL 7 DAY)");
            }
        } catch (Throwable $e) {
            error_log('[WT-AUTH] Failed recording login attempt: ' . $e->getMessage());
        }
    }
}

if (!function_exists('wtValidatePassword')) {
    function wtValidatePassword(string $password): ?string {
        if (strlen($password) < 10) {
            return 'Password must be at least 10 characters long.';
        }
        if (strlen($password) > 128) {
            return 'Password must be 128 characters or fewer.';
        }
        return null;
    }
}
