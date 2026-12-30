<?php
// backend/config/env.php
// Lightweight .env loader (checks outside-webroot config first, then project root .env).

if (!function_exists('loadWorktrackEnv')) {
    function loadWorktrackEnv(): void {
        static $loaded = false;
        if ($loaded) return;
        $loaded = true;

        $candidates = [
            dirname(__DIR__, 3) . '/worktrack.env',
            dirname(__DIR__, 2) . '/.env',
        ];

        foreach ($candidates as $path) {
            if (!is_file($path) || !is_readable($path)) {
                continue;
            }
            $lines = @file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            if (!is_array($lines)) {
                continue;
            }
            foreach ($lines as $line) {
                $trimmed = trim($line);
                if ($trimmed === '' || str_starts_with($trimmed, '#')) {
                    continue;
                }
                $eqPos = strpos($trimmed, '=');
                if ($eqPos === false) {
                    continue;
                }
                $key = trim(substr($trimmed, 0, $eqPos));
                $val = trim(substr($trimmed, $eqPos + 1));
                if ($key === '') {
                    continue;
                }
                if (strlen($val) >= 2) {
                    $first = $val[0];
                    $last = $val[strlen($val) - 1];
                    if (($first === '"' && $last === '"') || ($first === "'" && $last === "'")) {
                        $val = substr($val, 1, -1);
                    }
                }
                if (getenv($key) === false && !array_key_exists($key, $_ENV)) {
                    $_ENV[$key] = $val;
                    $_SERVER[$key] = $val;
                    @putenv("{$key}={$val}");
                }
            }
            break;
        }
    }
}

if (!function_exists('wtEnv')) {
    function wtEnv(string $key, ?string $default = null): ?string {
        loadWorktrackEnv();
        $val = $_ENV[$key] ?? $_SERVER[$key] ?? getenv($key);
        if ($val === false || $val === null || $val === '') {
            return $default;
        }
        return (string)$val;
    }
}

if (!function_exists('wtIsLocalEnv')) {
    function wtIsLocalEnv(): bool {
        $appEnv = strtolower((string)wtEnv('APP_ENV', ''));
        if ($appEnv === 'production') {
            return false;
        }
        if (in_array($appEnv, ['local', 'development', 'dev'], true)) {
            return true;
        }
        $host = strtolower((string)($_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? ''));
        $hostOnly = explode(':', $host)[0];
        if (in_array($hostOnly, ['localhost', '127.0.0.1', '::1'], true) || str_starts_with($hostOnly, '192.168.') || str_starts_with($hostOnly, '10.')) {
            return true;
        }
        return PHP_SAPI === 'cli' && is_dir('C:\\xampp');
    }
}

if (!function_exists('wtIsHttps')) {
    function wtIsHttps(): bool {
        if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') {
            return true;
        }
        if (!empty($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string)$_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https') {
            return true;
        }
        return isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443;
    }
}

if (!function_exists('wtPrivateStorageDir')) {
    function wtPrivateStorageDir(string $subdir = ''): string {
        $configured = wtEnv('PRIVATE_STORAGE_DIR', '');
        $base = $configured !== null && $configured !== ''
            ? rtrim($configured, '/\\')
            : dirname(__DIR__) . '/storage';
        $dir = $subdir !== '' ? $base . '/' . trim($subdir, '/\\') : $base;
        if (!is_dir($dir)) {
            @mkdir($dir, 0755, true);
        }
        return $dir;
    }
}

loadWorktrackEnv();
