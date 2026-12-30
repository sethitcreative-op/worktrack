<?php
// backend/api/dtr.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/logger.php';

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$data = json_decode((string)file_get_contents('php://input'));
$action = (string)($_GET['action'] ?? ($data->action ?? ''));

function wtCalculateTotalHours(?string $am_in, ?string $am_out, ?string $pm_in, ?string $pm_out): float {
    $total_hours = 0.0;
    $t_am_in = ($am_in && !str_contains($am_in, '1900-01-01')) ? strtotime($am_in) : null;
    $t_am_out = ($am_out && !str_contains($am_out, '1900-01-01')) ? strtotime($am_out) : null;
    $t_pm_in = ($pm_in && !str_contains($pm_in, '1900-01-01')) ? strtotime($pm_in) : null;
    $t_pm_out = ($pm_out && !str_contains($pm_out, '1900-01-01')) ? strtotime($pm_out) : null;

    if ($t_am_in && $t_pm_out) {
        $gross_hours = max(0, $t_pm_out - $t_am_in) / 3600;
        if ($t_am_out && $t_pm_in) {
            $lunch_duration_hours = max(0, $t_pm_in - $t_am_out) / 3600;
            $deduction_hours = max(0.5, $lunch_duration_hours);
        } else {
            $deduction_hours = ($gross_hours > 5) ? 0.5 : 0.0;
        }
        $total_hours = max(0, $gross_hours - $deduction_hours);
    }
    return round($total_hours, 2);
}

/**
 * Single source of truth for daily attendance earnings.
 * Fixed employees earn weekly_rate / 5 per working/leave day (so 5 days = 1x weekly_rate).
 * Timed employees earn hourly_rate for first 8 hours and ot_rate (or hourly_rate) beyond 8 hours.
 */
function wtCalculateEarnings(array $userRow, float $total_hours, string $status = 'Present'): float {
    $nonPaidStatuses = ['Absent', 'Holiday', 'Rescheduled'];
    if (in_array($status, $nonPaidStatuses, true)) {
        return 0.0;
    }
    $empType = ($userRow['employee_type'] ?? 'Timed') === 'Fixed' ? 'Fixed' : 'Timed';
    $hourlyRate = (float)($userRow['hourly_rate'] ?? 0);
    $weeklyRate = (float)($userRow['weekly_rate'] ?? 0);
    $otRate = (float)($userRow['ot_rate'] ?? 0);

    if ($empType === 'Fixed') {
        $dailyBase = round($weeklyRate / 5, 2);
        $otHours = max(0.0, $total_hours - 10.0);
        return round($dailyBase + ($otHours * $otRate), 2);
    }

    if ($total_hours > 8.0) {
        $regHours = 8.0;
        $otHours = $total_hours - 8.0;
        $effectiveOtRate = $otRate > 0 ? $otRate : $hourlyRate;
        return round(($regHours * $hourlyRate) + ($otHours * $effectiveOtRate), 2);
    }
    return round($total_hours * $hourlyRate, 2);
}

