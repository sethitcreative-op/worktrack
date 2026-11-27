<?php
require_once '../config/cors.php';
require_once '../config/database.php';

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    // Only admins should ideally fetch logs, maybe add token validation if token logic exists
    // For now, this just fetches the logs
    
    // Ensure table exists for safety
    $createTableQuery = "CREATE TABLE IF NOT EXISTS system_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT,
        action VARCHAR(50) NOT NULL,
        description TEXT,
        ip_address VARCHAR(45) NULL,
        user_agent TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    )";
    $conn->exec($createTableQuery);

    // Check if an action filter is provided
    $action_filter = isset($_GET['action']) ? $_GET['action'] : '';
    $user_filter = isset($_GET['user_id']) ? $_GET['user_id'] : '';
    
    $query = "SELECT l.*, TRIM(u.full_name) as user_name FROM system_logs l LEFT JOIN users u ON l.user_id = u.id";
    $conditions = [];
    $params = [];
    
    if ($action_filter) {
        $conditions[] = "l.action = :action";
        $params[':action'] = $action_filter;
    }
    
    if ($user_filter) {
        $conditions[] = "l.user_id = :user_id";
        $params[':user_id'] = $user_filter;
    }
    
    if (count($conditions) > 0) {
        $query .= " WHERE " . implode(" AND ", $conditions);
    }
    
    $query .= " ORDER BY l.created_at DESC LIMIT 500";
    
    $stmt = $conn->prepare($query);
    foreach($params as $key => &$val) {
        $stmt->bindParam($key, $val);
    }
    
    $stmt->execute();
    $logs = $stmt->fetchAll(PDO::FETCH_ASSOC);

    // Build user ID -> name lookup so legacy descriptions referencing "user ID X" / "Employee ID X" show names too
    $userNamesById = [];
    try {
        $userStmt = $conn->query("SELECT id, TRIM(full_name) AS full_name FROM users");
        foreach ($userStmt->fetchAll(PDO::FETCH_ASSOC) as $uRow) {
            if (!empty($uRow['full_name'])) {
                $userNamesById[(string)$uRow['id']] = $uRow['full_name'];
            }
        }
    } catch (Throwable $e) {
        // Non-fatal: fall back to raw descriptions
    }

    foreach ($logs as &$log) {
        if (!empty($log['user_name'])) {
            $log['user_name'] = trim($log['user_name']);
        }
        $desc = (string)($log['description'] ?? '');
        $desc = preg_replace('/\s+/', ' ', trim($desc));
        $desc = str_replace(' .', '.', $desc);
        $desc = str_replace(
            ['permanent_delete', 'soft_delete'],
            ['permanent delete', 'soft delete'],
            $desc
        );
        if (!empty($userNamesById)) {
            $desc = preg_replace_callback('/\b(user|Employee) ID (\d+)\b/', function ($m) use ($userNamesById) {
                $id = $m[2];
                if (isset($userNamesById[$id])) {
                    return $userNamesById[$id] . " (ID: {$id})";
                }
                return $m[0];
            }, $desc);
        }
        $log['description'] = $desc;
    }
    unset($log);
    
    echo json_encode(["status" => "success", "data" => $logs]);
} elseif ($method === 'POST') {
    require_once '../config/logger.php';
    $data = json_decode(file_get_contents("php://input"));
    $user_id = $data->user_id ?? 0;
    $action = $data->action ?? '';
    $description = $data->description ?? '';

    if (!$user_id || !$action || !$description) {
        echo json_encode(["status" => "error", "message" => "Missing parameters for logging"]);
        exit;
    }

    $success = logAction($conn, $user_id, $action, $description);
    if ($success) {
        echo json_encode(["status" => "success", "message" => "Log saved"]);
    } else {
        echo json_encode(["status" => "error", "message" => "Failed to save log"]);
    }
} else {
    echo json_encode(["status" => "error", "message" => "Method not allowed"]);
}
?>
