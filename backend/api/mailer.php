<?php
// backend/api/mailer.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/logger.php';
require_once __DIR__ . '/EmailPdfGenerator.php';
header("Content-Type: application/json");

// Require PHPMailer (Manual Installation from GitHub)
// require '../vendor/autoload.php'; // (Commented out Composer)

require 'PHPMailer/Exception.php';
require 'PHPMailer/PHPMailer.php';
require 'PHPMailer/SMTP.php';

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

// Configure sender accounts. Each entry has: password, SMTP host, port, and encryption.
// - Domain emails (e.g. @corerxreturns.com, @impactproph.com): use Hostinger SMTP (mail.<yourdomain.com>)
// - Gmail accounts: use smtp.gmail.com with a Google App Password
$senderCredentials = [
    'seth.itcreative@impactproph.com' => [
        'password' => 'rbao wzbs fdmq txgq',
        'host'     => 'smtp.gmail.com',  // Google Workspace account
        'port'     => 465,
        'secure'   => PHPMailer::ENCRYPTION_SMTPS,
    ],
    'aly@corerxreturns.com' => [
        'password' => 'cxtp zrou gyrn ojel',
        'host'     => 'smtp.gmail.com',  // Google Workspace account
        'port'     => 465,
        'secure'   => PHPMailer::ENCRYPTION_SMTPS,
    ],
    'finance@corerxreturns.com' => [
        'password' => 'ylex sepb djus vmqv',
        'host'     => 'smtp.gmail.com',  // Google Workspace account
        'port'     => 465,
        'secure'   => PHPMailer::ENCRYPTION_SMTPS,
    ],
    // Gmail accounts — use smtp.gmail.com with a Google App Password (not your normal Gmail password)
    // 'payroll@gmail.com' => [
    //     'password' => 'your-16-char-app-password',
    //     'host'     => 'smtp.gmail.com',
    //     'port'     => 465,
    //     'secure'   => PHPMailer::ENCRYPTION_SMTPS,
    // ],
];

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    // Return only the email addresses for the frontend dropdown
    $emails = array_keys($senderCredentials);
    echo json_encode(["status" => "success", "emails" => $emails]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $from_email = trim($_POST['from_email'] ?? '');
    $recipient = trim($_POST['recipient'] ?? '');
    $subject = trim($_POST['subject'] ?? '');
    $message = $_POST['message'] ?? '';
    $sent_by = isset($_POST['user_id']) && is_numeric($_POST['user_id']) ? (int)$_POST['user_id'] : null;

    if (empty($recipient) || empty($subject) || empty($message) || empty($from_email)) {
        echo json_encode(["status" => "error", "message" => "All fields including from_email are required."]);
        exit;
    }

    $recipientList = array_values(array_filter(array_map('trim', explode(',', $recipient))));
    if (empty($recipientList)) {
        echo json_encode(["status" => "error", "message" => "Please provide at least one valid recipient email."]);
        exit;
    }
    foreach ($recipientList as $addr) {
        if (!filter_var($addr, FILTER_VALIDATE_EMAIL)) {
            echo json_encode(["status" => "error", "message" => "Invalid recipient email address: {$addr}"]);
            exit;
        }
    }
    $normalizedRecipient = implode(', ', $recipientList);

    // Check if the requested sender exists in our configuration
    if (!array_key_exists($from_email, $senderCredentials)) {
        echo json_encode(["status" => "error", "message" => "Invalid sender account selected."]);
        exit;
    }

    $senderConfig   = $senderCredentials[$from_email];
    $senderPassword = $senderConfig['password'];
    $smtpHost       = $senderConfig['host'];
    $smtpPort       = $senderConfig['port'];
    $smtpSecure     = $senderConfig['secure'];

    $hasAttachment = false;
    $attachmentName = '';
    $fileTmpPath = '';

    // Handle File Uploads (Attachments)
    if (isset($_FILES['attachment']) && $_FILES['attachment']['error'] === UPLOAD_ERR_OK) {
        $fileTmpPath = $_FILES['attachment']['tmp_name'];
        $fileName = $_FILES['attachment']['name'];
        $fileType = $_FILES['attachment']['type'];

        // Allow only specific types (PDF, Images)
        $allowedTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/gif'];
        if (in_array($fileType, $allowedTypes)) {
            $hasAttachment = true;
            $attachmentName = $fileName;
        } else {
            echo json_encode(["status" => "error", "message" => "Invalid file type. Only PDF and images are allowed."]);
            exit;
        }
    }

    // Configure PHPMailer to send the email using SMTP.
    $mail = new PHPMailer(true);

    try {
        // Server settings — dynamically set per sender account
        $mail->isSMTP();
        $mail->Host       = $smtpHost;       // SMTP host for this sender
        $mail->SMTPAuth   = true;
        $mail->Username   = $from_email;     // Sender email address
        $mail->Password   = $senderPassword; // Password / App Password
        $mail->SMTPSecure = $smtpSecure;     // TLS encryption type
        $mail->Port       = $smtpPort;       // SMTP port

        // Recipients
        $mail->setFrom($from_email, 'EMS System');            // Dynamically set From Address
        foreach ($recipientList as $addr) {
            $mail->addAddress($addr);                         // Add each recipient
        }

        // Attachments
        if ($hasAttachment) {
            $mail->addAttachment($fileTmpPath, $attachmentName);
        }

        // Embed Logo
        $logoPath = __DIR__ . '/../../frontend/dist/img/logo.jpg';
        if (!file_exists($logoPath)) {
            $logoPath = __DIR__ . '/../../frontend/public/img/logo.jpg';
        }
        if (file_exists($logoPath)) {
            $mail->addEmbeddedImage($logoPath, 'worktrack_logo');
        }


        // Content
        $mail->isHTML(true);                                  // Set email format to HTML
        $mail->Subject = $subject;
        
        // Wrap the message in a nice HTML template
        $allowed_tags = '<br><b><i><u><strong><em><div><p><span><ul><li><ol><a>';
        $messageHtml = strip_tags($message, $allowed_tags);
        
        $htmlTemplate = "
        <!DOCTYPE html>
        <html>
        <head>
            <style>
                body {
                    font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
                    background-color: #f4f7f6;
                    color: #333333;
                    margin: 0;
                    padding: 0;
                }
                .email-container {
                    max-width: 600px;
                    margin: 40px auto;
                    background-color: #ffffff;
                    border-radius: 12px;
                    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.05);
                    overflow: hidden;
                    border: 1px solid #f0f0f0;
                }
                .email-header {
                    background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
                    color: #ffffff;
                    padding: 24px 30px;
                    text-align: center;
                }
                .email-header img {
                    max-height: 45px;
                    margin-bottom: 10px;
                    border-radius: 4px;
                }
                .email-header h1 {
                    margin: 0;
                    font-size: 22px;
                    font-weight: 600;
                    letter-spacing: 0.5px;
                }
                .email-body {
                    padding: 32px 30px;
                    font-size: 16px;
                    line-height: 1.6;
                    color: #334155;
                }
                .email-footer {
                    background-color: #f8fafc;
                    padding: 24px 30px;
                    text-align: center;
                    font-size: 13px;
                    color: #64748b;
                    border-top: 1px solid #f1f5f9;
                }
            </style>
        </head>
        <body>
            <div class='email-container'>
                <div class='email-header'>
                    <img src='cid:worktrack_logo' alt='WorkTrack Logo' />
                    <h1>WorkTrack</h1>
                </div>
                <div class='email-body'>
                    {$messageHtml}
                </div>
                <div class='email-footer'>
                    &copy; " . date('Y') . " WorkTrack. All rights reserved.<br>
                    This is an automated message, please do not reply.
                </div>
            </div>
        </body>
        </html>
        ";

        $mail->Body    = $htmlTemplate;
        $mail->AltBody = trim(strip_tags($message));

        $mail->send();

        // Archive sent email as PDF to file directory (backend/uploads/sent_emails/YYYY/MM/)
        $savedEmailId = null;
        $folderPath = date('Y/m');
        $archived = false;
        try {
            $baseSentDir = __DIR__ . '/../uploads/sent_emails';
            $monthDir = $baseSentDir . '/' . $folderPath;
            if (!file_exists($monthDir)) {
                mkdir($monthDir, 0777, true);
            }

            $fileBase = 'email_' . date('Ymd_His') . '_' . bin2hex(random_bytes(4));

            $attRelPath = null;
            $attSize = 0;
            if ($hasAttachment && !empty($fileTmpPath)) {
                $attDir = $monthDir . '/attachments';
                if (!file_exists($attDir)) {
                    mkdir($attDir, 0777, true);
                }
                $safeAttName = preg_replace('/[^a-zA-Z0-9._-]/', '_', basename($attachmentName));
                $attRelPath = $folderPath . '/attachments/' . $fileBase . '_' . $safeAttName;
                $attDest = $baseSentDir . '/' . $attRelPath;
                if (@move_uploaded_file($fileTmpPath, $attDest) || @copy($fileTmpPath, $attDest)) {
                    $attSize = (int)@filesize($attDest);
                } else {
                    $attRelPath = null;
                }
            }

            $pdfRelPath = $folderPath . '/' . $fileBase . '.pdf';
            $pdfBinary = EmailPdfGenerator::renderEmail([
                'from_email'      => $from_email,
                'recipient'       => $normalizedRecipient,
                'subject'         => $subject,
                'message_html'    => $messageHtml,
                'sent_at'         => date('M d, Y h:i A'),
                'attachment_name' => $hasAttachment ? $attachmentName : '',
                'attachment_size' => $attSize,
                'logo_path'       => file_exists($logoPath) ? $logoPath : '',
            ]);
            file_put_contents($baseSentDir . '/' . $pdfRelPath, $pdfBinary);

            $fileSize = file_exists($baseSentDir . '/' . $pdfRelPath)
                ? (int)filesize($baseSentDir . '/' . $pdfRelPath)
                : strlen($pdfBinary);

            $plainText = trim(preg_replace('/\s+/', ' ', strip_tags(str_replace(['<br>', '<br/>', '<br />', '</p>', '</div>'], "\n", $messageHtml))));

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
            } catch (Throwable $colEx) {}

            $insertStmt = $conn->prepare("
                INSERT INTO sent_emails (
                    sent_by, from_email, recipient, subject, message_html, message_text,
                    folder_path, pdf_file_path, html_file_path, eml_file_path, file_size,
                    attachment_name, attachment_path, attachment_size, status
                ) VALUES (
                    :sent_by, :from_email, :recipient, :subject, :message_html, :message_text,
                    :folder_path, :pdf_file_path, NULL, NULL, :file_size,
                    :attachment_name, :attachment_path, :attachment_size, 'sent'
                )
            ");
            $insertStmt->execute([
                ':sent_by'         => $sent_by,
                ':from_email'      => $from_email,
                ':recipient'       => $normalizedRecipient,
                ':subject'         => $subject,
                ':message_html'    => $htmlTemplate,
                ':message_text'    => $plainText,
                ':folder_path'     => $folderPath,
                ':pdf_file_path'   => $pdfRelPath,
                ':file_size'       => $fileSize,
                ':attachment_name' => $hasAttachment ? $attachmentName : null,
                ':attachment_path' => $attRelPath,
                ':attachment_size' => $attSize,
            ]);
            $savedEmailId = (int)$conn->lastInsertId();
            $archived = true;

            if ($sent_by) {
                logAction(
                    $conn,
                    $sent_by,
                    'SEND_EMAIL',
                    "Sent email from {$from_email} to {$normalizedRecipient} (Subject: {$subject})"
                );
            }
        } catch (Throwable $archiveEx) {
            error_log("Failed to archive sent email: " . $archiveEx->getMessage());
        }

        echo json_encode([
            "status" => "success",
            "message" => "Email has been sent successfully.",
            "archived" => $archived,
            "saved_email_id" => $savedEmailId,
            "folder_path" => $folderPath,
            "details" => [
                "to" => $normalizedRecipient,
                "subject" => $subject,
                "has_attachment" => $hasAttachment,
                "attachment_name" => $attachmentName
            ]
        ]);
    } catch (Exception $e) {
        echo json_encode([
            "status" => "error", 
            "message" => "Message could not be sent. Mailer Error: {$mail->ErrorInfo}"
        ]);
    }

} else {
    echo json_encode(["status" => "error", "message" => "Invalid request method."]);
}
?>
