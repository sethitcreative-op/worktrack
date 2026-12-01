<?php
// backend/api/mailer.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/logger.php';
require_once __DIR__ . '/email_helper.php';

header("Content-Type: application/json");

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    // Return only the email addresses for the frontend dropdown
    echo json_encode([
        "status" => "success",
        "emails" => getAvailableSenderEmails(),
    ]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $from_email        = trim((string)($_POST['from_email'] ?? ''));
    $recipient         = trim((string)($_POST['recipient'] ?? ''));
    $subject           = trim((string)($_POST['subject'] ?? ''));
    $message           = (string)($_POST['message'] ?? '');
    $mode              = strtolower(trim((string)($_POST['mode'] ?? 'normal')));
    $announcement_type = trim((string)($_POST['announcement_type'] ?? ''));
    $send_scope        = strtolower(trim((string)($_POST['send_scope'] ?? 'specific')));
    $sent_by           = isset($_POST['user_id']) && is_numeric($_POST['user_id']) ? (int)$_POST['user_id'] : null;

    $attachmentPath = '';
    $attachmentName = '';

    // Handle File Uploads (Attachments)
    if (isset($_FILES['attachment']) && $_FILES['attachment']['error'] === UPLOAD_ERR_OK) {
        $fileTmpPath = $_FILES['attachment']['tmp_name'];
        $fileName    = $_FILES['attachment']['name'];
        $fileType    = $_FILES['attachment']['type'];

        // Allow only specific types (PDF, Images)
        $allowedTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp'];
        if (in_array($fileType, $allowedTypes, true)) {
            $attachmentPath = $fileTmpPath;
            $attachmentName = $fileName;
        } else {
            echo json_encode([
                "status" => "error",
                "message" => "Invalid file type. Only PDF and images are allowed.",
            ]);
            exit;
        }
    }

    $result = sendWorktrackEmail($conn, [
        'from_email'                => $from_email,
        'recipient'                 => $recipient,
        'subject'                   => $subject,
        'message'                   => $message,
        'is_plain_text'             => false,
        'mode'                      => $mode,
        'announcement_type'         => $announcement_type,
        'send_scope'                => $send_scope,
        'sent_by'                   => $sent_by,
        'attachment_path'           => $attachmentPath,
        'attachment_name'           => $attachmentName,
        'attachment_is_uploaded_tmp' => true,
    ]);

    echo json_encode($result);
    exit;
}

echo json_encode(["status" => "error", "message" => "Invalid request method."]);
?>
