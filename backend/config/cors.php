<?php
// backend/config/cors.php
require_once __DIR__ . '/bootstrap.php';

$wtOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';
$wtAllowedRaw = wtEnv('CORS_ALLOWED_ORIGINS', '');

if ($wtAllowedRaw !== null && trim($wtAllowedRaw) !== '') {
    $wtAllowedOrigins = array_values(array_filter(array_map('trim', explode(',', $wtAllowedRaw))));
} elseif (wtIsLocalEnv()) {
    $wtAllowedOrigins = [
        'http://localhost',
        'http://localhost:5173',
        'http://localhost:5174',
        'http://localhost:3000',
        'http://127.0.0.1',
        'http://127.0.0.1:5173',
    ];
} else {
    $wtAllowedOrigins = [
        'https://impactprophcrm.com',
        'https://www.impactprophcrm.com',
    ];
}

if ($wtOrigin !== '' && in_array($wtOrigin, $wtAllowedOrigins, true)) {
    header("Access-Control-Allow-Origin: {$wtOrigin}");
    header('Access-Control-Allow-Credentials: true');
    header('Vary: Origin');
} elseif ($wtOrigin !== '') {
    header('Vary: Origin');
}

header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, X-CSRF-Token');
header('Access-Control-Max-Age: 600');

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(204);
    exit;
}
