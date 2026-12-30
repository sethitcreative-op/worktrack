<?php
// backend/config/leave_credits.php
// Single source of truth for leave credit calculation, validation, and attendance sync.

if (!function_exists('formatLeaveCreditDays')) {
    function formatLeaveCreditDays($days) {
        $rounded = round((float)$days, 2);
        if (abs($rounded - round($rounded)) < 0.0001) {
            return (string)(int)round($rounded);
        }
        return rtrim(rtrim(number_format($rounded, 2, '.', ''), '0'), '.');
    }
}

if (!function_exists('getYearOverlapDays')) {
    function getYearOverlapDays($start_date, $end_date, $total_days, $year) {
        $startStr = substr(trim((string)$start_date), 0, 10);
        $endStr = substr(trim((string)$end_date), 0, 10);
        if ($startStr === '' || $endStr === '') {
            return 0.0;
        }

        try {
            $start = new DateTime($startStr);
            $end = new DateTime($endStr);
        } catch (Throwable $e) {
            return 0.0;
        }

        if ($end < $start) {
            $tmp = $start;
            $start = $end;
            $end = $tmp;
        }

        $yearStart = new DateTime("{$year}-01-01");
        $yearEnd = new DateTime("{$year}-12-31");

        if ($end < $yearStart || $start > $yearEnd) {
            return 0.0;
        }

        $total = (float)$total_days;
        if ($start >= $yearStart && $end <= $yearEnd) {
            return max(0.0, $total);
        }

        $overlapStart = ($start > $yearStart) ? $start : $yearStart;
        $overlapEnd = ($end < $yearEnd) ? $end : $yearEnd;

        $fullSpan = (int)$start->diff($end)->days + 1;
        $overlapSpan = (int)$overlapStart->diff($overlapEnd)->days + 1;

        if ($fullSpan <= 0 || $overlapSpan <= 0) {
            return 0.0;
        }

        if (abs($total - $fullSpan) < 0.0001 || $total <= 0) {
            return (float)$overlapSpan;
        }

        return round($total * ($overlapSpan / $fullSpan), 2);
    }
}

if (!function_exists('getLeaveRequestYearBreakdown')) {
    function getLeaveRequestYearBreakdown($start_date, $end_date, $total_days) {
        $startStr = substr(trim((string)$start_date), 0, 10);
        $endStr = substr(trim((string)$end_date), 0, 10);
        $startYear = (int)date('Y', strtotime($startStr));
        $endYear = (int)date('Y', strtotime($endStr));
        if ($endYear < $startYear) {
            $tmp = $startYear;
            $startYear = $endYear;
            $endYear = $tmp;
        }

        $breakdown = [];
        for ($yr = $startYear; $yr <= $endYear; $yr++) {
            $days = getYearOverlapDays($startStr, $endStr, $total_days, $yr);
            if ($days > 0) {
                $breakdown[$yr] = $days;
            }
        }
        return $breakdown;
    }
}

if (!function_exists('getLeaveCreditSummary')) {
    function getLeaveCreditSummary($conn, $user_id, $year, $exclude_request_id = null) {
        $year = (int)$year;
        $userStmt = $conn->prepare("SELECT id, full_name, username, role, leave_credits FROM users WHERE id = :user_id LIMIT 1");
        $userStmt->execute([':user_id' => $user_id]);
        $user = $userStmt->fetch(PDO::FETCH_ASSOC);

        if (!$user) {
            return null;
        }

        $yearStart = "{$year}-01-01";
        $yearEnd = "{$year}-12-31";

        $sql = "
            SELECT id, start_date, end_date, total_days, status
            FROM leave_requests
            WHERE user_id = :user_id
              AND COALESCE(is_deleted, 0) = 0
              AND status IN ('approved', 'pending')
              AND start_date <= :year_end
              AND end_date >= :year_start
        ";
        $params = [
            ':user_id' => $user_id,
            ':year_start' => $yearStart,
            ':year_end' => $yearEnd,
        ];

        if ($exclude_request_id !== null && $exclude_request_id !== '') {
            $sql .= " AND id != :exclude_id";
            $params[':exclude_id'] = (int)$exclude_request_id;
        }

        $reqStmt = $conn->prepare($sql);
        $reqStmt->execute($params);
        $rows = $reqStmt->fetchAll(PDO::FETCH_ASSOC);

        $usedDays = 0.0;
        $pendingDays = 0.0;
        foreach ($rows as $row) {
            $overlap = getYearOverlapDays($row['start_date'], $row['end_date'], $row['total_days'], $year);
            if ($row['status'] === 'approved') {
                $usedDays += $overlap;
            } elseif ($row['status'] === 'pending') {
                $pendingDays += $overlap;
            }
        }

        $allocated = max(0.0, (float)($user['leave_credits'] ?? 0));
        $used = round($usedDays, 2);
        $pending = round($pendingDays, 2);
        $remaining = round(max(0.0, $allocated - $used), 2);
        $available = round(max(0.0, $allocated - $used - $pending), 2);

        return [
            'user_id' => (int)$user['id'],
            'full_name' => $user['full_name'] ?: ($user['username'] ?: 'Employee'),
            'role' => $user['role'] ?? 'user',
            'year' => $year,
            'allocated' => $allocated,
            'used' => $used,
            'pending' => $pending,
            'remaining' => $remaining,
            'available' => $available,
        ];
    }
}

