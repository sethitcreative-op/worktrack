<?php
// backend/api/government_ids.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/upload.php';
require_once '../config/logger.php';

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
enforceHttpMethod(['GET', 'POST', 'DELETE']);

function wtResolveGovIdFile(string $storedPath): ?string {
    $filename = basename(str_replace(['\\', "\0"], ['/', ''], $storedPath));
    if ($filename === '' || str_contains($filename, '..')) {
        return null;
    }
    return wtResolveContainedFile(wtPrivateStorageDir('gov_ids'), $filename);
}

function wtDetectGovIdMime(string $fullPath): string {
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = strtolower((string)$finfo->file($fullPath));
    $allowed = wtAllowedGovIdMimes();
    return isset($allowed[$mime]) ? $mime : 'application/octet-stream';
}

try {
    if ($method === 'GET') {
        $action = $_GET['action'] ?? 'list';

        if ($action === 'file') {
            $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            if ($id <= 0) {
                wtJsonResponse(['status' => 'error', 'message' => 'Government ID record ID is required.'], 400);
            }
            $stmt = $conn->prepare("SELECT id, user_id, id_type, file_path FROM government_ids WHERE id = :id LIMIT 1");
            $stmt->execute([':id' => $id]);
            $record = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$record) {
                wtJsonResponse(['status' => 'error', 'message' => 'Record not found.'], 404);
            }

            requireOwnerOrAdmin($conn, (int)$record['user_id']);

            $fullPath = wtResolveGovIdFile((string)$record['file_path']);
            if (!$fullPath) {
                wtJsonResponse(['status' => 'error', 'message' => 'Document file not found.'], 404);
            }

            $mime = wtDetectGovIdMime($fullPath);
            $safeName = preg_replace('/[^a-zA-Z0-9._-]/', '_', basename($fullPath));

            header("Content-Type: {$mime}");
            header("Content-Disposition: inline; filename=\"{$safeName}\"");
            header("Content-Length: " . filesize($fullPath));
            header("X-Content-Type-Options: nosniff");
            header("Cache-Control: private, no-store, max-age=0");
            header("Content-Security-Policy: sandbox");
            while (ob_get_level() > 0) {
                ob_end_clean();
            }
            readfile($fullPath);
            exit;
        }

        $authUser = requireAuth($conn);
        $user_id = isset($_GET['user_id']) && $_GET['user_id'] !== '' ? (int)$_GET['user_id'] : (int)$authUser['id'];
        requireOwnerOrAdmin($conn, $user_id);

        $stmt = $conn->prepare("SELECT id, user_id, id_type, id_number, status, uploaded_at, file_path FROM government_ids WHERE user_id = :user_id ORDER BY uploaded_at DESC");
        $stmt->execute([':user_id' => $user_id]);
        $ids = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Never delete database records during a GET request!
        $result = [];
        foreach ($ids as $row) {
            $resolved = wtResolveGovIdFile((string)$row['file_path']);
            $result[] = [
                'id' => (int)$row['id'],
                'user_id' => (int)$row['user_id'],
                'id_type' => $row['id_type'],
                'id_number' => $row['id_number'],
                'status' => $row['status'],
                'uploaded_at' => $row['uploaded_at'],
                'file_exists' => $resolved !== null,
                'file_ext' => strtolower(pathinfo((string)$row['file_path'], PATHINFO_EXTENSION)),
                'file_path' => 'government_ids.php?action=file&id=' . (int)$row['id'],
            ];
        }

        wtJsonResponse(['status' => 'success', 'message' => 'IDs retrieved successfully.', 'data' => $result]);
    }

    if ($method === 'POST') {
        $authUser = requireAuth($conn);
        $user_id = isset($_POST['user_id']) && $_POST['user_id'] !== '' ? (int)$_POST['user_id'] : (int)$authUser['id'];
        requireOwnerOrAdmin($conn, $user_id);

        $id_type = trim((string)($_POST['id_type'] ?? ''));
        $id_number = trim((string)($_POST['id_number'] ?? ''));

        if ($user_id <= 0 || $id_type === '' || $id_number === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Missing required fields (user_id, id_type, id_number).'], 400);
        }

        if (!isset($_FILES['file'])) {
            wtJsonResponse(['status' => 'error', 'message' => 'No file uploaded.'], 400);
        }

        $upload = wtValidateAndStoreUpload(
            $_FILES['file'],
            wtPrivateStorageDir('gov_ids'),
            wtAllowedGovIdMimes(),
            5 * 1024 * 1024,
            'govid_',
            true,
            true
        );
        if (!$upload['ok']) {
            wtJsonResponse(['status' => 'error', 'message' => $upload['error']], 400);
        }

        $storedPath = 'gov_ids/' . $upload['filename'];
        try {
            $stmt = $conn->prepare("
                INSERT INTO government_ids (user_id, id_type, id_number, file_path)
                VALUES (:user_id, :id_type, :id_number, :file_path)
            ");
            $stmt->execute([
                ':user_id' => $user_id,
                ':id_type' => $id_type,
                ':id_number' => $id_number,
                ':file_path' => $storedPath,
            ]);
            $insertedId = (int)$conn->lastInsertId();

            logAction($conn, $authUser['id'], 'UPLOAD_GOV_ID', "User {$authUser['full_name']} uploaded government ID ({$id_type}) for user ID {$user_id}.");

            wtJsonResponse([
                'status' => 'success',
                'message' => 'Government ID uploaded successfully.',
                'data' => [
                    'id' => $insertedId,
                    'file_path' => 'government_ids.php?action=file&id=' . $insertedId,
                ],
            ], 201);
        } catch (PDOException $e) {
            @unlink($upload['full_path']);
            throw $e;
        }
    }

    if ($method === 'DELETE') {
        $authUser = requireAuth($conn);
        $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
        if ($id <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'ID is required.'], 400);
        }

        $stmt = $conn->prepare("SELECT id, file_path, user_id, id_type FROM government_ids WHERE id = :id LIMIT 1");
        $stmt->execute([':id' => $id]);
        $record = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$record) {
            wtJsonResponse(['status' => 'error', 'message' => 'Record not found.'], 404);
        }

        requireOwnerOrAdmin($conn, (int)$record['user_id']);

        $fullPath = wtResolveGovIdFile((string)$record['file_path']);
        $conn->prepare("DELETE FROM government_ids WHERE id = :id")->execute([':id' => $id]);
        if ($fullPath && is_file($fullPath)) {
            @unlink($fullPath);
        }

        logAction($conn, $authUser['id'], 'DELETE_GOV_ID', "User {$authUser['full_name']} deleted government ID ({$record['id_type']}) for user ID {$record['user_id']}.");
        wtJsonResponse(['status' => 'success', 'message' => 'Government ID deleted successfully.']);
    }
} catch (Throwable $e) {
    wtServerError($e, 'Could not process government ID request.');
}
