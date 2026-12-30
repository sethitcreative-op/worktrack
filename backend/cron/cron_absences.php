<?php
// backend/cron/cron_absences.php
// CLI-only maintenance job: auto-close past open shifts and mark absences for scheduled days.
// Usage: php backend/cron/cron_absences.php [YYYY-MM-DD]

require_once __DIR__ . '/../config/bootstrap.php';

if (PHP_SAPI !== 'cli') {
    $cronSecret = wtEnv('CRON_SECRET', '');
    $provided = (string)($_SERVER['HTTP_X_CRON_SECRET'] ?? '');
    if ($cronSecret === '' || $provided === '' || !hash_equals($cronSecret, $provided)) {
        wtJsonResponse(['status' => 'error', 'message' => 'Forbidden. CLI execution only.'], 403);
    }
}

require_once __DIR__ . '/../config/database.php';

$rawDate = PHP_SAPI === 'cli'
    ? ($argv[1] ?? date('Y-m-d', strtotime('-1 day')))
    : ($_GET['date'] ?? date('Y-m-d', strtotime('-1 day')));

if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$rawDate)) {
    $msg = 'Invalid date format. Expected YYYY-MM-DD.';
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, $msg . PHP_EOL);
        exit(1);
    }
    wtJsonResponse(['status' => 'error', 'message' => $msg], 400);
}

$dateToCheck = (string)$rawDate;
$today = date('Y-m-d');