try {
    // ── Read-only GET actions ────────────────────────────────────────────────
    if ($action === 'get_records') {
        enforceHttpMethod(['GET']);
        $authUser = requireAuth($conn);
        $isAdmin = ($authUser['role'] === 'admin');

        $requestedUserId = isset($_GET['user_id']) && $_GET['user_id'] !== '' ? (int)$_GET['user_id'] : 0;
        $targetUserId = $isAdmin ? $requestedUserId : (int)$authUser['id'];

        $startDate = trim((string)($_GET['start_date'] ?? ''));
        $endDate = trim((string)($_GET['end_date'] ?? ''));
        $hasPagination = isset($_GET['page']) || isset($_GET['limit']);
        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = $hasPagination ? min(500, max(10, (int)($_GET['limit'] ?? 200))) : 5000;
        $offset = ($page - 1) * $limit;

        $conditions = [];
        $params = [];

        if ($targetUserId > 0) {
            $conditions[] = 'a.user_id = :user_id';
            $params[':user_id'] = $targetUserId;
        }
        if ($startDate !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate)) {
            $conditions[] = 'a.date >= :start_date';
            $params[':start_date'] = $startDate;
        }
        if ($endDate !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $endDate)) {
            $conditions[] = 'a.date <= :end_date';
            $params[':end_date'] = $endDate;
        }

        $whereSql = !empty($conditions) ? (' WHERE ' . implode(' AND ', $conditions)) : '';

        $countStmt = $conn->prepare("SELECT COUNT(*) FROM attendance a{$whereSql}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $query = "
            SELECT a.*, u.full_name, u.hourly_rate, u.weekly_rate, u.ot_rate, u.employee_type
            FROM attendance a
            JOIN users u ON a.user_id = u.id
            {$whereSql}
            ORDER BY a.date DESC, a.id DESC
            LIMIT {$limit} OFFSET {$offset}
        ";
        $stmt = $conn->prepare($query);
        $stmt->execute($params);
        $records = $stmt->fetchAll(PDO::FETCH_ASSOC);

        wtJsonResponse([
            'status' => 'success',
            'data' => $records,
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'total_pages' => (int)ceil($total / max(1, $limit)),
            ],
        ]);
    }

    if ($action === 'get_overtime') {
        enforceHttpMethod(['GET']);
        $authUser = requireAuth($conn);
        $isAdmin = ($authUser['role'] === 'admin');
        $requestedUserId = isset($_GET['user_id']) && $_GET['user_id'] !== '' ? (int)$_GET['user_id'] : 0;
        $targetUserId = $isAdmin ? $requestedUserId : (int)$authUser['id'];

        if ($targetUserId > 0) {
            $stmt = $conn->prepare("SELECT * FROM employee_overtime WHERE user_id = :user_id");
            $stmt->execute([':user_id' => $targetUserId]);
        } else {
            $stmt = $conn->query("SELECT * FROM employee_overtime");
        }
        wtJsonResponse(['status' => 'success', 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($action === 'get_grand_total_overrides') {
        enforceHttpMethod(['GET']);
        $authUser = requireAuth($conn);
        if ($authUser['role'] === 'admin') {
            $stmt = $conn->query("SELECT * FROM dtr_grand_total_overrides");
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        } else {
            $stmt = $conn->prepare("SELECT * FROM dtr_grand_total_overrides WHERE user_id = :uid");
            $stmt->execute([':uid' => (int)$authUser['id']]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        }
        wtJsonResponse(['status' => 'success', 'data' => $rows]);
    }

    // ── Employee punch actions (POST only, self only) ────────────────────────
    if (in_array($action, ['am_in', 'am_out', 'pm_in', 'pm_out', 'fixed_in'], true)) {
        enforceHttpMethod(['POST']);
        $authUser = requireAuth($conn);
        $user_id = (int)$authUser['id'];

        $server_time = date('H:i:s');
        $server_date = date('Y-m-d');
        $server_datetime = $server_date . ' ' . $server_time;
        $action_name = strtoupper(str_replace('_', ' ', $action));

        $conn->beginTransaction();

        $fetch_stmt = $conn->prepare("
            SELECT a.*, u.hourly_rate, u.weekly_rate, u.ot_rate, u.employee_type
            FROM attendance a
            JOIN users u ON a.user_id = u.id
            WHERE a.user_id = :user_id AND a.date = :server_date
            ORDER BY a.id DESC
            LIMIT 1
            FOR UPDATE
        ");
        $fetch_stmt->execute([':user_id' => $user_id, ':server_date' => $server_date]);
        $record = $fetch_stmt->fetch(PDO::FETCH_ASSOC);

        if (!$record) {
            $userStmt = $conn->prepare("SELECT hourly_rate, weekly_rate, ot_rate, employee_type FROM users WHERE id = :user_id LIMIT 1");
            $userStmt->execute([':user_id' => $user_id]);
            $userData = $userStmt->fetch(PDO::FETCH_ASSOC) ?: [];

            $total_hours = ($action === 'fixed_in') ? 10.0 : 0.0;
            $earnings = ($action === 'fixed_in') ? wtCalculateEarnings($userData, $total_hours, 'Present') : 0.0;
            $targetCol = ($action === 'fixed_in') ? 'am_in' : $action;

            $stmt = $conn->prepare("
                INSERT INTO attendance (user_id, date, {$targetCol}, status, total_hours, earnings)
                VALUES (:user_id, :server_date, :server_datetime, 'Present', :total_hours, :earnings)
            ");
            $stmt->execute([
                ':user_id' => $user_id,
                ':server_date' => $server_date,
                ':server_datetime' => $server_datetime,
                ':total_hours' => $total_hours,
                ':earnings' => $earnings,
            ]);
            $conn->commit();

            logAction($conn, $user_id, 'DTR_' . strtoupper($action), "Employee logged {$action_name} at {$server_datetime}.");
            wtJsonResponse(['status' => 'success', 'message' => "{$action_name} logged successfully."]);
        }

        if ($action === 'fixed_in') {
            $conn->commit();
            wtJsonResponse(['status' => 'success', 'message' => 'Already marked present.']);
        }

        $am_in = ($action === 'am_in') ? $server_datetime : $record['am_in'];
        $am_out = ($action === 'am_out') ? $server_datetime : $record['am_out'];
        $pm_in = ($action === 'pm_in') ? $server_datetime : $record['pm_in'];
        $pm_out = ($action === 'pm_out') ? $server_datetime : $record['pm_out'];

        $recordEmpType = ($record['employee_type'] ?? 'Timed') === 'Fixed' ? 'Fixed' : 'Timed';
        if ($recordEmpType !== 'Fixed') {
            $has_am_out = !empty($am_out) && !str_contains($am_out, '1900-01-01') && $am_out >= '2000-01-01';
            $has_pm_in = !empty($pm_in) && !str_contains($pm_in, '1900-01-01') && $pm_in >= '2000-01-01';
            if ($action === 'pm_out' && !$has_am_out && !$has_pm_in) {
                if (!empty($am_in) && date('H:i:s', strtotime($am_in)) < '12:00:00' && date('H:i:s') >= '13:00:00') {
                    $am_out = $record['date'] . ' 12:30:00';
                    $pm_in = $record['date'] . ' 13:00:00';
                }
            }
        }

        $total_hours = (!$pm_out || str_contains($pm_out, '1900-01-01'))
            ? 0.0
            : wtCalculateTotalHours($am_in, $am_out, $pm_in, $pm_out);

        $earnings = ($total_hours > 0 || $recordEmpType === 'Fixed')
            ? wtCalculateEarnings($record, $total_hours, 'Present')
            : 0.0;

        $stmt = $conn->prepare("
            UPDATE attendance
            SET am_in = :am_in, am_out = :am_out, pm_in = :pm_in, pm_out = :pm_out,
                total_hours = :total_hours, earnings = :earnings
            WHERE id = :id
        ");
        $stmt->execute([
            ':am_in' => $am_in,
            ':am_out' => $am_out,
            ':pm_in' => $pm_in,
            ':pm_out' => $pm_out,
            ':total_hours' => $total_hours,
            ':earnings' => $earnings,
            ':id' => (int)$record['id'],
        ]);
        $conn->commit();

        logAction($conn, $user_id, 'DTR_' . strtoupper($action), "Employee logged {$action_name} at {$server_datetime} (Total Hours Logged: {$total_hours}).");
        wtJsonResponse(['status' => 'success', 'message' => "{$action_name} logged successfully."]);
    }

    // ── Admin-only DTR mutation actions ──────────────────────────────────────
    if ($action === 'edit_record') {
        enforceHttpMethod(['POST', 'PUT']);
        $admin = requireAdmin($conn);

        $record_id = (int)($data->record_id ?? 0);
        if ($record_id <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Record ID is required.'], 400);
        }

        $am_in = isset($data->am_in) && $data->am_in !== '' ? (string)$data->am_in : null;
        $am_out = isset($data->am_out) && $data->am_out !== '' ? (string)$data->am_out : null;
        $pm_in = isset($data->pm_in) && $data->pm_in !== '' ? (string)$data->pm_in : null;
        $pm_out = isset($data->pm_out) && $data->pm_out !== '' ? (string)$data->pm_out : null;
        $status = (string)($data->status ?? 'Present');

        $fetch_stmt = $conn->prepare("
            SELECT a.user_id, a.date AS record_date, u.hourly_rate, u.weekly_rate, u.ot_rate, u.employee_type
            FROM attendance a
            JOIN users u ON a.user_id = u.id
            WHERE a.id = :record_id
            LIMIT 1
        ");
        $fetch_stmt->execute([':record_id' => $record_id]);
        $record = $fetch_stmt->fetch(PDO::FETCH_ASSOC);
        if (!$record) {
            wtJsonResponse(['status' => 'error', 'message' => 'Record not found.'], 404);
        }

        $empType = ($record['employee_type'] ?? 'Timed') === 'Fixed' ? 'Fixed' : 'Timed';
        $total_hours = 0.0;
        if (strcasecmp($status, 'Leave') === 0) {
            $total_hours = 10.0;
        } elseif (!in_array($status, ['Absent', 'Leave', 'Holiday', 'Rescheduled'], true)) {
            $total_hours = (isset($data->total_hours) && $data->total_hours !== '')
                ? max(0.0, (float)$data->total_hours)
                : wtCalculateTotalHours($am_in, $am_out, $pm_in, $pm_out);
            if ($empType === 'Fixed' && $total_hours == 0.0) {
                $total_hours = 10.0;
            }
        }
        $earnings = wtCalculateEarnings($record, $total_hours, $status);

        $stmt = $conn->prepare("
            UPDATE attendance
            SET am_in = :am_in, am_out = :am_out, pm_in = :pm_in, pm_out = :pm_out,
                total_hours = :total_hours, earnings = :earnings, status = :status, is_manual = 1
            WHERE id = :record_id
        ");
        $stmt->execute([
            ':am_in' => $am_in,
            ':am_out' => $am_out,
            ':pm_in' => $pm_in,
            ':pm_out' => $pm_out,
            ':total_hours' => $total_hours,
            ':earnings' => $earnings,
            ':status' => $status,
            ':record_id' => $record_id,
        ]);

        logAction($conn, $admin['id'], 'DTR_EDIT_RECORD', "Admin {$admin['full_name']} edited attendance record #{$record_id} for user ID {$record['user_id']} on {$record['record_date']}.");
        wtJsonResponse(['status' => 'success', 'message' => 'Record updated successfully.']);
    }

    if ($action === 'add_record') {
        enforceHttpMethod(['POST']);
        $admin = requireAdmin($conn);

        $user_id = (int)($data->user_id ?? 0);
        $date = trim((string)($data->date ?? ''));
        if ($user_id <= 0 || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            wtJsonResponse(['status' => 'error', 'message' => 'Valid user_id and date (YYYY-MM-DD) are required.'], 400);
        }

        $am_in = isset($data->am_in) && $data->am_in !== '' ? (string)$data->am_in : null;
        $am_out = isset($data->am_out) && $data->am_out !== '' ? (string)$data->am_out : null;
        $pm_in = isset($data->pm_in) && $data->pm_in !== '' ? (string)$data->pm_in : null;
        $pm_out = isset($data->pm_out) && $data->pm_out !== '' ? (string)$data->pm_out : null;
        $status = (string)($data->status ?? 'Present');

        $fetch_stmt = $conn->prepare("SELECT hourly_rate, weekly_rate, ot_rate, employee_type FROM users WHERE id = :user_id LIMIT 1");
        $fetch_stmt->execute([':user_id' => $user_id]);
        $user = $fetch_stmt->fetch(PDO::FETCH_ASSOC);
        if (!$user) {
            wtJsonResponse(['status' => 'error', 'message' => 'User not found.'], 404);
        }

        $empType = ($user['employee_type'] ?? 'Timed') === 'Fixed' ? 'Fixed' : 'Timed';
        $total_hours = 0.0;
        if (strcasecmp($status, 'Leave') === 0) {
            $total_hours = 10.0;
        } elseif (!in_array($status, ['Absent', 'Leave', 'Holiday', 'Rescheduled'], true)) {
            $total_hours = (isset($data->total_hours) && $data->total_hours !== '')
                ? max(0.0, (float)$data->total_hours)
                : wtCalculateTotalHours($am_in, $am_out, $pm_in, $pm_out);
            if ($empType === 'Fixed' && $total_hours == 0.0) {
                $total_hours = 10.0;
            }
        }
        $earnings = wtCalculateEarnings($user, $total_hours, $status);

        $stmt = $conn->prepare("
            INSERT INTO attendance (user_id, date, am_in, am_out, pm_in, pm_out, total_hours, earnings, status, is_manual)
            VALUES (:user_id, :date, :am_in, :am_out, :pm_in, :pm_out, :total_hours, :earnings, :status, 1)
            ON DUPLICATE KEY UPDATE
                am_in = VALUES(am_in), am_out = VALUES(am_out), pm_in = VALUES(pm_in), pm_out = VALUES(pm_out),
                total_hours = VALUES(total_hours), earnings = VALUES(earnings), status = VALUES(status), is_manual = 1
        ");
        $stmt->execute([
            ':user_id' => $user_id,
            ':date' => $date,
            ':am_in' => $am_in,
            ':am_out' => $am_out,
            ':pm_in' => $pm_in,
            ':pm_out' => $pm_out,
            ':total_hours' => $total_hours,
            ':earnings' => $earnings,
            ':status' => $status,
        ]);

        logAction($conn, $admin['id'], 'DTR_ADD_RECORD', "Admin {$admin['full_name']} added attendance record for user ID {$user_id} on {$date}.");
        wtJsonResponse(['status' => 'success', 'message' => 'Record added successfully.']);
    }

    if ($action === 'delete_record') {
        // Strictly reject GET requests (prevents CSRF via state-changing GET)
        enforceHttpMethod(['DELETE', 'POST']);
        $admin = requireAdmin($conn);

        $record_id = isset($_GET['record_id']) ? (int)$_GET['record_id'] : (int)($data->record_id ?? 0);
        if ($record_id <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Record ID required.'], 400);
        }

        $fetch_stmt = $conn->prepare("SELECT user_id, date FROM attendance WHERE id = :record_id LIMIT 1");
        $fetch_stmt->execute([':record_id' => $record_id]);
        $row = $fetch_stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            wtJsonResponse(['status' => 'error', 'message' => 'Record not found.'], 404);
        }

        $conn->prepare("DELETE FROM attendance WHERE id = :record_id")->execute([':record_id' => $record_id]);
        logAction($conn, $admin['id'], 'DTR_DELETE_RECORD', "Admin {$admin['full_name']} deleted attendance record #{$record_id} for user ID {$row['user_id']} ({$row['date']}).");

        wtJsonResponse(['status' => 'success', 'message' => 'Record deleted successfully.']);
    }

    if ($action === 'save_overtime') {
        enforceHttpMethod(['POST']);
        $admin = requireAdmin($conn);

        $user_id = (int)($data->user_id ?? ($_POST['user_id'] ?? 0));
        $period_type = trim((string)($data->period_type ?? ($_POST['period_type'] ?? '')));
        $period_value = trim((string)($data->period_value ?? ($_POST['period_value'] ?? '')));
        $ot_amount = max(0.0, (float)($data->ot_amount ?? ($_POST['ot_amount'] ?? 0)));

        if ($user_id <= 0 || !in_array($period_type, ['day', 'week', 'month'], true) || $period_value === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Invalid parameters.'], 400);
        }

        $stmt = $conn->prepare("
            INSERT INTO employee_overtime (user_id, period_type, period_value, ot_amount)
            VALUES (:user_id, :period_type, :period_value, :ot_amount)
            ON DUPLICATE KEY UPDATE ot_amount = VALUES(ot_amount)
        ");
        $stmt->execute([
            ':user_id' => $user_id,
            ':period_type' => $period_type,
            ':period_value' => $period_value,
            ':ot_amount' => $ot_amount,
        ]);

        logAction($conn, $admin['id'], 'DTR_SAVE_OVERTIME', "Admin {$admin['full_name']} set overtime for user ID {$user_id} ({$period_type}: {$period_value}) to \${$ot_amount}.");
        wtJsonResponse([
            'status' => 'success',
            'message' => 'Overtime saved successfully.',
            'data' => [
                'user_id' => $user_id,
                'period_type' => $period_type,
                'period_value' => $period_value,
                'ot_amount' => $ot_amount,
            ],
        ]);
    }

    if ($action === 'save_grand_total_override') {
        enforceHttpMethod(['POST']);
        $admin = requireAdmin($conn);

        $overrideKey = trim((string)($data->override_key ?? ''));
        $userId = isset($data->user_id) && $data->user_id !== '' ? (int)$data->user_id : null;
        $amount = isset($data->amount) && $data->amount !== '' && $data->amount !== null ? (float)$data->amount : null;

        if ($overrideKey === '' || strlen($overrideKey) > 160) {
            wtJsonResponse(['status' => 'error', 'message' => 'Valid override_key is required.'], 400);
        }

        if ($amount === null) {
            $conn->prepare("DELETE FROM dtr_grand_total_overrides WHERE override_key = :k")
                 ->execute([':k' => $overrideKey]);
            logAction($conn, $admin['id'], 'DTR_CLEAR_TOTAL_OVERRIDE', "Admin {$admin['full_name']} cleared grand total override '{$overrideKey}'.");
        } else {
            $stmt = $conn->prepare("
                INSERT INTO dtr_grand_total_overrides (override_key, user_id, amount, updated_by)
                VALUES (:k, :uid, :amount, :updated_by)
                ON DUPLICATE KEY UPDATE amount = VALUES(amount), updated_by = VALUES(updated_by)
            ");
            $stmt->execute([
                ':k' => $overrideKey,
                ':uid' => $userId,
                ':amount' => round($amount, 2),
                ':updated_by' => (int)$admin['id'],
            ]);
            logAction($conn, $admin['id'], 'DTR_SAVE_TOTAL_OVERRIDE', "Admin {$admin['full_name']} set grand total override '{$overrideKey}' to \${$amount}.");
        }

        wtJsonResponse(['status' => 'success', 'message' => 'Grand total override saved.']);
    }

    wtJsonResponse(['status' => 'error', 'message' => 'Invalid action.'], 400);
} catch (Throwable $e) {
    if (isset($conn) && $conn instanceof PDO && $conn->inTransaction()) {
        $conn->rollBack();
    }
    wtServerError($e, 'Could not process DTR request.');
}
