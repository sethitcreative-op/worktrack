<?php
// backend/api/announcements.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/logger.php';

header("Content-Type: application/json; charset=UTF-8");

function ensureAnnouncementsSchema(PDO $conn): void {
    static $done = false;
    if ($done) return;

    $conn->exec("
        CREATE TABLE IF NOT EXISTS announcements (
            id INT(11) NOT NULL AUTO_INCREMENT,
            user_id INT(11) NOT NULL,
            title VARCHAR(255) NOT NULL,
            description TEXT NOT NULL,
            image_path VARCHAR(500) NULL,
            is_pinned TINYINT(1) NOT NULL DEFAULT 0,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_announcements_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    ");

    $conn->exec("
        CREATE TABLE IF NOT EXISTS announcement_reactions (
            id INT(11) NOT NULL AUTO_INCREMENT,
            announcement_id INT(11) NOT NULL,
            user_id INT(11) NOT NULL,
            reaction_type VARCHAR(30) NOT NULL DEFAULT 'like',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_ann_user_reaction (announcement_id, user_id),
            KEY idx_ann_reactions_ann (announcement_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    ");

    $conn->exec("
        CREATE TABLE IF NOT EXISTS announcement_comments (
            id INT(11) NOT NULL AUTO_INCREMENT,
            announcement_id INT(11) NOT NULL,
            user_id INT(11) NOT NULL,
            comment TEXT NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_ann_comments_ann (announcement_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    ");

    $done = true;
}

function getAnnouncementUploadDir(): string {
    return __DIR__ . '/../uploads/announcements/';
}

function resolveAnnouncementImageFile(?string $imagePath): ?string {
    if (empty($imagePath)) return null;
    $clean = ltrim(str_replace(['\\', "\0"], ['/', ''], $imagePath), '/');
    if (strpos($clean, '..') !== false) return null;

    $filename = basename($clean);
    $candidates = [
        __DIR__ . '/../uploads/announcements/' . $filename,
        __DIR__ . '/../../frontend/public/img/announcements/' . $filename,
        __DIR__ . '/../../img/announcements/' . $filename,
        __DIR__ . '/../' . $clean,
        __DIR__ . '/../../' . $clean,
        __DIR__ . '/../../frontend/public/' . $clean,
    ];

    foreach ($candidates as $candidate) {
        if (is_file($candidate)) {
            return $candidate;
        }
    }
    return null;
}

function deleteAnnouncementImageFile(?string $imagePath): void {
    if (empty($imagePath)) return;
    $clean = ltrim(str_replace(['\\', "\0"], ['/', ''], $imagePath), '/');
    if (strpos($clean, '..') !== false) return;

    $filename = basename($clean);
    $candidates = [
        __DIR__ . '/../uploads/announcements/' . $filename,
        __DIR__ . '/../../frontend/public/img/announcements/' . $filename,
        __DIR__ . '/../../img/announcements/' . $filename,
    ];
    foreach ($candidates as $file) {
        if (is_file($file)) {
            @unlink($file);
        }
    }
}

function uploadAnnouncementImage(array $file): array {
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        return ['ok' => false, 'error' => 'Failed to upload image file.'];
    }
    if (($file['size'] ?? 0) > 5 * 1024 * 1024) {
        return ['ok' => false, 'error' => 'Image must be 5 MB or smaller.'];
    }

    $ext = strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION));
    $allowedExts = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
    if (!in_array($ext, $allowedExts, true)) {
        return ['ok' => false, 'error' => 'Only JPG, PNG, GIF, and WEBP images are allowed.'];
    }

    $imageInfo = @getimagesize($file['tmp_name']);
    if ($imageInfo === false) {
        return ['ok' => false, 'error' => 'Uploaded file is not a valid image.'];
    }

    $targetDir = getAnnouncementUploadDir();
    if (!is_dir($targetDir)) {
        @mkdir($targetDir, 0777, true);
    }

    $filename = 'ann_' . date('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '.' . $ext;
    $destPath = rtrim($targetDir, '/\\') . DIRECTORY_SEPARATOR . $filename;

    if (!move_uploaded_file($file['tmp_name'], $destPath)) {
        return ['ok' => false, 'error' => 'Could not save uploaded image.'];
    }

    return ['ok' => true, 'path' => 'uploads/announcements/' . $filename];
}

function fetchUserRecord(PDO $conn, int $userId): ?array {
    if ($userId <= 0) return null;
    $stmt = $conn->prepare("SELECT id, full_name, role, is_active, profile_picture FROM users WHERE id = :id LIMIT 1");
    $stmt->execute([':id' => $userId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$row || (int)($row['is_active'] ?? 1) !== 1) {
        return null;
    }
    return $row;
}

function requireAdminUser(PDO $conn, int $userId): array {
    $actor = fetchUserRecord($conn, $userId);
    if (!$actor || strtolower((string)$actor['role']) !== 'admin') {
        http_response_code(403);
        echo json_encode(["status" => "error", "message" => "Only administrators can perform this action."]);
        exit;
    }
    return $actor;
}

function requireActiveUser(PDO $conn, int $userId): array {
    $actor = fetchUserRecord($conn, $userId);
    if (!$actor) {
        http_response_code(403);
        echo json_encode(["status" => "error", "message" => "Active user authentication is required."]);
        exit;
    }
    return $actor;
}

function getAnnouncementReactionsPayload(PDO $conn, int $announcementId, int $viewerId): array {
    $countsStmt = $conn->prepare("
        SELECT reaction_type, COUNT(*) AS cnt
        FROM announcement_reactions
        WHERE announcement_id = :aid
        GROUP BY reaction_type
    ");
    $countsStmt->execute([':aid' => $announcementId]);
    $counts = [];
    $total = 0;
    foreach ($countsStmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $cnt = (int)$row['cnt'];
        $counts[$row['reaction_type']] = $cnt;
        $total += $cnt;
    }

    $userReaction = null;
    if ($viewerId > 0) {
        $uStmt = $conn->prepare("
            SELECT reaction_type FROM announcement_reactions
            WHERE announcement_id = :aid AND user_id = :uid
            LIMIT 1
        ");
        $uStmt->execute([':aid' => $announcementId, ':uid' => $viewerId]);
        $r = $uStmt->fetch(PDO::FETCH_ASSOC);
        if ($r) {
            $userReaction = $r['reaction_type'];
        }
    }

    $listStmt = $conn->prepare("
        SELECT ar.reaction_type, u.id AS user_id, u.full_name, u.role
        FROM announcement_reactions ar
        INNER JOIN users u ON u.id = ar.user_id
        WHERE ar.announcement_id = :aid
        ORDER BY ar.created_at DESC
    ");
    $listStmt->execute([':aid' => $announcementId]);

    return [
        'reaction_counts' => $counts,
        'total_reactions' => $total,
        'user_reaction' => $userReaction,
        'reactors' => $listStmt->fetchAll(PDO::FETCH_ASSOC),
    ];
}

try {
    ensureAnnouncementsSchema($conn);
    $method = $_SERVER['REQUEST_METHOD'];

    if ($method === 'GET') {
        $action = $_GET['action'] ?? 'list';
        if ($action === 'image') {
            $announcementId = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            if ($announcementId <= 0) {
                http_response_code(400);
                echo json_encode(["status" => "error", "message" => "Announcement ID is required."]);
                exit;
            }
            $imgStmt = $conn->prepare("SELECT image_path FROM announcements WHERE id = :id LIMIT 1");
            $imgStmt->execute([':id' => $announcementId]);
            $row = $imgStmt->fetch(PDO::FETCH_ASSOC);
            $resolvedFile = $row ? resolveAnnouncementImageFile($row['image_path'] ?? '') : null;

            if (!$resolvedFile) {
                http_response_code(404);
                echo json_encode(["status" => "error", "message" => "Announcement image not found."]);
                exit;
            }

            $ext = strtolower(pathinfo($resolvedFile, PATHINFO_EXTENSION));
            $mimeMap = [
                'jpg' => 'image/jpeg',
                'jpeg' => 'image/jpeg',
                'png' => 'image/png',
                'gif' => 'image/gif',
                'webp' => 'image/webp',
            ];
            $mime = $mimeMap[$ext] ?? 'application/octet-stream';
            header("Content-Type: {$mime}");
            header("Content-Length: " . filesize($resolvedFile));
            header("Cache-Control: public, max-age=86400");
            readfile($resolvedFile);
            exit;
        }

        if ($action === 'recent') {
            $recentStmt = $conn->query("
                SELECT a.id, a.user_id, a.title, a.description, a.image_path, a.is_pinned, a.created_at,
                       DATE_ADD(a.created_at, INTERVAL 3 DAY) AS expires_at,
                       TIMESTAMPDIFF(SECOND, NOW(), DATE_ADD(a.created_at, INTERVAL 3 DAY)) AS seconds_remaining,
                       u.full_name AS author_name, u.profile_picture AS author_picture
                FROM announcements a
                LEFT JOIN users u ON u.id = a.user_id
                WHERE a.created_at >= DATE_SUB(NOW(), INTERVAL 3 DAY)
                ORDER BY a.is_pinned DESC, a.created_at DESC, a.id DESC
            ");
            $recent = $recentStmt->fetchAll(PDO::FETCH_ASSOC);
            echo json_encode(["status" => "success", "data" => $recent]);
            exit;
        }

        $viewerId = isset($_GET['user_id']) ? (int)$_GET['user_id'] : 0;

        $annStmt = $conn->query("
            SELECT a.*, u.full_name AS author_name, u.profile_picture AS author_picture, u.role AS author_role
            FROM announcements a
            LEFT JOIN users u ON u.id = a.user_id
            ORDER BY a.is_pinned DESC, a.created_at DESC, a.id DESC
        ");
        $announcements = $annStmt->fetchAll(PDO::FETCH_ASSOC);

        if (empty($announcements)) {
            echo json_encode(["status" => "success", "data" => []]);
            exit;
        }

        $commentsStmt = $conn->query("
            SELECT c.*, u.full_name AS commenter_name, u.profile_picture AS commenter_picture, u.role AS commenter_role
            FROM announcement_comments c
            LEFT JOIN users u ON u.id = c.user_id
            ORDER BY c.created_at ASC, c.id ASC
        ");
        $allComments = $commentsStmt->fetchAll(PDO::FETCH_ASSOC);
        $commentsByAnn = [];
        foreach ($allComments as $c) {
            $aid = (int)$c['announcement_id'];
            $commentsByAnn[$aid][] = $c;
        }

        $reactionsStmt = $conn->query("
            SELECT ar.announcement_id, ar.user_id, ar.reaction_type, u.full_name, u.role
            FROM announcement_reactions ar
            LEFT JOIN users u ON u.id = ar.user_id
            ORDER BY ar.created_at DESC
        ");
        $allReactions = $reactionsStmt->fetchAll(PDO::FETCH_ASSOC);
        $reactionMetaByAnn = [];
        foreach ($allReactions as $r) {
            $aid = (int)$r['announcement_id'];
            if (!isset($reactionMetaByAnn[$aid])) {
                $reactionMetaByAnn[$aid] = [
                    'counts' => [],
                    'total' => 0,
                    'user_reaction' => null,
                    'reactors' => [],
                ];
            }
            $type = $r['reaction_type'];
            $reactionMetaByAnn[$aid]['counts'][$type] = ($reactionMetaByAnn[$aid]['counts'][$type] ?? 0) + 1;
            $reactionMetaByAnn[$aid]['total']++;
            if ($viewerId > 0 && (int)$r['user_id'] === $viewerId) {
                $reactionMetaByAnn[$aid]['user_reaction'] = $type;
            }
            $reactionMetaByAnn[$aid]['reactors'][] = [
                'reaction_type' => $type,
                'user_id' => (int)$r['user_id'],
                'full_name' => $r['full_name'] ?? 'Unknown',
                'role' => $r['role'] ?? 'user',
            ];
        }

        foreach ($announcements as &$ann) {
            $aid = (int)$ann['id'];
            $meta = $reactionMetaByAnn[$aid] ?? [
                'counts' => [],
                'total' => 0,
                'user_reaction' => null,
                'reactors' => [],
            ];
            $ann['reaction_counts'] = (object)$meta['counts'];
            $ann['total_reactions'] = $meta['total'];
            $ann['user_reaction'] = $meta['user_reaction'];
            $ann['reactors'] = $meta['reactors'];
            $ann['comments'] = $commentsByAnn[$aid] ?? [];
        }
        unset($ann);

        echo json_encode(["status" => "success", "data" => $announcements]);
        exit;
    }

    if ($method === 'POST') {
        $rawBody = file_get_contents("php://input");
        if (empty($_POST) && empty($_FILES) && $rawBody === '' && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
            http_response_code(413);
            echo json_encode(["status" => "error", "message" => "Uploaded file is too large for server limits. Please choose a smaller image."]);
            exit;
        }
        $json = json_decode($rawBody, true);
        if (!is_array($json)) {
            $json = [];
        }

        $action = $_POST['action'] ?? $json['action'] ?? 'create';
        $userId = (int)($_POST['user_id'] ?? $json['user_id'] ?? 0);

        if ($action === 'create') {
            $admin = requireAdminUser($conn, $userId);
            $title = trim((string)($_POST['title'] ?? $json['title'] ?? ''));
            $description = trim((string)($_POST['description'] ?? $json['description'] ?? ''));
            $isPinned = !empty($_POST['is_pinned'] ?? $json['is_pinned'] ?? 0) ? 1 : 0;

            if ($title === '' || $description === '') {
                echo json_encode(["status" => "error", "message" => "Title and description are required."]);
                exit;
            }

            $imagePath = null;
            if (isset($_FILES['image']) && ($_FILES['image']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
                $upload = uploadAnnouncementImage($_FILES['image']);
                if (!$upload['ok']) {
                    echo json_encode(["status" => "error", "message" => $upload['error']]);
                    exit;
                }
                $imagePath = $upload['path'];
            }

            $stmt = $conn->prepare("
                INSERT INTO announcements (user_id, title, description, image_path, is_pinned)
                VALUES (:user_id, :title, :description, :image_path, :is_pinned)
            ");
            $stmt->execute([
                ':user_id' => $admin['id'],
                ':title' => $title,
                ':description' => $description,
                ':image_path' => $imagePath,
                ':is_pinned' => $isPinned,
            ]);
            $announcementId = (int)$conn->lastInsertId();

            // Notify ALL active employees in the notification bell
            try {
                $empStmt = $conn->prepare("SELECT id FROM users WHERE is_active = 1 AND id != :admin_id");
                $empStmt->execute([':admin_id' => $admin['id']]);
                $recipientIds = $empStmt->fetchAll(PDO::FETCH_COLUMN);

                if (!empty($recipientIds)) {
                    $notifMsg = "New Global Announcement: {$title}";
                    $notifStmt = $conn->prepare("
                        INSERT INTO notifications (user_id, type, message)
                        VALUES (:user_id, 'info', :message)
                    ");
                    foreach ($recipientIds as $rid) {
                        $notifStmt->execute([
                            ':user_id' => (int)$rid,
                            ':message' => $notifMsg,
                        ]);
                    }
                }
            } catch (Throwable $notifEx) {
                error_log("Announcement notification fan-out error: " . $notifEx->getMessage());
            }

            logAction($conn, $admin['id'], 'CREATE_ANNOUNCEMENT', "Posted global announcement #{$announcementId}: {$title}");

            echo json_encode([
                "status" => "success",
                "message" => "Global announcement posted and all employees have been notified.",
                "id" => $announcementId,
            ]);
            exit;
        }

        if ($action === 'update') {
            $admin = requireAdminUser($conn, $userId);
            $announcementId = (int)($_POST['id'] ?? $json['id'] ?? 0);
            $title = trim((string)($_POST['title'] ?? $json['title'] ?? ''));
            $description = trim((string)($_POST['description'] ?? $json['description'] ?? ''));
            $isPinned = isset($_POST['is_pinned']) || isset($json['is_pinned'])
                ? (!empty($_POST['is_pinned'] ?? $json['is_pinned']) ? 1 : 0)
                : null;
            $removeImage = !empty($_POST['remove_image'] ?? $json['remove_image'] ?? 0);

            if ($announcementId <= 0 || $title === '' || $description === '') {
                echo json_encode(["status" => "error", "message" => "Announcement ID, title, and description are required."]);
                exit;
            }

            $existingStmt = $conn->prepare("SELECT * FROM announcements WHERE id = :id LIMIT 1");
            $existingStmt->execute([':id' => $announcementId]);
            $existing = $existingStmt->fetch(PDO::FETCH_ASSOC);
            if (!$existing) {
                echo json_encode(["status" => "error", "message" => "Announcement not found."]);
                exit;
            }

            $imagePath = $existing['image_path'];
            if (isset($_FILES['image']) && ($_FILES['image']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
                $upload = uploadAnnouncementImage($_FILES['image']);
                if (!$upload['ok']) {
                    echo json_encode(["status" => "error", "message" => $upload['error']]);
                    exit;
                }
                deleteAnnouncementImageFile($imagePath);
                $imagePath = $upload['path'];
            } elseif ($removeImage && !empty($imagePath)) {
                deleteAnnouncementImageFile($imagePath);
                $imagePath = null;
            }

            $updStmt = $conn->prepare("
                UPDATE announcements
                SET title = :title,
                    description = :description,
                    image_path = :image_path,
                    is_pinned = :is_pinned
                WHERE id = :id
            ");
            $updStmt->execute([
                ':title' => $title,
                ':description' => $description,
                ':image_path' => $imagePath,
                ':is_pinned' => $isPinned !== null ? $isPinned : (int)$existing['is_pinned'],
                ':id' => $announcementId,
            ]);

            logAction($conn, $admin['id'], 'UPDATE_ANNOUNCEMENT', "Updated global announcement #{$announcementId}: {$title}");

            echo json_encode(["status" => "success", "message" => "Announcement updated."]);
            exit;
        }

        if ($action === 'toggle_pin') {
            $admin = requireAdminUser($conn, $userId);
            $announcementId = (int)($_POST['id'] ?? $json['id'] ?? 0);
            if ($announcementId <= 0) {
                echo json_encode(["status" => "error", "message" => "Announcement ID is required."]);
                exit;
            }
            $conn->prepare("UPDATE announcements SET is_pinned = 1 - is_pinned WHERE id = :id")
                 ->execute([':id' => $announcementId]);
            logAction($conn, $admin['id'], 'PIN_ANNOUNCEMENT', "Toggled pin for announcement #{$announcementId}");
            echo json_encode(["status" => "success", "message" => "Announcement pin updated."]);
            exit;
        }

        if ($action === 'delete') {
            $admin = requireAdminUser($conn, $userId);
            $announcementId = (int)($_POST['id'] ?? $json['id'] ?? 0);
            if ($announcementId <= 0) {
                echo json_encode(["status" => "error", "message" => "Announcement ID is required."]);
                exit;
            }

            $existingStmt = $conn->prepare("SELECT title, image_path FROM announcements WHERE id = :id LIMIT 1");
            $existingStmt->execute([':id' => $announcementId]);
            $existing = $existingStmt->fetch(PDO::FETCH_ASSOC);
            if (!$existing) {
                echo json_encode(["status" => "error", "message" => "Announcement not found."]);
                exit;
            }

            deleteAnnouncementImageFile($existing['image_path'] ?? null);
            $conn->prepare("DELETE FROM announcement_comments WHERE announcement_id = :id")->execute([':id' => $announcementId]);
            $conn->prepare("DELETE FROM announcement_reactions WHERE announcement_id = :id")->execute([':id' => $announcementId]);
            $conn->prepare("DELETE FROM announcements WHERE id = :id")->execute([':id' => $announcementId]);

            logAction($conn, $admin['id'], 'DELETE_ANNOUNCEMENT', "Deleted announcement #{$announcementId}: {$existing['title']}");
            echo json_encode(["status" => "success", "message" => "Announcement deleted."]);
            exit;
        }

        if ($action === 'toggle_reaction') {
            $actor = requireActiveUser($conn, $userId);
            $announcementId = (int)($_POST['announcement_id'] ?? $json['announcement_id'] ?? 0);
            $reactionType = strtolower(trim((string)($_POST['reaction_type'] ?? $json['reaction_type'] ?? 'like')));
            $allowedReactions = ['like', 'love', 'celebrate', 'support', 'wow'];

            if ($announcementId <= 0 || !in_array($reactionType, $allowedReactions, true)) {
                echo json_encode(["status" => "error", "message" => "Valid announcement_id and reaction_type are required."]);
                exit;
            }

            $checkStmt = $conn->prepare("
                SELECT id, reaction_type FROM announcement_reactions
                WHERE announcement_id = :aid AND user_id = :uid
                LIMIT 1
            ");
            $checkStmt->execute([':aid' => $announcementId, ':uid' => $actor['id']]);
            $existing = $checkStmt->fetch(PDO::FETCH_ASSOC);

            if ($existing) {
                if ($existing['reaction_type'] === $reactionType) {
                    $conn->prepare("DELETE FROM announcement_reactions WHERE id = :id")
                         ->execute([':id' => $existing['id']]);
                } else {
                    $conn->prepare("UPDATE announcement_reactions SET reaction_type = :rtype WHERE id = :id")
                         ->execute([':rtype' => $reactionType, ':id' => $existing['id']]);
                }
            } else {
                $conn->prepare("
                    INSERT INTO announcement_reactions (announcement_id, user_id, reaction_type)
                    VALUES (:aid, :uid, :rtype)
                ")->execute([
                    ':aid' => $announcementId,
                    ':uid' => $actor['id'],
                    ':rtype' => $reactionType,
                ]);
            }

            $payload = getAnnouncementReactionsPayload($conn, $announcementId, (int)$actor['id']);
            echo json_encode([
                "status" => "success",
                "announcement_id" => $announcementId,
                "reaction_counts" => (object)$payload['reaction_counts'],
                "total_reactions" => $payload['total_reactions'],
                "user_reaction" => $payload['user_reaction'],
                "reactors" => $payload['reactors'],
            ]);
            exit;
        }

        if ($action === 'add_comment') {
            $actor = requireActiveUser($conn, $userId);
            $announcementId = (int)($_POST['announcement_id'] ?? $json['announcement_id'] ?? 0);
            $comment = trim((string)($_POST['comment'] ?? $json['comment'] ?? ''));

            if ($announcementId <= 0 || $comment === '') {
                echo json_encode(["status" => "error", "message" => "Announcement ID and comment text are required."]);
                exit;
            }

            $existsStmt = $conn->prepare("SELECT id FROM announcements WHERE id = :aid LIMIT 1");
            $existsStmt->execute([':aid' => $announcementId]);
            if ($existsStmt->rowCount() === 0) {
                echo json_encode(["status" => "error", "message" => "Announcement not found."]);
                exit;
            }

            $insStmt = $conn->prepare("
                INSERT INTO announcement_comments (announcement_id, user_id, comment)
                VALUES (:aid, :uid, :comment)
            ");
            $insStmt->execute([
                ':aid' => $announcementId,
                ':uid' => $actor['id'],
                ':comment' => $comment,
            ]);
            $commentId = (int)$conn->lastInsertId();

            $fetchStmt = $conn->prepare("
                SELECT c.*, u.full_name AS commenter_name, u.profile_picture AS commenter_picture, u.role AS commenter_role
                FROM announcement_comments c
                LEFT JOIN users u ON u.id = c.user_id
                WHERE c.id = :cid
                LIMIT 1
            ");
            $fetchStmt->execute([':cid' => $commentId]);
            $createdComment = $fetchStmt->fetch(PDO::FETCH_ASSOC);

            echo json_encode([
                "status" => "success",
                "message" => "Comment posted.",
                "comment" => $createdComment,
            ]);
            exit;
        }

        if ($action === 'delete_comment') {
            $actor = requireActiveUser($conn, $userId);
            $commentId = (int)($_POST['comment_id'] ?? $json['comment_id'] ?? 0);
            if ($commentId <= 0) {
                echo json_encode(["status" => "error", "message" => "Comment ID is required."]);
                exit;
            }

            $cStmt = $conn->prepare("SELECT * FROM announcement_comments WHERE id = :cid LIMIT 1");
            $cStmt->execute([':cid' => $commentId]);
            $commentRow = $cStmt->fetch(PDO::FETCH_ASSOC);
            if (!$commentRow) {
                echo json_encode(["status" => "error", "message" => "Comment not found."]);
                exit;
            }

            $isAdmin = strtolower((string)$actor['role']) === 'admin';
            if (!$isAdmin && (int)$commentRow['user_id'] !== (int)$actor['id']) {
                http_response_code(403);
                echo json_encode(["status" => "error", "message" => "You can only delete your own comments."]);
                exit;
            }

            $conn->prepare("DELETE FROM announcement_comments WHERE id = :cid")->execute([':cid' => $commentId]);
            echo json_encode(["status" => "success", "message" => "Comment deleted."]);
            exit;
        }

        echo json_encode(["status" => "error", "message" => "Unsupported action."]);
        exit;
    }

    echo json_encode(["status" => "error", "message" => "Invalid request method."]);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Server error: " . $e->getMessage()]);
}
?>