if (!function_exists('validateLeaveCredits')) {
    /**
     * Validate whether a user has sufficient leave credits for a requested date range.
     *
     * Options:
     * - is_admin_assigning (bool): adjust error message wording to name the employee.
     * - include_pending (bool): reserve pending requests when checking availability.
     * - exclude_request_id (int|null): exclude an existing leave_requests row (edit/approve/restore).
     */
    function validateLeaveCredits($conn, $user_id, $start_date, $end_date, $requested_days, $options = []) {
        $is_admin_assigning = !empty($options['is_admin_assigning']);
        $include_pending = array_key_exists('include_pending', $options) ? (bool)$options['include_pending'] : true;
        $exclude_request_id = $options['exclude_request_id'] ?? null;

        $breakdown = getLeaveRequestYearBreakdown($start_date, $end_date, $requested_days);
        if (empty($breakdown)) {
            $fallbackYear = (int)date('Y', strtotime($start_date ?: 'now'));
            $breakdown = [$fallbackYear => max(0.0, (float)$requested_days)];
        }

        $firstSummary = null;
        foreach ($breakdown as $yr => $needed) {
            $summary = getLeaveCreditSummary($conn, $user_id, $yr, $exclude_request_id);
            if ($firstSummary === null) {
                $firstSummary = $summary;
            }

            if (!$summary) {
                return [
                    'ok' => false,
                    'message' => 'Employee record not found.',
                    'summary' => null,
                ];
            }

            $name = $summary['full_name'];
            if ($summary['allocated'] <= 0) {
                $msg = $is_admin_assigning
                    ? "{$name} has no assigned leave credits (0 credits). Cannot assign a leave."
                    : "You have no assigned leave credits. You cannot submit a leave request.";
                return [
                    'ok' => false,
                    'message' => $msg,
                    'summary' => $summary,
                ];
            }

            $available = $include_pending ? $summary['available'] : $summary['remaining'];
            if ((float)$needed > $available + 0.0001) {
                $availStr = formatLeaveCreditDays($available);
                $needStr = formatLeaveCreditDays($needed);
                $unit = (abs($available - 1.0) < 0.0001) ? 'credit' : 'credits';
                $pendingNote = '';
                if ($include_pending && $summary['pending'] > 0) {
                    $pendStr = formatLeaveCreditDays($summary['pending']);
                    $pendingNote = " ({$pendStr} pending approval)";
                }

                $msg = $is_admin_assigning
                    ? "Insufficient leave credits for {$name}. Only {$availStr} {$unit} remaining for {$yr}{$pendingNote} (requested {$needStr})."
                    : "Insufficient leave credits. You only have {$availStr} {$unit} remaining for {$yr}{$pendingNote} (requested {$needStr}).";

                return [
                    'ok' => false,
                    'message' => $msg,
                    'summary' => $summary,
                ];
            }
        }

        return [
            'ok' => true,
            'message' => '',
            'summary' => $firstSummary,
        ];
    }
}

if (!function_exists('syncAttendanceForLeave')) {
    /**
     * Sync the attendance table with an approved leave.
     */
    function syncAttendanceForLeave($conn, $user_id, $start_date, $end_date, $approve) {
        $startStr = substr(trim((string)$start_date), 0, 10);
        $endStr = substr(trim((string)$end_date), 0, 10);
        if ($startStr === '' || $endStr === '') return;

        $current = new DateTime($startStr);
        $last = new DateTime($endStr);

        $user = null;
        try {
            $stmt = $conn->prepare("SELECT hourly_rate, weekly_rate, employee_type FROM users WHERE id = :uid");
            $stmt->execute([':uid' => $user_id]);
            $user = $stmt->fetch(PDO::FETCH_ASSOC);
        } catch (Throwable $e) {
            try {
                $stmt = $conn->prepare("SELECT hourly_rate FROM users WHERE id = :uid");
                $stmt->execute([':uid' => $user_id]);
                $user = $stmt->fetch(PDO::FETCH_ASSOC);
            } catch (Throwable $e2) {
                $user = null;
            }
        }

        $isFixed = ($user['employee_type'] ?? 'Timed') === 'Fixed';
        // Standardize Fixed daily earnings to weekly_rate / 5 so 5 working days equal 1x weekly_rate
        $earnings = $isFixed
            ? round(((float)($user['weekly_rate'] ?? 0)) / 5, 2)
            : round(10 * (float)($user['hourly_rate'] ?? 0), 2);

        while ($current <= $last) {
            $dateStr = $current->format('Y-m-d');

            if ($approve) {
                $conn->prepare("
                    INSERT INTO attendance (user_id, date, status, total_hours, earnings)
                    VALUES (:uid, :dt, 'Leave', 10, :earnings)
                    ON DUPLICATE KEY UPDATE
                        status = IF(am_in IS NULL, 'Leave', status),
                        total_hours = IF(am_in IS NULL, 10, total_hours),
                        earnings = IF(am_in IS NULL, VALUES(earnings), earnings)
                ")->execute([
                    ':uid' => $user_id,
                    ':dt' => $dateStr,
                    ':earnings' => $earnings,
                ]);
            } else {
                $conn->prepare("
                    UPDATE attendance
                    SET status = 'Absent', total_hours = 0, earnings = 0
                    WHERE user_id = :uid
                      AND date = :dt
                      AND status = 'Leave'
                      AND am_in IS NULL
                ")->execute([':uid' => $user_id, ':dt' => $dateStr]);
            }

            $current->modify('+1 day');
        }
    }
}
?>
