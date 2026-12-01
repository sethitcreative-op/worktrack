<?php
// backend/api/email_helper.php
// Shared WorkTrack email service used by mailer.php and announcements.php.
// Contains no top-level HTTP request handling so it can be safely included anywhere.

require_once __DIR__ . '/EmailPdfGenerator.php';
require_once __DIR__ . '/PHPMailer/Exception.php';
require_once __DIR__ . '/PHPMailer/PHPMailer.php';
require_once __DIR__ . '/PHPMailer/SMTP.php';

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception as PHPMailerException;

/**
 * Configure sender accounts. Each entry has: password, SMTP host, port, and encryption.
 * - Domain emails (e.g. @corerxreturns.com, @impactproph.com): use configured SMTP
 * - Gmail / Google Workspace accounts: use smtp.gmail.com with a Google App Password
 */
function getEmailSenderCredentials(): array
{
    return [
        'seth.itcreative@impactproph.com' => [
            'password' => 'rbao wzbs fdmq txgq',
            'host'     => 'smtp.gmail.com',  // Google Workspace account
            'port'     => 465,
            'secure'   => PHPMailer::ENCRYPTION_SMTPS,
        ],
        'aly@corerxreturns.com' => [
            'password' => 'fmhu kqsh uavs dhdc',
            'host'     => 'smtp.gmail.com',  // Google Workspace account
            'port'     => 465,
            'secure'   => PHPMailer::ENCRYPTION_SMTPS,
        ],
        'finance@corerxreturns.com' => [
            'password' => 'rivr ogkg jdga qibe',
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
}

/**
 * Return list of configured sender email addresses.
 */
function getAvailableSenderEmails(): array
{
    return array_keys(getEmailSenderCredentials());
}

/**
 * Detect MIME type for an attachment or embedded image file.
 */
function detectEmailFileMime(string $filePath, string $fileName = ''): string
{
    $ext = strtolower(pathinfo($fileName !== '' ? $fileName : $filePath, PATHINFO_EXTENSION));
    $map = [
        'pdf'  => 'application/pdf',
        'jpg'  => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'png'  => 'image/png',
        'gif'  => 'image/gif',
        'webp' => 'image/webp',
    ];
    if (isset($map[$ext])) {
        return $map[$ext];
    }
    if ($filePath !== '' && is_file($filePath) && function_exists('mime_content_type')) {
        $detected = @mime_content_type($filePath);
        if (is_string($detected) && $detected !== '') {
            return $detected;
        }
    }
    return 'application/octet-stream';
}

/**
 * Resolve WorkTrack brand logo path across local and production layouts.
 */
function resolveWorktrackLogoPath(): string
{
    $candidates = [
        __DIR__ . '/../../frontend/dist/img/logo.jpg',
        __DIR__ . '/../../frontend/public/img/logo.jpg',
        __DIR__ . '/../../img/logo.jpg',
    ];
    foreach ($candidates as $path) {
        if (is_file($path)) {
            return $path;
        }
    }
    return '';
}

/**
 * Resolve semantic color palette for normal and announcement emails.
 */
function resolveEmailTheme(bool $isAnnouncement, string $typeLabel): array
{
    if (!$isAnnouncement) {
        return [
            'accent'       => '#2563eb',
            'accentSoft'   => '#f8fafc',
            'accentBorder' => '#e2e8f0',
            'badgeBg'      => '#0f766e',
            'badgeText'    => '#ffffff',
            'pillBg'       => '#eef2ff',
            'pillText'     => '#1e40af',
            'heroBg'       => '#0f172a',
            'heroGrad'     => 'linear-gradient(135deg, #0f172a 0%, #1e293b 60%, #0f3a4a 100%)',
            'topColor'     => '#10b981',
            'topGrad'      => 'linear-gradient(90deg, #10b981 0%, #3b82f6 100%)',
            'eyebrowColor' => '#34d399',
        ];
    }

    $lower = strtolower($typeLabel);
    if (str_contains($lower, 'urgent') || str_contains($lower, 'emergency') || str_contains($lower, 'critical') || str_contains($lower, 'alert')) {
        return [
            'accent'       => '#e11d48',
            'accentSoft'   => '#fff1f2',
            'accentBorder' => '#fecdd3',
            'badgeBg'      => '#e11d48',
            'badgeText'    => '#ffffff',
            'pillBg'       => '#ffe4e6',
            'pillText'     => '#9f1239',
            'heroBg'       => '#1e1b2e',
            'heroGrad'     => 'linear-gradient(135deg, #0f172a 0%, #3b1322 55%, #881337 100%)',
            'topColor'     => '#e11d48',
            'topGrad'      => 'linear-gradient(90deg, #f43f5e 0%, #e11d48 100%)',
            'eyebrowColor' => '#fda4af',
        ];
    }

    if (str_contains($lower, 'delay')) {
        return [
            'accent'       => '#d97706',
            'accentSoft'   => '#fffbeb',
            'accentBorder' => '#fde68a',
            'badgeBg'      => '#f59e0b',
            'badgeText'    => '#ffffff',
            'pillBg'       => '#fef3c7',
            'pillText'     => '#92400e',
            'heroBg'       => '#1c1917',
            'heroGrad'     => 'linear-gradient(135deg, #0f172a 0%, #292118 55%, #78350f 100%)',
            'topColor'     => '#f59e0b',
            'topGrad'      => 'linear-gradient(90deg, #f59e0b 0%, #ea580c 100%)',
            'eyebrowColor' => '#fbbf24',
        ];
    }

    if (str_contains($lower, 'payroll') || str_contains($lower, 'salary') || str_contains($lower, 'pay') || str_contains($lower, 'bonus')) {
        return [
            'accent'       => '#059669',
            'accentSoft'   => '#ecfdf5',
            'accentBorder' => '#a7f3d0',
            'badgeBg'      => '#10b981',
            'badgeText'    => '#ffffff',
            'pillBg'       => '#d1fae5',
            'pillText'     => '#065f46',
            'heroBg'       => '#0f172a',
            'heroGrad'     => 'linear-gradient(135deg, #020617 0%, #0f172a 45%, #064e3b 100%)',
            'topColor'     => '#10b981',
            'topGrad'      => 'linear-gradient(90deg, #10b981 0%, #059669 100%)',
            'eyebrowColor' => '#6ee7b7',
        ];
    }

    if (str_contains($lower, 'holiday') || str_contains($lower, 'event') || str_contains($lower, 'leave')) {
        return [
            'accent'       => '#0284c7',
            'accentSoft'   => '#f0f9ff',
            'accentBorder' => '#bae6fd',
            'badgeBg'      => '#0284c7',
            'badgeText'    => '#ffffff',
            'pillBg'       => '#e0f2fe',
            'pillText'     => '#075985',
            'heroBg'       => '#0f172a',
            'heroGrad'     => 'linear-gradient(135deg, #0f172a 0%, #0c4a6e 55%, #1e3a8a 100%)',
            'topColor'     => '#0ea5e9',
            'topGrad'      => 'linear-gradient(90deg, #38bdf8 0%, #2563eb 100%)',
            'eyebrowColor' => '#7dd3fc',
        ];
    }

    if (str_contains($lower, 'schedule') || str_contains($lower, 'shift') || str_contains($lower, 'meeting')) {
        return [
            'accent'       => '#4f46e5',
            'accentSoft'   => '#eef2ff',
            'accentBorder' => '#c7d2fe',
            'badgeBg'      => '#4f46e5',
            'badgeText'    => '#ffffff',
            'pillBg'       => '#e0e7ff',
            'pillText'     => '#3730a3',
            'heroBg'       => '#0f172a',
            'heroGrad'     => 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #3730a3 100%)',
            'topColor'     => '#6366f1',
            'topGrad'      => 'linear-gradient(90deg, #6366f1 0%, #8b5cf6 100%)',
            'eyebrowColor' => '#a5b4fc',
        ];
    }

    return [
        'accent'       => '#0d9488',
        'accentSoft'   => '#f0fdfa',
        'accentBorder' => '#99f6e4',
        'badgeBg'      => '#0f766e',
        'badgeText'    => '#ffffff',
        'pillBg'       => '#ccfbf1',
        'pillText'     => '#115e59',
        'heroBg'       => '#0f172a',
        'heroGrad'     => 'linear-gradient(135deg, #020617 0%, #0f172a 45%, #064e3b 100%)',
        'topColor'     => '#10b981',
        'topGrad'      => 'linear-gradient(90deg, #10b981 0%, #3b82f6 100%)',
        'eyebrowColor' => '#5eead4',
    ];
}

/**
 * Build a modern, email-client-compatible HTML email template.
 */
function buildEmailHtmlTemplate(array $params): string
{
    $isAnnouncement   = !empty($params['is_announcement']);
    $typeLabel        = (string)($params['type_label'] ?? 'General Announcement');
    $subject          = (string)($params['subject'] ?? '');
    $messageHtml      = (string)($params['message_html'] ?? '');
    $fromEmail        = (string)($params['from_email'] ?? '');
    $senderName       = (string)($params['sender_name'] ?? 'WorkTrack');
    $sendScope        = (string)($params['send_scope'] ?? 'specific');
    $hasLogo          = !empty($params['has_logo']);
    $hasAttachment    = !empty($params['has_attachment']);
    $attachmentName   = (string)($params['attachment_name'] ?? '');
    $hasEmbeddedImage = !empty($params['has_embedded_image']);
    $embeddedImageCid = (string)($params['embedded_image_cid'] ?? 'announcement_image');

    $theme = resolveEmailTheme($isAnnouncement, $typeLabel);

    $safeSubject    = htmlspecialchars($subject, ENT_QUOTES, 'UTF-8');
    $safeType       = htmlspecialchars($typeLabel, ENT_QUOTES, 'UTF-8');
    $safeFrom       = htmlspecialchars($fromEmail, ENT_QUOTES, 'UTF-8');
    $safeSenderName = htmlspecialchars($senderName, ENT_QUOTES, 'UTF-8');
    $safeAttName    = htmlspecialchars($attachmentName, ENT_QUOTES, 'UTF-8');
    $safeImageCid   = htmlspecialchars($embeddedImageCid, ENT_QUOTES, 'UTF-8');

    $dateShort = date('M d, Y');
    $dateFull  = date('M d, Y \a\t h:i A');
    $year      = date('Y');

    // Convert plain newlines when the message has no HTML block/break markup
    if (!preg_match('/<(br|p|div|ul|ol|li)\b/i', $messageHtml)) {
        $messageHtml = nl2br($messageHtml);
    }

    $plainPreview = trim(preg_replace('/\s+/', ' ', strip_tags(str_replace(['<br>', '<br/>', '<br />', '</p>', '</div>'], ' ', $messageHtml))));
    $preheaderText = htmlspecialchars(mb_substr(($isAnnouncement ? "{$typeLabel}: {$subject} — " : "{$subject} — ") . $plainPreview, 0, 140), ENT_QUOTES, 'UTF-8');

    $logoBlock = $hasLogo
        ? "<img src='cid:worktrack_logo' alt='WorkTrack' height='36' style='display:block;height:36px;width:auto;border:0;border-radius:6px;' />"
        : "<div style='width:36px;height:36px;border-radius:8px;background-color:#0f172a;color:#ffffff;font-size:14px;font-weight:800;line-height:36px;text-align:center;'>WT</div>";

    $headerPillText = $isAnnouncement ? 'Official Announcement' : 'WorkTrack Mailer';

    if ($isAnnouncement) {
        $audienceMeta = ($sendScope === 'all') ? 'All Active Employees' : 'Selected Recipients';
        $heroEyebrow = "
            <table role='presentation' cellpadding='0' cellspacing='0' border='0' style='margin-bottom:12px;'>
                <tr>
                    <td style='background-color:{$theme['badgeBg']};color:{$theme['badgeText']};font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;padding:5px 12px;border-radius:999px;line-height:1.2;'>
                        {$safeType}
                    </td>
                    <td style='padding-left:10px;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:{$theme['eyebrowColor']};'>
                        Official Notice
                    </td>
                </tr>
            </table>
        ";
        $heroMeta = "From <strong style='color:#f8fafc;'>{$safeFrom}</strong> &nbsp;&bull;&nbsp; {$dateFull} &nbsp;&bull;&nbsp; {$audienceMeta}";
        $noticeCallout = "
            <table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' style='margin-bottom:22px;background-color:{$theme['accentSoft']};border:1px solid {$theme['accentBorder']};border-left:4px solid {$theme['badgeBg']};border-radius:8px;'>
                <tr>
                    <td style='padding:12px 16px;font-size:13px;line-height:1.5;color:#334155;'>
                        <strong style='color:#0f172a;'>Official {$safeType} Advisory</strong> &mdash; Please review the details below from <span style='color:#0f172a;font-weight:600;'>{$safeSenderName}</span>.
                    </td>
                </tr>
            </table>
        ";
    } else {
        $heroEyebrow = "
            <div style='margin-bottom:8px;font-size:11px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;color:{$theme['eyebrowColor']};'>
                Direct Communication
            </div>
        ";
        $heroMeta = "From <strong style='color:#f8fafc;'>{$safeFrom}</strong> &nbsp;&bull;&nbsp; {$dateFull}";
        $noticeCallout = '';
    }

    $embeddedImageBlock = '';
    if ($hasEmbeddedImage) {
        $embeddedImageBlock = "
            <table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' style='margin-bottom:22px;'>
                <tr>
                    <td align='center' style='background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:8px;'>
                        <img src='cid:{$safeImageCid}' alt='{$safeSubject}' width='548' style='display:block;width:100%;max-width:548px;height:auto;border:0;border-radius:8px;' />
                    </td>
                </tr>
            </table>
        ";
    }

    $attachmentBlock = '';
    if ($hasAttachment && $safeAttName !== '') {
        $attachmentBlock = "
            <table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' style='margin-top:24px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;'>
                <tr>
                    <td style='padding:13px 16px;'>
                        <div style='font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#64748b;margin-bottom:3px;'>Attachment Included</div>
                        <div style='font-size:14px;font-weight:600;color:#0f172a;'>{$safeAttName}</div>
                    </td>
                </tr>
            </table>
        ";
    }

    $senderInitial = strtoupper(substr(preg_replace('/[^a-zA-Z0-9]/', '', $fromEmail ?: $senderName), 0, 1) ?: 'W');

    return "<!DOCTYPE html>
<html lang='en'>
<head>
    <meta charset='UTF-8'>
    <meta name='viewport' content='width=device-width, initial-scale=1.0'>
    <title>{$safeSubject}</title>
    <style>
        body {
            margin: 0;
            padding: 0;
            background-color: #f1f5f9;
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            -webkit-font-smoothing: antialiased;
        }
        .wt-body-content p {
            margin: 0 0 14px 0;
        }
        .wt-body-content p:last-child {
            margin-bottom: 0;
        }
        .wt-body-content ul,
        .wt-body-content ol {
            margin: 0 0 14px 0;
            padding-left: 22px;
        }
        .wt-body-content li {
            margin-bottom: 6px;
        }
        .wt-body-content a {
            color: {$theme['accent']};
            text-decoration: underline;
        }
        @media only screen and (max-width: 620px) {
            .wt-outer-pad {
                padding: 16px 10px !important;
            }
            .wt-pad-x {
                padding-left: 20px !important;
                padding-right: 20px !important;
            }
            .wt-hero-title {
                font-size: 19px !important;
            }
        }
    </style>
</head>
<body style='margin:0;padding:0;background-color:#f1f5f9;font-family:\"Segoe UI\",Roboto,\"Helvetica Neue\",Arial,sans-serif;color:#1e293b;'>
    <div style='display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;'>
        {$preheaderText}
    </div>
    <table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' bgcolor='#f1f5f9' style='background-color:#f1f5f9;'>
        <tr>
            <td align='center' class='wt-outer-pad' style='padding:32px 16px;'>
                <table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' style='max-width:620px;width:100%;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 30px rgba(15,23,42,0.07);'>
                    <!-- Top Brand Accent Stripe -->
                    <tr>
                        <td height='5' bgcolor='{$theme['topColor']}' style='height:5px;line-height:5px;font-size:0;background-color:{$theme['topColor']};background:{$theme['topGrad']};'>&nbsp;</td>
                    </tr>

                    <!-- Clean White Brand Header (Logo blends seamlessly) -->
                    <tr>
                        <td class='wt-pad-x' bgcolor='#ffffff' style='background-color:#ffffff;padding:16px 28px;border-bottom:1px solid #e2e8f0;'>
                            <table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0'>
                                <tr>
                                    <td align='left' valign='middle'>
                                        <table role='presentation' cellpadding='0' cellspacing='0' border='0'>
                                            <tr>
                                                <td valign='middle' style='padding-right:12px;'>
                                                    <div style='background-color:#ffffff;border:1px solid #e2e8f0;border-radius:9px;padding:3px 6px;display:inline-block;'>
                                                        {$logoBlock}
                                                    </div>
                                                </td>
                                                <td valign='middle'>
                                                    <div style='font-size:17px;font-weight:700;color:#0f172a;letter-spacing:-0.2px;line-height:1.2;'>WorkTrack</div>
                                                    <div style='font-size:11.5px;color:#64748b;line-height:1.3;margin-top:1px;'>Workforce &amp; Timekeeping</div>
                                                </td>
                                            </tr>
                                        </table>
                                    </td>
                                    <td align='right' valign='middle'>
                                        <div style='display:inline-block;padding:4px 10px;border-radius:999px;background-color:{$theme['pillBg']};color:{$theme['pillText']};font-size:11px;font-weight:700;letter-spacing:0.4px;'>
                                            {$headerPillText}
                                        </div>
                                        <div style='font-size:11px;color:#94a3b8;margin-top:4px;'>{$dateShort}</div>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    <!-- Hero Subject Banner -->
                    <tr>
                        <td class='wt-pad-x' bgcolor='{$theme['heroBg']}' style='background-color:{$theme['heroBg']};background:{$theme['heroGrad']};padding:26px 28px;'>
                            {$heroEyebrow}
                            <h1 class='wt-hero-title' style='margin:0 0 12px 0;font-size:22px;line-height:1.32;font-weight:700;color:#ffffff;letter-spacing:-0.3px;'>
                                {$safeSubject}
                            </h1>
                            <div style='font-size:12.5px;line-height:1.5;color:#cbd5e1;'>
                                {$heroMeta}
                            </div>
                        </td>
                    </tr>

                    <!-- Message Body -->
                    <tr>
                        <td class='wt-pad-x' bgcolor='#ffffff' style='background-color:#ffffff;padding:28px 28px 24px 28px;'>
                            {$noticeCallout}
                            {$embeddedImageBlock}
                            <div class='wt-body-content' style='font-size:15.5px;line-height:1.72;color:#1e293b;word-break:break-word;'>
                                {$messageHtml}
                            </div>
                            {$attachmentBlock}

                            <!-- Sender Attribution Row -->
                            <table role='presentation' width='100%' cellpadding='0' cellspacing='0' border='0' style='margin-top:28px;padding-top:18px;border-top:1px solid #e2e8f0;'>
                                <tr>
                                    <td valign='middle'>
                                        <table role='presentation' cellpadding='0' cellspacing='0' border='0'>
                                            <tr>
                                                <td valign='middle' style='padding-right:10px;'>
                                                    <div style='width:32px;height:32px;border-radius:999px;background-color:#0f172a;color:#ffffff;font-size:13px;font-weight:700;line-height:32px;text-align:center;'>
                                                        {$senderInitial}
                                                    </div>
                                                </td>
                                                <td valign='middle'>
                                                    <div style='font-size:13px;font-weight:600;color:#0f172a;line-height:1.3;'>{$safeSenderName}</div>
                                                    <div style='font-size:12px;color:#64748b;line-height:1.3;'>{$safeFrom}</div>
                                                </td>
                                            </tr>
                                        </table>
                                    </td>
                                    <td align='right' valign='middle' style='font-size:11.5px;color:#94a3b8;'>
                                        Dispatched via WorkTrack
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td class='wt-pad-x' bgcolor='#f8fafc' style='background-color:#f8fafc;padding:20px 28px;border-top:1px solid #e2e8f0;text-align:center;'>
                            <div style='font-size:12.5px;font-weight:600;color:#475569;margin-bottom:4px;'>
                                WorkTrack &bull; Employee Management &amp; DTR System
                            </div>
                            <div style='font-size:12px;line-height:1.5;color:#64748b;'>
                                This is an automated notification. Please do not reply directly unless instructed by the sender.
                            </div>
                            <div style='font-size:11.5px;color:#94a3b8;margin-top:8px;'>
                                &copy; {$year} WorkTrack. All rights reserved.
                            </div>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>";
}

/**
 * Resolve valid deduplicated email addresses for active users (including active admins).
 * When $specificUserIds is provided and non-empty, restricts selection to those active users.
 */
function resolveActiveEmployeeRecipients(PDO $conn, ?array $specificUserIds = null): array
{
    if (is_array($specificUserIds) && !empty($specificUserIds)) {
        $cleanIds = array_values(array_unique(array_filter(array_map('intval', $specificUserIds), static fn($id) => $id > 0)));
        if (empty($cleanIds)) {
            return ['emails' => [], 'skipped_unregistered' => 0, 'total_checked' => 0];
        }
        $placeholders = implode(',', array_fill(0, count($cleanIds), '?'));
        $stmt = $conn->prepare("SELECT id, full_name, email FROM users WHERE is_active = 1 AND id IN ({$placeholders})");
        $stmt->execute($cleanIds);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    } else {
        $stmt = $conn->query("SELECT id, full_name, email FROM users WHERE is_active = 1");
        $rows = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
    }

    $emails = [];
    $seen = [];
    $skippedUnregistered = 0;

    foreach ($rows as $emp) {
        $empEmail = trim((string)($emp['email'] ?? ''));
        if ($empEmail === '' || !filter_var($empEmail, FILTER_VALIDATE_EMAIL)) {
            $skippedUnregistered++;
            continue;
        }
        $lower = strtolower($empEmail);
        if (!isset($seen[$lower])) {
            $seen[$lower] = true;
            $emails[] = $empEmail;
        }
    }

    return [
        'emails' => $emails,
        'skipped_unregistered' => $skippedUnregistered,
        'total_checked' => count($rows),
    ];
}

/**
 * Send a WorkTrack email (normal or announcement), archive it to sent_emails + PDF,
 * and record an audit log entry.
 *
 * Returns a structured array and never echoes or exits directly.
 */
function sendWorktrackEmail(PDO $conn, array $options): array
{
    $senderCredentials = getEmailSenderCredentials();

    $fromEmail = trim((string)($options['from_email'] ?? ''));
    $recipient = trim((string)($options['recipient'] ?? ''));
    $recipientUserIds = isset($options['recipient_user_ids']) && is_array($options['recipient_user_ids'])
        ? $options['recipient_user_ids']
        : [];
    $subject = trim((string)($options['subject'] ?? ''));
    $message = (string)($options['message'] ?? '');
    $isPlainText = !empty($options['is_plain_text']);
    $mode = strtolower(trim((string)($options['mode'] ?? 'normal')));
    $mode = ($mode === 'announcement') ? 'announcement' : 'normal';
    $announcementType = trim((string)($options['announcement_type'] ?? ''));
    $sendScope = strtolower(trim((string)($options['send_scope'] ?? 'specific')));
    $sendScope = ($sendScope === 'all') ? 'all' : 'specific';
    $sentBy = isset($options['sent_by']) && is_numeric($options['sent_by']) ? (int)$options['sent_by'] : null;

    $attachmentPath = trim((string)($options['attachment_path'] ?? ''));
    $attachmentName = trim((string)($options['attachment_name'] ?? ''));
    $attachmentIsUploadedTmp = !empty($options['attachment_is_uploaded_tmp']);
    $embedImagePath = trim((string)($options['embed_image_path'] ?? ''));
    $embedImageName = trim((string)($options['embed_image_name'] ?? ''));
    $logNotePrefix = trim((string)($options['log_note_prefix'] ?? ''));

    $plainCheck = $isPlainText ? trim($message) : trim(strip_tags($message));
    if ($subject === '' || $plainCheck === '' || $fromEmail === '') {
        return [
            'status' => 'error',
            'message' => 'Sender, subject, and description are required.',
        ];
    }

    if (!array_key_exists($fromEmail, $senderCredentials)) {
        return [
            'status' => 'error',
            'message' => 'Invalid sender account selected.',
        ];
    }

    $recipientList = [];
    $skippedUnregistered = 0;

    if ($mode === 'announcement' && $sendScope === 'all') {
        $resolved = resolveActiveEmployeeRecipients($conn, null);
        $recipientList = $resolved['emails'];
        $skippedUnregistered = $resolved['skipped_unregistered'];

        if (empty($recipientList)) {
            return [
                'status' => 'error',
                'message' => 'No active employees have a registered valid email address.',
                'skipped_unregistered' => $skippedUnregistered,
            ];
        }
    } elseif ($mode === 'announcement' && $sendScope === 'specific' && !empty($recipientUserIds)) {
        $resolved = resolveActiveEmployeeRecipients($conn, $recipientUserIds);
        $recipientList = $resolved['emails'];
        $skippedUnregistered = $resolved['skipped_unregistered'];

        if (empty($recipientList)) {
            return [
                'status' => 'error',
                'message' => 'None of the selected employees have a registered valid email address.',
                'skipped_unregistered' => $skippedUnregistered,
            ];
        }
    } else {
        if ($recipient === '') {
            return [
                'status' => 'error',
                'message' => 'Please provide at least one recipient email.',
            ];
        }

        $rawRecipients = array_values(array_filter(array_map('trim', explode(',', $recipient))));
        if (empty($rawRecipients)) {
            return [
                'status' => 'error',
                'message' => 'Please provide at least one valid recipient email.',
            ];
        }

        $seenEmails = [];
        foreach ($rawRecipients as $addr) {
            if (!filter_var($addr, FILTER_VALIDATE_EMAIL)) {
                return [
                    'status' => 'error',
                    'message' => "Invalid recipient email address: {$addr}",
                ];
            }
            $lower = strtolower($addr);
            if (!isset($seenEmails[$lower])) {
                $seenEmails[$lower] = true;
                $recipientList[] = $addr;
            }
        }
    }

    $hasAttachment = ($attachmentPath !== '' && is_file($attachmentPath));
    if ($hasAttachment && $attachmentName === '') {
        $attachmentName = basename($attachmentPath);
    }

    $hasEmbeddedImage = ($embedImagePath !== '' && is_file($embedImagePath));
    if ($hasEmbeddedImage && $embedImageName === '') {
        $embedImageName = basename($embedImagePath);
    }

    $senderConfig   = $senderCredentials[$fromEmail];
    $senderPassword = $senderConfig['password'];
    $smtpHost       = $senderConfig['host'];
    $smtpPort       = $senderConfig['port'];
    $smtpSecure     = $senderConfig['secure'];

    // Prevent PHP script timeout when emailing many employees individually
    if (count($recipientList) > 1) {
        @set_time_limit(0);
    }

    $mail = new PHPMailer(true);

    try {
        $mail->isSMTP();
        $mail->Host       = $smtpHost;
        $mail->SMTPAuth   = true;
        $mail->Username   = $fromEmail;
        $mail->Password   = $senderPassword;
        $mail->SMTPSecure = $smtpSecure;
        $mail->Port       = $smtpPort;
        $mail->Timeout    = 20;
        $mail->CharSet    = 'UTF-8';

        $isAnnouncement = ($mode === 'announcement');
        $senderDisplayName = trim((string)($options['sender_display_name'] ?? ''));
        if ($senderDisplayName === '') {
            $senderDisplayName = $isAnnouncement ? 'WorkTrack Announcements' : 'WorkTrack';
        }
        $mail->setFrom($fromEmail, $senderDisplayName);

        // Optional downloadable attachment
        if ($hasAttachment) {
            $attMime = detectEmailFileMime($attachmentPath, $attachmentName);
            $mail->addAttachment($attachmentPath, $attachmentName, PHPMailer::ENCODING_BASE64, $attMime);
        }

        // Optional inline embedded announcement image
        if ($hasEmbeddedImage) {
            $embedMime = detectEmailFileMime($embedImagePath, $embedImageName);
            $mail->addEmbeddedImage($embedImagePath, 'announcement_image', $embedImageName, PHPMailer::ENCODING_BASE64, $embedMime);
        }

        // Embed WorkTrack logo
        $logoPath = resolveWorktrackLogoPath();
        $hasLogo = ($logoPath !== '' && is_file($logoPath));
        if ($hasLogo) {
            $mail->addEmbeddedImage($logoPath, 'worktrack_logo');
        }

        // Content
        $mail->isHTML(true);
        $typeLabel = $announcementType !== '' ? $announcementType : 'General Announcement';
        if ($isAnnouncement) {
            $emailSubject = stripos($subject, $typeLabel) !== false
                ? "[Announcement] {$subject}"
                : "[Announcement: {$typeLabel}] {$subject}";
        } else {
            $emailSubject = $subject;
        }
        $mail->Subject = $emailSubject;

        if ($isPlainText) {
            $messageHtml = nl2br(htmlspecialchars($message, ENT_QUOTES, 'UTF-8'));
        } else {
            $allowedTags = '<br><b><i><u><strong><em><div><p><span><ul><li><ol><a>';
            $messageHtml = strip_tags($message, $allowedTags);
        }

        $safeSubjectHtml = htmlspecialchars($subject, ENT_QUOTES, 'UTF-8');
        $announcementBanner = '';

        if ($isAnnouncement) {
            $safeTypeHtml = htmlspecialchars($typeLabel, ENT_QUOTES, 'UTF-8');
            $announcementBanner = "
                <div style='margin-bottom:18px;padding:14px 16px;border-radius:10px;background-color:#fffbeb;border:1px solid #fde68a;'>
                    <div style='display:inline-block;padding:4px 10px;border-radius:999px;background-color:#f59e0b;color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;margin-bottom:8px;'>{$safeTypeHtml}</div>
                    <h2 style='margin:0;font-size:18px;line-height:1.35;color:#0f172a;'>{$safeSubjectHtml}</h2>
                </div>
            ";
        }

        $htmlTemplate = buildEmailHtmlTemplate([
            'is_announcement'    => $isAnnouncement,
            'type_label'         => $typeLabel,
            'subject'            => $subject,
            'message_html'       => $messageHtml,
            'from_email'         => $fromEmail,
            'sender_name'        => $senderDisplayName,
            'send_scope'         => $sendScope,
            'has_logo'           => $hasLogo,
            'has_attachment'     => $hasAttachment,
            'attachment_name'    => $attachmentName,
            'has_embedded_image' => $hasEmbeddedImage,
            'embedded_image_cid' => 'announcement_image',
        ]);

        $mail->Body    = $htmlTemplate;
        $mail->AltBody = trim(strip_tags(($isAnnouncement ? ($subject . "\n\n") : '') . $message));

        // Send individually per recipient when sending announcements or multiple recipients
        // so mixed providers (iCloud, Yahoo, Gmail, custom domains) don't expose personal emails
        // or fail the entire batch if one address rejects.
        $sentRecipients = [];
        $failedRecipients = [];

        if ($isAnnouncement || count($recipientList) > 1) {
            $mail->SMTPKeepAlive = true;
            foreach ($recipientList as $addr) {
                $mail->clearAddresses();
                $mail->addAddress($addr);
                try {
                    $mail->send();
                    $sentRecipients[] = $addr;
                } catch (PHPMailerException $sendEx) {
                    $failedRecipients[] = [
                        'email' => $addr,
                        'error' => $mail->ErrorInfo ?: $sendEx->getMessage(),
                    ];
                    error_log("Mailer per-recipient failure ({$addr}): " . ($mail->ErrorInfo ?: $sendEx->getMessage()));
                }
            }
            $mail->smtpClose();

            if (empty($sentRecipients)) {
                $firstErr = $failedRecipients[0]['error'] ?? 'Unknown SMTP error';
                return [
                    'status' => 'error',
                    'message' => "Message could not be sent to any recipient. Mailer Error: {$firstErr}",
                    'sent_count' => 0,
                    'failed_count' => count($failedRecipients),
                    'failed_recipients' => $failedRecipients,
                    'skipped_unregistered' => $skippedUnregistered,
                ];
            }
        } else {
            $mail->addAddress($recipientList[0]);
            $mail->send();
            $sentRecipients[] = $recipientList[0];
        }

        $actualRecipientsStr = implode(', ', $sentRecipients);
        $archiveMessageHtml = $isAnnouncement ? ($announcementBanner . $messageHtml) : $messageHtml;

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
            if ($hasAttachment && $attachmentPath !== '') {
                $attDir = $monthDir . '/attachments';
                if (!file_exists($attDir)) {
                    mkdir($attDir, 0777, true);
                }
                $safeAttName = preg_replace('/[^a-zA-Z0-9._-]/', '_', basename($attachmentName));
                $attRelPath = $folderPath . '/attachments/' . $fileBase . '_' . $safeAttName;
                $attDest = $baseSentDir . '/' . $attRelPath;

                $copied = $attachmentIsUploadedTmp
                    ? (@move_uploaded_file($attachmentPath, $attDest) || @copy($attachmentPath, $attDest))
                    : @copy($attachmentPath, $attDest);

                if ($copied) {
                    $attSize = (int)@filesize($attDest);
                } else {
                    $attRelPath = null;
                }
            }

            $pdfRelPath = $folderPath . '/' . $fileBase . '.pdf';
            $pdfBinary = EmailPdfGenerator::renderEmail([
                'from_email'      => $fromEmail,
                'recipient'       => $actualRecipientsStr,
                'subject'         => $emailSubject,
                'message_html'    => $archiveMessageHtml,
                'sent_at'         => date('M d, Y h:i A'),
                'attachment_name' => $hasAttachment ? $attachmentName : '',
                'attachment_size' => $attSize,
                'logo_path'       => $hasLogo ? $logoPath : '',
            ]);
            file_put_contents($baseSentDir . '/' . $pdfRelPath, $pdfBinary);

            $fileSize = file_exists($baseSentDir . '/' . $pdfRelPath)
                ? (int)filesize($baseSentDir . '/' . $pdfRelPath)
                : strlen($pdfBinary);

            $plainText = trim(preg_replace('/\s+/', ' ', strip_tags(str_replace(['<br>', '<br/>', '<br />', '</p>', '</div>'], "\n", $archiveMessageHtml))));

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
            } catch (Throwable $colEx) {
            }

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
                ':sent_by'         => $sentBy,
                ':from_email'      => $fromEmail,
                ':recipient'       => $actualRecipientsStr,
                ':subject'         => $emailSubject,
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

            if ($sentBy && function_exists('logAction')) {
                $logActionType = !empty($options['log_action_type'])
                    ? (string)$options['log_action_type']
                    : ($isAnnouncement ? 'SEND_ANNOUNCEMENT_EMAIL' : 'SEND_EMAIL');
                $prefix = $logNotePrefix !== '' ? ($logNotePrefix . ' ') : '';
                logAction(
                    $conn,
                    $sentBy,
                    $logActionType,
                    "{$prefix}Sent {$mode} email from {$fromEmail} to {$actualRecipientsStr} (Subject: {$emailSubject})"
                );
            }
        } catch (Throwable $archiveEx) {
            error_log("Failed to archive sent email: " . $archiveEx->getMessage());
        }

        $sentCount = count($sentRecipients);
        $failedCount = count($failedRecipients);
        if ($isAnnouncement) {
            $summaryMsg = "Announcement email sent to {$sentCount} registered employee" . ($sentCount === 1 ? '' : 's') . ".";
            if ($skippedUnregistered > 0) {
                $summaryMsg .= " {$skippedUnregistered} employee" . ($skippedUnregistered === 1 ? ' has' : 's have') . " no registered email and could not receive it.";
            }
            if ($failedCount > 0) {
                $summaryMsg .= " {$failedCount} recipient" . ($failedCount === 1 ? '' : 's') . " failed to deliver.";
            }
        } else {
            $summaryMsg = "Email has been sent successfully.";
            if ($failedCount > 0) {
                $summaryMsg = "Email sent to {$sentCount} recipient(s), {$failedCount} failed.";
            }
        }

        return [
            'status' => 'success',
            'message' => $summaryMsg,
            'archived' => $archived,
            'saved_email_id' => $savedEmailId,
            'folder_path' => $folderPath,
            'mode' => $mode,
            'send_scope' => $sendScope,
            'sent_count' => $sentCount,
            'failed_count' => $failedCount,
            'failed_recipients' => $failedRecipients,
            'skipped_unregistered' => $skippedUnregistered,
            'details' => [
                'to' => $actualRecipientsStr,
                'subject' => $emailSubject,
                'has_attachment' => $hasAttachment,
                'attachment_name' => $attachmentName,
                'has_embedded_image' => $hasEmbeddedImage,
            ],
        ];
    } catch (PHPMailerException $e) {
        return [
            'status' => 'error',
            'message' => "Message could not be sent. Mailer Error: " . ($mail->ErrorInfo ?: $e->getMessage()),
            'sent_count' => 0,
            'failed_count' => count($recipientList),
            'skipped_unregistered' => $skippedUnregistered,
        ];
    } catch (Throwable $e) {
        return [
            'status' => 'error',
            'message' => "Message could not be sent: " . $e->getMessage(),
            'sent_count' => 0,
            'failed_count' => count($recipientList),
            'skipped_unregistered' => $skippedUnregistered,
        ];
    }
}
?>
