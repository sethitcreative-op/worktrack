<?php
// backend/api/logs.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/logger.php';

enforceHttpMethod(['GET', 'POST']);
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

try {
    if ($method === 'GET') {
        requireAdmin($conn);

        $action_filter = trim((string)($_GET['action'] ?? ''));
        $user_filter = isset($_GET['user_id']) && $_GET['user_id'] !== '' ? (int)$_GET['user_id'] : 0;
        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = min(500, max(10, (int)($_GET['limit'] ?? 200)));
        $offset = ($page - 1) * $limit;

        $conditions = [];
        $params = [];

        if ($action_filter !== '') {
            $conditions[] = 'l.action = :action';
            $params[':action'] = $action_filter;
        }
        if ($user_filter > 0) {
            $conditions[] = 'l.user_id = :user_id';
            $params[':user_id'] = $user_filter;
        }

        $whereSql = !empty($conditions) ? (' WHERE ' . implode(' AND ', $conditions)) : '';

        $countStmt = $conn->prepare("SELECT COUNT(*) FROM system_logs l{$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $query = "
            SELECT l.*, TRIM(u.full_name) AS user_name
            FROM system_logs l
            LEFT JOIN users u ON l.user_id = u.id
            {$whereSql}
            ORDER BY l.created_at DESC, l.id DESC
            LIMIT {$limit} OFFSET {$offset}
        ";
        $stmt = $conn->prepare($query);
        $stmt->execute($params);
        $logs = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $userNamesById = [];
        $userStmt = $conn->query("SELECT id, TRIM(full_name) AS full_name FROM users");
        foreach ($userStmt->fetchAll(PDO::FETCH_ASSOC) as $uRow) {
            if (!empty($uRow['full_name'])) {
                $userNamesById[(string)$uRow['id']] = $uRow['full_name'];
            }
        }

        foreach ($logs as &$log) {
            if (!empty($log['user_name'])) {
                $log['user_name'] = trim($log['user_name']);
            }
            $desc = (string)($log['description'] ?? '');
            $desc = preg_replace('/\s+/', ' ', trim($desc));
            $desc = str_replace(' .', '.', (string)$desc);
            $desc = str_replace(['permanent_delete', 'soft_delete'], ['permanent delete', 'soft delete'], $desc);
            if (!empty($userNamesById)) {
                $desc = preg_replace_callback('/\b(user|Employee) ID (\d+)\b/', static function ($m) use ($userNamesById) {
                    $id = $m[2];
                    return isset($userNamesById[$id]) ? ($userNamesById[$id] . " (ID: {$id})") : $m[0];
                }, $desc);
            }
            $log['description'] = $desc;
        }
        unset($log);

        wtJsonResponse([
            'status' => 'success',
            'data' => $logs,
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'total_pages' => (int)ceil($total / max(1, $limit)),
            ],
        ]);
    }

    if ($method === 'POST') {
        $authUser = requireAuth($conn);
        $data = json_decode((string)file_get_contents('php://input'));
        $action = strtoupper(trim((string)($data->action ?? '')));
        $description = trim((string)($data->description ?? ''));

        // Allowlist of client-reportable UI events only; actor ID always comes from session
        $allowedClientActions = [
            'EXPORT_PDF',
            'EXPORT_CSV',
            'VIEW_REPORT',
            'DOWNLOAD_FILE',
            'PRINT_REPORT',
        ];
        if (!in_array($action, $allowedClientActions, true) || $description === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Invalid or disallowed audit log event.'], 400);
        }

        $safeDesc = substr($description, 0, 500);
        $ok = logAction($conn, $authUser['id'], $action, $safeDesc);
        if ($ok) {
            wtJsonResponse(['status' => 'success', 'message' => 'Log saved.']);
        }
        wtJsonResponse(['status' => 'error', 'message' => 'Failed to save log.'], 500);
    }
} catch (Throwable $e) {
    wtServerError($e, 'Could not process system logs request.');
}
