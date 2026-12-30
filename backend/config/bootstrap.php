<?php
// backend/config/bootstrap.php
// Centralized runtime hardening, error logging, and safe JSON error responses.

require_once __DIR__ . '/env.php';

date_default_timezone_set('America/New_York');

ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);

$wtLogDir = wtPrivateStorageDir('logs');
$wtLogFile = $wtLogDir . '/php_error.log';
if (is_dir($wtLogDir) && is_writable($wtLogDir)) {
    ini_set('error_log', $wtLogFile);
}

if (!function_exists('wtJsonResponse')) {
    function wtJsonResponse(array $payload, int $statusCode = 200): void {
        if (!headers_sent()) {
            http_response_code($statusCode);
            header('Content-Type: application/json; charset=UTF-8');
        }
        echo json_encode($payload);
        exit;
    }
}

if (!function_exists('wtServerError')) {
    function wtServerError(Throwable $e, string $publicMessage = 'An unexpected server error occurred.'): void {
        $refId = bin2hex(random_bytes(4));
        error_log("[WT-ERR:{$refId}] " . get_class($e) . ': ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
        wtJsonResponse([
            'status' => 'error',
            'message' => "{$publicMessage} (Ref: {$refId})",
            'ref' => $refId,
        ], 500);
    }
}

if (PHP_SAPI !== 'cli' && !headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('Content-Type: application/json; charset=UTF-8');
}

set_exception_handler(static function (Throwable $e): void {
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, "[WT-CLI-ERR] " . $e->getMessage() . PHP_EOL);
        exit(1);
    }
    wtServerError($e);
});
