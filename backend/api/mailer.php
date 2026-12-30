<?php
// backend/api/mailer.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/upload.php';
require_once '../config/logger.php';
require_once __DIR__ . '/email_helper.php';

enforceHttpMethod(['GET', 'POST']);
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

try {
    $admin = requireAdmin($conn);

    if ($method === 'GET') {
        wtJsonResponse([
            'status' => 'success',
            'emails' => getAvailableSenderEmails(),
        ]);
    }

    if ($method === 'POST') {
        $from_email        = trim((string)($_POST['from_email'] ?? ''));
        $recipient         = trim((string)($_POST['recipient'] ?? ''));
        $subject           = trim((string)($_POST['subject'] ?? ''));
        $message           = (string)($_POST['message'] ?? '');
        $mode              = strtolower(trim((string)($_POST['mode'] ?? 'normal')));
        $announcement_type = trim((string)($_POST['announcement_type'] ?? ''));
        $send_scope        = strtolower(trim((string)($_POST['send_scope'] ?? 'specific')));

        if ($recipient !== '') {
            $parsed = array_filter(array_map('trim', preg_split('/[,;\s]+/', $recipient) ?: []));
            if (count($parsed) > 100) {
                wtJsonResponse(['status' => 'error', 'message' => 'Maximum 100 recipients allowed per email request.'], 400);
            }
        }

        $attachmentPath = '';
        $attachmentName = '';
        $attachmentExt = '';

        if (isset($_FILES['attachment']) && ($_FILES['attachment']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            $attFile = $_FILES['attachment'];
            if (($attFile['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
                wtJsonResponse(['status' => 'error', 'message' => 'Attachment upload failed.'], 400);
            }
            $size = (int)($attFile['size'] ?? 0);
            if ($size <= 0 || $size > 10 * 1024 * 1024) {
                wtJsonResponse(['status' => 'error', 'message' => 'Attachment must be between 1 byte and 10 MB.'], 400);
            }
            $tmpPath = (string)($attFile['tmp_name'] ?? '');
            if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid attachment upload.'], 400);
            }

            $allowedMimes = wtAllowedGovIdMimes(); // PDF + JPEG, PNG, GIF, WEBP
            $finfo = new finfo(FILEINFO_MIME_TYPE);
            $detectedMime = strtolower((string)$finfo->file($tmpPath));
            if (!isset($allowedMimes[$detectedMime])) {
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid file type. Only PDF and images (JPG, PNG, GIF, WEBP) are allowed.'], 400);
            }

            $attachmentExt = $allowedMimes[$detectedMime];
            $clientExt = strtolower(pathinfo((string)($attFile['name'] ?? ''), PATHINFO_EXTENSION));
            if ($clientExt === 'jpeg') $clientExt = 'jpg';
            if ($clientExt === '' || !in_array($clientExt, array_unique(array_values($allowedMimes)), true)) {
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid attachment file extension.'], 400);
            }

            $baseName = pathinfo(basename((string)$attFile['name']), PATHINFO_FILENAME);
            $safeBase = preg_replace('/[^a-zA-Z0-9._-]/', '_', $baseName) ?: 'attachment';
            $attachmentPath = $tmpPath;
            $attachmentName = $safeBase . '.' . $attachmentExt;
        }

        $result = sendWorktrackEmail($conn, [
            'from_email'                 => $from_email,
            'recipient'                  => $recipient,
            'subject'                    => $subject,
            'message'                    => $message,
            'is_plain_text'              => false,
            'mode'                       => $mode,
            'announcement_type'          => $announcement_type,
            'send_scope'                 => $send_scope,
            'sent_by'                    => (int)$admin['id'],
            'attachment_path'            => $attachmentPath,
            'attachment_name'            => $attachmentName,
            'attachment_ext'             => $attachmentExt,
            'attachment_is_uploaded_tmp' => true,
        ]);

        wtJsonResponse($result, ($result['status'] ?? 'error') === 'success' ? 200 : 400);
    }
} catch (Throwable $e) {
    wtServerError($e, 'Mail service error.');
}
