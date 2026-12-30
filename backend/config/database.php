<?php
// backend/config/database.php
// Loads DB credentials exclusively from environment / .env config.
// No hardcoded production passwords, no credential fallback switching, no runtime DDL.

require_once __DIR__ . '/bootstrap.php';

$host = wtEnv('DB_HOST', 'localhost');
$port = (int)(wtEnv('DB_PORT', '3306') ?? 3306);
$db_name = wtEnv('DB_NAME', 'u416162286_ems_db');

if (wtIsLocalEnv()) {
    $username = wtEnv('DB_USER', 'root');
    $password = wtEnv('DB_PASS') ?? '';
} else {
    $username = wtEnv('DB_USER', '');
    $password = wtEnv('DB_PASS', '');
    if ($username === '' || $password === '') {
        error_log('[WT-DB] Production DB_USER / DB_PASS environment variables are not configured.');
        wtJsonResponse([
            'status' => 'error',
            'message' => 'Service is temporarily unavailable due to configuration error.',
        ], 503);
    }
}

try {
    $dsn = "mysql:host={$host};port={$port};dbname={$db_name};charset=utf8mb4";
    $conn = new PDO($dsn, $username, $password, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);

    // Set MySQL timezone to match PHP America/New_York timezone
    $offset = (new DateTime())->format('P');
    $conn->exec("SET time_zone = '{$offset}';");
} catch (PDOException $exception) {
    $refId = bin2hex(random_bytes(4));
    error_log("[WT-DB:{$refId}] Connection failed: " . $exception->getMessage());
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, "Database connection failed (Ref: {$refId})\n");
        exit(1);
    }
    wtJsonResponse([
        'status' => 'error',
        'message' => "Database service unavailable. (Ref: {$refId})",
        'ref' => $refId,
    ], 500);
}
