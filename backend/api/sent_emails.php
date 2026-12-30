<?php
// backend/api/sent_emails.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/upload.php';
require_once '../config/logger.php';

enforceHttpMethod(['GET', 'DELETE']);
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$baseSentDir = __DIR__ . '/../uploads/sent_emails';
wtEnsureSafeUploadDir($baseSentDir, true);

function getDownloadMimeType(string $filePath, string $type): string {
    if ($type === 'pdf') return 'application/pdf';
    if ($type === 'eml') return 'message/rfc822';
    if ($type === 'html') return 'text/html; charset=UTF-8';

    $ext = strtolower(pathinfo($filePath, PATHINFO_EXTENSION));
    $map = [
        'pdf' => 'application/pdf',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'png' => 'image/png',
        'gif' => 'image/gif',
        'webp' => 'image/webp',
        'txt' => 'text/plain; charset=UTF-8',
    ];
    if (isset($map[$ext])) {
        return $map[$ext];
    }
    return 'application/octet-stream';
}

try {
    $admin = requireAdmin($conn);

    if ($method === 'GET') {
        $action = $_GET['action'] ?? 'list';

        if ($action === 'download') {
            $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            $type = (string)($_GET['type'] ?? 'pdf');
            $inline = isset($_GET['inline']) && $_GET['inline'] === '1';

            if ($id <= 0 || !in_array($type, ['pdf', 'eml', 'html', 'attachment'], true)) {
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid download request.'], 400);
            }

            $stmt = $conn->prepare("SELECT * FROM sent_emails WHERE id = :id LIMIT 1");
            $stmt->execute([':id' => $id]);
            $email = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$email) {
                wtJsonResponse(['status' => 'error', 'message' => 'Sent email record not found.'], 404);
            }

            $relPath = null;
            $safeSubject = trim((string)preg_replace('/[^a-zA-Z0-9_-]+/', '_', substr((string)($email['subject'] ?? 'email'), 0, 40)), '_') ?: 'email';
            $downloadName = "{$safeSubject}_{$id}.{$type}";

            if ($type === 'pdf') {
                $relPath = $email['pdf_file_path'] ?? null;
            } elseif ($type === 'eml') {
                $relPath = $email['eml_file_path'] ?? null;
            } elseif ($type === 'html') {
                $relPath = $email['html_file_path'] ?? null;
            } elseif ($type === 'attachment') {
                $relPath = $email['attachment_path'] ?? null;
                $downloadName = $email['attachment_name'] ?: basename((string)$relPath);
            }

            $fullPath = wtResolveContainedFile($baseSentDir, (string)$relPath);
            if (!$fullPath) {
                wtJsonResponse(['status' => 'error', 'message' => 'Stored file not found on disk.'], 404);
            }

            $mime = getDownloadMimeType($fullPath, $type);
            // Force attachment disposition for HTML archives and non-PDF/image attachments to prevent origin XSS
            $ext = strtolower(pathinfo($fullPath, PATHINFO_EXTENSION));
            $safeInlineAllowed = ($type === 'pdf') || ($type === 'attachment' && in_array($ext, ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp'], true));
            $disposition = ($inline && $safeInlineAllowed) ? 'inline' : 'attachment';
            $safeHeaderName = str_replace(['"', "\r", "\n"], '', basename($downloadName));

            header("Content-Type: {$mime}");
            header("Content-Disposition: {$disposition}; filename=\"{$safeHeaderName}\"");
            header("Content-Length: " . filesize($fullPath));
            header("X-Content-Type-Options: nosniff");
            header("Cache-Control: private, no-store, max-age=0");
            header("Content-Security-Policy: sandbox; default-src 'none'");
            while (ob_get_level() > 0) {
                ob_end_clean();
            }
            readfile($fullPath);
            exit;
        }

        if ($action === 'detail') {
            $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            if ($id <= 0) {
                wtJsonResponse(['status' => 'error', 'message' => 'Email ID is required.'], 400);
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
                wtJsonResponse(['status' => 'error', 'message' => 'Sent email not found.'], 404);
            }

            $pdfPath = wtResolveContainedFile($baseSentDir, (string)($row['pdf_file_path'] ?? ''));
            $htmlPath = wtResolveContainedFile($baseSentDir, (string)($row['html_file_path'] ?? ''));
            $emlPath = wtResolveContainedFile($baseSentDir, (string)($row['eml_file_path'] ?? ''));
            $attPath = wtResolveContainedFile($baseSentDir, (string)($row['attachment_path'] ?? ''));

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

            wtJsonResponse(['status' => 'success', 'data' => $row]);
        }

        $folder = trim((string)($_GET['folder'] ?? ''));
        $fromEmail = trim((string)($_GET['from_email'] ?? ''));
        $search = trim((string)($_GET['search'] ?? ''));
        $hasAttachment = (string)($_GET['has_attachment'] ?? '');
        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = min(500, max(10, (int)($_GET['limit'] ?? 200)));
        $offset = ($page - 1) * $limit;

        $conditions = [];
        $params = [];

        if ($folder !== '' && $folder !== 'all') {
            $conditions[] = 'se.folder_path = :folder';
            $params[':folder'] = $folder;
        }
        if ($fromEmail !== '' && $fromEmail !== 'all') {
            $conditions[] = 'se.from_email = :from_email';
            $params[':from_email'] = $fromEmail;
        }
        if ($hasAttachment === '1' || $hasAttachment === 'true') {
            $conditions[] = "se.attachment_name IS NOT NULL AND se.attachment_name != ''";
        }
        if ($search !== '') {
            $conditions[] = '(se.recipient LIKE :search1 OR se.subject LIKE :search2 OR se.from_email LIKE :search3 OR se.attachment_name LIKE :search4 OR se.message_text LIKE :search5)';
            $like = '%' . $search . '%';
            $params[':search1'] = $like;
            $params[':search2'] = $like;
            $params[':search3'] = $like;
            $params[':search4'] = $like;
            $params[':search5'] = $like;
        }

        $whereSql = !empty($conditions) ? (' WHERE ' . implode(' AND ', $conditions)) : '';

        $countStmt = $conn->prepare("SELECT COUNT(*) FROM sent_emails se{$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $query = "
            SELECT se.id, se.sent_by, u.full_name AS sender_name, se.from_email, se.recipient,
                   se.subject, se.message_text, se.folder_path, se.pdf_file_path, se.html_file_path, se.eml_file_path,
                   se.file_size, se.attachment_name, se.attachment_path, se.attachment_size,
                   se.status, se.created_at
            FROM sent_emails se
            LEFT JOIN users u ON se.sent_by = u.id
            {$whereSql}
            ORDER BY se.created_at DESC, se.id DESC
            LIMIT {$limit} OFFSET {$offset}
        ";
        $stmt = $conn->prepare($query);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        foreach ($rows as &$row) {
            $row['pdf_exists'] = wtResolveContainedFile($baseSentDir, (string)($row['pdf_file_path'] ?? '')) !== null;
            $row['html_exists'] = wtResolveContainedFile($baseSentDir, (string)($row['html_file_path'] ?? '')) !== null;
            $row['eml_exists'] = wtResolveContainedFile($baseSentDir, (string)($row['eml_file_path'] ?? '')) !== null;
            $row['attachment_exists'] = wtResolveContainedFile($baseSentDir, (string)($row['attachment_path'] ?? '')) !== null;
        }
        unset($row);

        $folders = $conn->query("
            SELECT folder_path,
                   COUNT(*) AS file_count,
                   SUM(CASE WHEN attachment_name IS NOT NULL AND attachment_name != '' THEN 1 ELSE 0 END) AS attachment_count,
                   COALESCE(SUM(file_size + attachment_size), 0) AS total_size
            FROM sent_emails
            GROUP BY folder_path
            ORDER BY folder_path DESC
        ")->fetchAll(PDO::FETCH_ASSOC);

        $senders = $conn->query("SELECT DISTINCT from_email FROM sent_emails ORDER BY from_email ASC")->fetchAll(PDO::FETCH_COLUMN);

        $totals = $conn->query("
            SELECT COUNT(*) AS total_emails,
                   SUM(CASE WHEN attachment_name IS NOT NULL AND attachment_name != '' THEN 1 ELSE 0 END) AS total_attachments,
                   COALESCE(SUM(file_size + attachment_size), 0) AS total_bytes
            FROM sent_emails
        ")->fetch(PDO::FETCH_ASSOC);

        wtJsonResponse([
            'status' => 'success',
            'data' => $rows,
            'folders' => $folders,
            'senders' => $senders,
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'total_pages' => (int)ceil($total / max(1, $limit)),
            ],
            'storage_info' => [
                'directory' => 'backend/uploads/sent_emails',
                'total_emails' => (int)($totals['total_emails'] ?? 0),
                'total_attachments' => (int)($totals['total_attachments'] ?? 0),
                'total_bytes' => (int)($totals['total_bytes'] ?? 0),
            ],
        ]);
    }

    if ($method === 'DELETE') {
        $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
        if ($id <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Email ID is required.'], 400);
        }

        $conn->beginTransaction();
        $stmt = $conn->prepare("SELECT * FROM sent_emails WHERE id = :id LIMIT 1");
        $stmt->execute([':id' => $id]);
        $record = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$record) {
            $conn->rollBack();
            wtJsonResponse(['status' => 'error', 'message' => 'Sent email record not found.'], 404);
        }

        $conn->prepare("DELETE FROM sent_emails WHERE id = :id")->execute([':id' => $id]);
        $conn->commit();

        foreach (['pdf_file_path', 'html_file_path', 'eml_file_path', 'attachment_path'] as $col) {
            $resolved = wtResolveContainedFile($baseSentDir, (string)($record[$col] ?? ''));
            if ($resolved && is_file($resolved)) {
                @unlink($resolved);
            }
        }

        logAction(
            $conn,
            $admin['id'],
            'DELETE_SENT_EMAIL',
            "Deleted archived sent email #{$id} to {$record['recipient']} (Subject: {$record['subject']})."
        );

        wtJsonResponse(['status' => 'success', 'message' => 'Sent email and stored files deleted successfully.']);
    }
} catch (Throwable $e) {
    if (isset($conn) && $conn instanceof PDO && $conn->inTransaction()) {
        $conn->rollBack();
    }
    wtServerError($e, 'Could not process sent emails request.');
}
