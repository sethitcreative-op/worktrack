<?php
// backend/api/sent_emails.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/logger.php';

$method = $_SERVER['REQUEST_METHOD'];
$baseSentDir = __DIR__ . '/../uploads/sent_emails';

if (!file_exists($baseSentDir)) {
    @mkdir($baseSentDir, 0777, true);
}

/**
 * Self-healing schema guard so sent_emails works even if database.php hasn't run migrations yet.
 */
function ensureSentEmailsTable($conn) {
    static $done = false;
    if ($done) return;
    $conn->exec("
        CREATE TABLE IF NOT EXISTS sent_emails (
            id INT(11) NOT NULL AUTO_INCREMENT,
            sent_by INT(11) NULL,
            from_email VARCHAR(255) NOT NULL,
            recipient TEXT NOT NULL,
            subject VARCHAR(500) NOT NULL,
            message_html MEDIUMTEXT NULL,
            message_text MEDIUMTEXT NULL,
            folder_path VARCHAR(100) NOT NULL,
            pdf_file_path VARCHAR(500) NULL,
            html_file_path VARCHAR(500) NULL,
            eml_file_path VARCHAR(500) NULL,
            file_size INT(11) NOT NULL DEFAULT 0,
            attachment_name VARCHAR(255) NULL,
            attachment_path VARCHAR(500) NULL,
            attachment_size INT(11) NOT NULL DEFAULT 0,
            status VARCHAR(50) NOT NULL DEFAULT 'sent',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_sent_emails_folder (folder_path),
            KEY idx_sent_emails_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    ");
    try {
        $conn->exec("ALTER TABLE sent_emails ADD COLUMN pdf_file_path VARCHAR(500) NULL AFTER folder_path");
    } catch (Throwable $e) {}
    $done = true;
}

/**
 * Safely resolve a relative path inside the sent_emails storage directory.
 */
function resolveSentEmailPath($baseDir, $relativePath) {
    if (empty($relativePath)) {
        return null;
    }
    $cleanRel = str_replace(['\\', "\0"], ['/', ''], ltrim($relativePath, '/\\'));
    if (strpos($cleanRel, '..') !== false) {
        return null;
    }
    $realBase = realpath($baseDir);
    if ($realBase === false) {
        return null;
    }
    $candidate = $realBase . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $cleanRel);
    $realCandidate = realpath($candidate);
    if ($realCandidate === false) {
        return null;
    }
    if (strpos($realCandidate, $realBase . DIRECTORY_SEPARATOR) !== 0) {
        return null;
    }
    return is_file($realCandidate) ? $realCandidate : null;
}

/**
 * Determine MIME type for stored attachment or email archive file.
 */
function getDownloadMimeType($filePath, $type) {
    if ($type === 'pdf') {
        return 'application/pdf';
    }
    if ($type === 'eml') {
        return 'message/rfc822';
    }
    if ($type === 'html') {
        return 'text/html; charset=UTF-8';
    }
    $ext = strtolower(pathinfo($filePath, PATHINFO_EXTENSION));
    $map = [
        'pdf'  => 'application/pdf',
        'jpg'  => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'png'  => 'image/png',
        'gif'  => 'image/gif',
        'webp' => 'image/webp',
        'txt'  => 'text/plain; charset=UTF-8',
    ];
    if (isset($map[$ext])) {
        return $map[$ext];
    }
    if (function_exists('mime_content_type')) {
        $detected = @mime_content_type($filePath);
        if ($detected) {
            return $detected;
        }
    }
    return 'application/octet-stream';
}

try {
    ensureSentEmailsTable($conn);

    if ($method === 'GET') {
    $action = $_GET['action'] ?? 'list';

    if ($action === 'download') {
        $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
        $type = $_GET['type'] ?? 'pdf';
        $inline = isset($_GET['inline']) && $_GET['inline'] === '1';

        if (!$id || !in_array($type, ['pdf', 'eml', 'html', 'attachment'], true)) {
            header("Content-Type: application/json");
            http_response_code(400);
            echo json_encode(["status" => "error", "message" => "Invalid download request."]);
            exit;
        }

        $stmt = $conn->prepare("SELECT * FROM sent_emails WHERE id = :id LIMIT 1");
        $stmt->execute([':id' => $id]);
        $email = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$email) {
            header("Content-Type: application/json");
            http_response_code(404);
            echo json_encode(["status" => "error", "message" => "Sent email record not found."]);
            exit;
        }

        $relPath = null;
        $downloadName = "email_{$id}.{$type}";

        if ($type === 'pdf') {
            $relPath = $email['pdf_file_path'] ?? null;
            $safeSubject = preg_replace('/[^a-zA-Z0-9_-]+/', '_', substr($email['subject'] ?? 'email', 0, 40));
            $downloadName = trim($safeSubject, '_') . "_{$id}.pdf";
        } elseif ($type === 'eml') {
            $relPath = $email['eml_file_path'];
            $safeSubject = preg_replace('/[^a-zA-Z0-9_-]+/', '_', substr($email['subject'] ?? 'email', 0, 40));
            $downloadName = trim($safeSubject, '_') . "_{$id}.eml";
        } elseif ($type === 'html') {
            $relPath = $email['html_file_path'];
            $safeSubject = preg_replace('/[^a-zA-Z0-9_-]+/', '_', substr($email['subject'] ?? 'email', 0, 40));
            $downloadName = trim($safeSubject, '_') . "_{$id}.html";
        } elseif ($type === 'attachment') {
            $relPath = $email['attachment_path'];
            $downloadName = $email['attachment_name'] ?: basename((string)$relPath);
        }

        $fullPath = resolveSentEmailPath($baseSentDir, $relPath);
        if (!$fullPath) {
            header("Content-Type: application/json");
            http_response_code(404);
            echo json_encode(["status" => "error", "message" => "Stored file not found on disk."]);
            exit;
        }

        $mime = getDownloadMimeType($fullPath, $type);
        $disposition = ($inline && in_array($type, ['pdf', 'attachment'], true)) ? 'inline' : 'attachment';
        $safeHeaderName = str_replace(['"', "\r", "\n"], '', basename($downloadName));

        header("Content-Type: {$mime}");
        header("Content-Disposition: {$disposition}; filename=\"{$safeHeaderName}\"");
        header("Content-Length: " . filesize($fullPath));
        header("X-Content-Type-Options: nosniff");
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        readfile($fullPath);
        exit;
    }

    header("Content-Type: application/json");

    if ($action === 'detail') {
        $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
        if (!$id) {
            echo json_encode(["status" => "error", "message" => "Email ID is required."]);
            exit;
        }

        $stmt = $conn->prepare("
            SELECT se.*, u.full_name AS sender_name
            FROM sent_emails se
            LEFT JOIN users u ON se.sent_by = u.id
            WHERE se.id = :id
            LIMIT 1
        ");
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            echo json_encode(["status" => "error", "message" => "Sent email not found."]);
            exit;
        }

        $pdfPath = resolveSentEmailPath($baseSentDir, $row['pdf_file_path'] ?? '');
        $htmlPath = resolveSentEmailPath($baseSentDir, $row['html_file_path'] ?? '');
        $emlPath = resolveSentEmailPath($baseSentDir, $row['eml_file_path'] ?? '');
        $attPath = resolveSentEmailPath($baseSentDir, $row['attachment_path'] ?? '');

        if ($htmlPath) {
            $diskHtml = @file_get_contents($htmlPath);
            if ($diskHtml !== false) {
                $row['message_html'] = $diskHtml;
            }
        }

        $row['pdf_exists'] = $pdfPath !== null;
        $row['html_exists'] = $htmlPath !== null;
        $row['eml_exists'] = $emlPath !== null;
        $row['attachment_exists'] = $attPath !== null;

        echo json_encode(["status" => "success", "data" => $row]);
        exit;
    }

    // Default: list emails + folder tree + storage metrics
    $folder = trim($_GET['folder'] ?? '');
    $fromEmail = trim($_GET['from_email'] ?? '');
    $search = trim($_GET['search'] ?? '');
    $hasAttachment = $_GET['has_attachment'] ?? '';

    $query = "
        SELECT se.id, se.sent_by, u.full_name AS sender_name, se.from_email, se.recipient,
               se.subject, se.message_text, se.folder_path, se.pdf_file_path, se.html_file_path, se.eml_file_path,
               se.file_size, se.attachment_name, se.attachment_path, se.attachment_size,
               se.status, se.created_at
        FROM sent_emails se
        LEFT JOIN users u ON se.sent_by = u.id
    ";
    $conditions = [];
    $params = [];

    if ($folder !== '' && $folder !== 'all') {
        $conditions[] = "se.folder_path = :folder";
        $params[':folder'] = $folder;
    }
    if ($fromEmail !== '' && $fromEmail !== 'all') {
        $conditions[] = "se.from_email = :from_email";
        $params[':from_email'] = $fromEmail;
    }
    if ($hasAttachment === '1' || $hasAttachment === 'true') {
        $conditions[] = "se.attachment_name IS NOT NULL AND se.attachment_name != ''";
    }
    if ($search !== '') {
        $conditions[] = "(se.recipient LIKE :search OR se.subject LIKE :search OR se.from_email LIKE :search OR se.attachment_name LIKE :search OR se.message_text LIKE :search)";
        $params[':search'] = '%' . $search . '%';
    }

    if (!empty($conditions)) {
        $query .= " WHERE " . implode(" AND ", $conditions);
    }

    $query .= " ORDER BY se.created_at DESC, se.id DESC LIMIT 500";

    $stmt = $conn->prepare($query);
    $stmt->execute($params);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    foreach ($rows as &$row) {
        $row['pdf_exists'] = resolveSentEmailPath($baseSentDir, $row['pdf_file_path'] ?? '') !== null;
        $row['html_exists'] = resolveSentEmailPath($baseSentDir, $row['html_file_path'] ?? '') !== null;
        $row['eml_exists'] = resolveSentEmailPath($baseSentDir, $row['eml_file_path'] ?? '') !== null;
        $row['attachment_exists'] = resolveSentEmailPath($baseSentDir, $row['attachment_path'] ?? '') !== null;
    }
    unset($row);

    // Aggregate folder structure
    $folderStmt = $conn->query("
        SELECT folder_path,
               COUNT(*) AS file_count,
               SUM(CASE WHEN attachment_name IS NOT NULL AND attachment_name != '' THEN 1 ELSE 0 END) AS attachment_count,
               COALESCE(SUM(file_size + attachment_size), 0) AS total_size
        FROM sent_emails
        GROUP BY folder_path
        ORDER BY folder_path DESC
    ");
    $folders = $folderStmt->fetchAll(PDO::FETCH_ASSOC);

    $sendersStmt = $conn->query("SELECT DISTINCT from_email FROM sent_emails ORDER BY from_email ASC");
    $senders = $sendersStmt->fetchAll(PDO::FETCH_COLUMN);

    $totalsStmt = $conn->query("
        SELECT COUNT(*) AS total_emails,
               SUM(CASE WHEN attachment_name IS NOT NULL AND attachment_name != '' THEN 1 ELSE 0 END) AS total_attachments,
               COALESCE(SUM(file_size + attachment_size), 0) AS total_bytes
        FROM sent_emails
    ");
    $totals = $totalsStmt->fetch(PDO::FETCH_ASSOC);

    echo json_encode([
        "status" => "success",
        "data" => $rows,
        "folders" => $folders,
        "senders" => $senders,
        "storage_info" => [
            "directory" => "backend/uploads/sent_emails",
            "total_emails" => (int)($totals['total_emails'] ?? 0),
            "total_attachments" => (int)($totals['total_attachments'] ?? 0),
            "total_bytes" => (int)($totals['total_bytes'] ?? 0),
        ]
    ]);
    exit;
}

if ($method === 'DELETE') {
    header("Content-Type: application/json");
    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    $userId = isset($_GET['user_id']) ? (int)$_GET['user_id'] : 0;

    if (!$id) {
        echo json_encode(["status" => "error", "message" => "Email ID is required."]);
        exit;
    }

    $stmt = $conn->prepare("SELECT * FROM sent_emails WHERE id = :id LIMIT 1");
    $stmt->execute([':id' => $id]);
    $record = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$record) {
        echo json_encode(["status" => "error", "message" => "Sent email record not found."]);
        exit;
    }

    $delStmt = $conn->prepare("DELETE FROM sent_emails WHERE id = :id");
    $delStmt->execute([':id' => $id]);

    foreach (['pdf_file_path', 'html_file_path', 'eml_file_path', 'attachment_path'] as $col) {
        $resolved = resolveSentEmailPath($baseSentDir, $record[$col] ?? '');
        if ($resolved && file_exists($resolved)) {
            @unlink($resolved);
        }
    }

    if ($userId > 0) {
        logAction(
            $conn,
            $userId,
            'DELETE_SENT_EMAIL',
            "Deleted archived sent email #{$id} to {$record['recipient']} (Subject: {$record['subject']})."
        );
    }

    echo json_encode(["status" => "success", "message" => "Sent email and stored files deleted successfully."]);
    exit;
}

    header("Content-Type: application/json");
    echo json_encode(["status" => "error", "message" => "Method not allowed."]);
} catch (Throwable $e) {
    if (!headers_sent()) {
        header("Content-Type: application/json");
        http_response_code(500);
    }
    echo json_encode(["status" => "error", "message" => "Server error: " . $e->getMessage()]);
}
?>