try {
    // 1. Auto-close past open shifts for Timed employees using consistent OT calculation
    $autoCloseStmt = $conn->prepare("
        UPDATE attendance a
        JOIN users u ON a.user_id = u.id
        SET a.total_hours = ROUND(
                CASE
                    WHEN a.am_in > '2000-01-01' AND a.pm_out > '2000-01-01' THEN
                        GREATEST(0, (TIMESTAMPDIFF(SECOND, a.am_in, a.pm_out) / 3600) -
                            CASE
                                WHEN a.am_out > '2000-01-01' AND a.pm_in > '2000-01-01' THEN
                                    GREATEST(0.5, TIMESTAMPDIFF(SECOND, a.am_out, a.pm_in) / 3600)
                                ELSE
                                    IF(TIMESTAMPDIFF(SECOND, a.am_in, a.pm_out) / 3600 > 5, 0.5, 0.0)
                            END
                        )
                    ELSE 0
                END, 2),
            a.earnings = CASE
                WHEN a.am_in > '2000-01-01' AND a.pm_out > '2000-01-01' THEN
                    ROUND(
                        IF(
                            @hrs := ROUND(GREATEST(0, (TIMESTAMPDIFF(SECOND, a.am_in, a.pm_out) / 3600) -
                                CASE
                                    WHEN a.am_out > '2000-01-01' AND a.pm_in > '2000-01-01' THEN
                                        GREATEST(0.5, TIMESTAMPDIFF(SECOND, a.am_out, a.pm_in) / 3600)
                                    ELSE
                                        IF(TIMESTAMPDIFF(SECOND, a.am_in, a.pm_out) / 3600 > 5, 0.5, 0.0)
                                END
                            ), 2) > 8,
                            (8 * u.hourly_rate) + ((@hrs - 8) * IF(COALESCE(u.ot_rate, 0) > 0, u.ot_rate, u.hourly_rate)),
                            @hrs * u.hourly_rate
                        ), 2
                    )
                ELSE 0
            END,
            a.status = 'Missing Timeout',
            a.am_out = IF(a.am_in IS NOT NULL AND a.am_in > '2000-01-01' AND (a.am_out IS NULL OR a.am_out < '2000-01-01'), '1900-01-01 00:00:00', a.am_out),
            a.pm_out = IF(a.pm_in IS NOT NULL AND a.pm_in > '2000-01-01' AND (a.pm_out IS NULL OR a.pm_out < '2000-01-01'), '1900-01-01 00:00:00', a.pm_out)
        WHERE (
                (a.pm_in IS NOT NULL AND a.pm_in > '2000-01-01' AND (a.pm_out IS NULL OR a.pm_out < '2000-01-01'))
                OR (a.am_in IS NOT NULL AND a.am_in > '2000-01-01' AND (a.am_out IS NULL OR a.am_out < '2000-01-01') AND (a.pm_out IS NULL OR a.pm_out < '2000-01-01'))
              )
          AND a.date < :today
          AND COALESCE(a.is_manual, 0) = 0
          AND COALESCE(u.employee_type, 'Timed') != 'Fixed'
    ");
    $autoCloseStmt->execute([':today' => $today]);
    $closedCount = $autoCloseStmt->rowCount();

    // 2. Evaluate active users for absences on $dateToCheck (always filtering is_deleted = 0)
    $users = $conn->query("SELECT id FROM users WHERE COALESCE(is_active, 1) = 1")->fetchAll(PDO::FETCH_ASSOC);

    $holStmt = $conn->prepare("SELECT id FROM holidays WHERE holiday_date = :dt LIMIT 1");
    $holStmt->execute([':dt' => $dateToCheck]);
    $isHoliday = (bool)$holStmt->fetch();

    $schedStmt = $conn->prepare("
        SELECT id FROM events
        WHERE user_id = :uid
          AND event_date = :dt
          AND COALESCE(is_deleted, 0) = 0
          AND status = 'approved'
          AND (event_type = 'WS' OR title = 'Work Shift')
        LIMIT 1
    ");
    $leaveReqStmt = $conn->prepare("
        SELECT id FROM leave_requests
        WHERE user_id = :uid
          AND COALESCE(is_deleted, 0) = 0
          AND status = 'approved'
          AND :dt BETWEEN start_date AND end_date
        LIMIT 1
    ");
    $leaveEventStmt = $conn->prepare("
        SELECT id FROM events
        WHERE user_id = :uid
          AND event_date = :dt
          AND COALESCE(is_deleted, 0) = 0
          AND status = 'approved'
          AND event_type IN ('VL', 'SL', 'PDO', 'Birthday', 'Meeting', 'Holiday', 'HL')
        LIMIT 1
    ");
    $checkAttStmt = $conn->prepare("SELECT id, am_in, pm_out, status FROM attendance WHERE user_id = :uid AND date = :dt LIMIT 1");
    $insAttStmt = $conn->prepare("INSERT INTO attendance (user_id, date, status, total_hours, earnings) VALUES (:uid, :dt, :status, 0, 0)");
    $updAttStmt = $conn->prepare("UPDATE attendance SET status = :status WHERE id = :id");

    $absentCount = 0;
    $protectedStatuses = ['Rescheduled', 'Leave', 'Holiday', 'Present', 'Missing Timeout'];

    foreach ($users as $user) {
        $uid = (int)$user['id'];
        $targetStatus = null;

        if ($isHoliday) {
            $targetStatus = 'Holiday';
        } else {
            $leaveReqStmt->execute([':uid' => $uid, ':dt' => $dateToCheck]);
            $leaveEventStmt->execute([':uid' => $uid, ':dt' => $dateToCheck]);
            if ($leaveReqStmt->fetch() || $leaveEventStmt->fetch()) {
                $targetStatus = 'Leave';
            } else {
                $schedStmt->execute([':uid' => $uid, ':dt' => $dateToCheck]);
                if ($schedStmt->fetch()) {
                    $targetStatus = 'Absent';
                }
            }
        }

        if ($targetStatus === null) {
            continue;
        }

        $checkAttStmt->execute([':uid' => $uid, ':dt' => $dateToCheck]);
        $record = $checkAttStmt->fetch(PDO::FETCH_ASSOC);

        if (!$record) {
            $insAttStmt->execute([':uid' => $uid, ':dt' => $dateToCheck, ':status' => $targetStatus]);
            if ($targetStatus === 'Absent') {
                $absentCount++;
            }
        } elseif (empty($record['am_in']) && empty($record['pm_out']) && !in_array($record['status'], $protectedStatuses, true) && $record['status'] !== $targetStatus) {
            $updAttStmt->execute([':status' => $targetStatus, ':id' => (int)$record['id']]);
            if ($targetStatus === 'Absent') {
                $absentCount++;
            }
        }
    }

    $summary = "Maintenance complete for {$dateToCheck} (ET): {$absentCount} marked Absent, {$closedCount} past shifts auto-closed.";
    if (PHP_SAPI === 'cli') {
        echo $summary . PHP_EOL;
        exit(0);
    }
    wtJsonResponse(['status' => 'success', 'message' => $summary]);
} catch (Throwable $e) {
    wtServerError($e, 'Cron absence job failed.');
}
