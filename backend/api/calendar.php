<?php
// backend/api/calendar.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/logger.php';
require_once '../config/leave_credits.php';

enforceHttpMethod(['GET', 'POST', 'PUT', 'DELETE']);
$data = json_decode((string)file_get_contents('php://input'));
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

try {
    $authUser = requireAuth($conn);
    $actorId = (int)$authUser['id'];
    $isAdmin = ($authUser['role'] === 'admin');
    $actorName = (string)($authUser['full_name'] ?: $authUser['username']);

    if ($method === 'GET') {
        $source = (string)($_GET['source'] ?? 'calendar');

        // 1. Fetch Events
        if ($source === 'recycle') {
            if ($isAdmin) {
                $stmtEvents = $conn->query("SELECT e.*, u.full_name AS user_name, u.profile_picture FROM events e JOIN users u ON e.user_id = u.id WHERE e.is_deleted = 1");
            } else {
                $stmtEvents = $conn->prepare("SELECT e.*, u.full_name AS user_name, u.profile_picture FROM events e JOIN users u ON e.user_id = u.id WHERE e.is_deleted = 1 AND e.user_id = :user_id");
                $stmtEvents->execute([':user_id' => $actorId]);
            }
        } else {
            $cancelCondition = ($source === 'tracker')
                ? "e.status = 'cancelled'"
                : "(e.status = 'cancelled' AND e.updated_at >= DATE_SUB(NOW(), INTERVAL 3 DAY))";
            if ($isAdmin) {
                $stmtEvents = $conn->query("SELECT e.*, u.full_name AS user_name, u.profile_picture FROM events e JOIN users u ON e.user_id = u.id WHERE COALESCE(e.is_deleted, 0) = 0 AND (e.status != 'cancelled' OR {$cancelCondition})");
            } else {
                $stmtEvents = $conn->prepare("SELECT e.*, u.full_name AS user_name, u.profile_picture FROM events e JOIN users u ON e.user_id = u.id WHERE COALESCE(e.is_deleted, 0) = 0 AND (e.status = 'approved' OR e.user_id = :user_id) AND (e.status != 'cancelled' OR {$cancelCondition})");
                $stmtEvents->execute([':user_id' => $actorId]);
            }
        }
        $events = $stmtEvents->fetchAll(PDO::FETCH_ASSOC);

        // 2. Fetch Leaves and map to virtual single-day events
        if ($source === 'recycle') {
            if ($isAdmin) {
                $stmtLeaves = $conn->query("SELECT lr.*, u.full_name AS user_name, u.profile_picture FROM leave_requests lr JOIN users u ON lr.user_id = u.id WHERE lr.is_deleted = 1");
            } else {
                $stmtLeaves = $conn->prepare("SELECT lr.*, u.full_name AS user_name, u.profile_picture FROM leave_requests lr JOIN users u ON lr.user_id = u.id WHERE lr.is_deleted = 1 AND lr.user_id = :user_id");
                $stmtLeaves->execute([':user_id' => $actorId]);
            }
        } else {
            $cancelConditionLr = ($source === 'tracker')
                ? "lr.status = 'cancelled'"
                : "(lr.status = 'cancelled' AND lr.updated_at >= DATE_SUB(NOW(), INTERVAL 3 DAY))";
            if ($isAdmin) {
                $stmtLeaves = $conn->query("SELECT lr.*, u.full_name AS user_name, u.profile_picture FROM leave_requests lr JOIN users u ON lr.user_id = u.id WHERE COALESCE(lr.is_deleted, 0) = 0 AND (lr.status = 'approved' OR {$cancelConditionLr})");
            } else {
                $stmtLeaves = $conn->prepare("SELECT lr.*, u.full_name AS user_name, u.profile_picture FROM leave_requests lr JOIN users u ON lr.user_id = u.id WHERE COALESCE(lr.is_deleted, 0) = 0 AND (lr.status = 'approved' OR (lr.user_id = :user_id AND (lr.status != 'cancelled' OR {$cancelConditionLr})))");
                $stmtLeaves->execute([':user_id' => $actorId]);
            }
        }
        $leaves = $stmtLeaves->fetchAll(PDO::FETCH_ASSOC);

        $virtualLeaveEvents = [];
        foreach ($leaves as $leave) {
            $start = new DateTime($leave['start_date']);
            $end = new DateTime($leave['end_date']);
            $end->modify('+1 day');
            $period = new DatePeriod($start, DateInterval::createFromDateString('1 day'), $end);

            $leaveTypeAbbr = match ($leave['leave_type']) {
                'Leave' => 'VL',
                'Sick Leave' => 'SL',
                'Paid Day Off' => 'PDO',
                default => $leave['leave_type'],
            };

            foreach ($period as $dt) {
                $virtualLeaveEvents[] = [
                    'id' => 'leave_' . $leave['id'] . '_' . $dt->format('Y-m-d'),
                    'user_id' => (int)$leave['user_id'],
                    'user_name' => $leave['user_name'],
                    'profile_picture' => $leave['profile_picture'],
                    'title' => $leave['leave_type'],
                    'description' => $leave['reason'],
                    'event_date' => $dt->format('Y-m-d'),
                    'event_type' => $leaveTypeAbbr,
                    'status' => $leave['status'],
                    'created_at' => $leave['created_at'],
                    'schedule_option' => 'none',
                    '_isVirtual' => true,
                ];
            }
        }

        // 3. Holidays
        $virtualHolidayEvents = [];
        if ($source !== 'recycle' && $source !== 'tracker') {
            $holidays = $conn->query("SELECT * FROM holidays ORDER BY holiday_date ASC")->fetchAll(PDO::FETCH_ASSOC);
            foreach ($holidays as $holiday) {
                $virtualHolidayEvents[] = [
                    'id' => 'holiday_' . $holiday['id'],
                    'user_id' => 0,
                    'user_name' => 'System',
                    'title' => $holiday['name'],
                    'description' => 'Company Holiday',
                    'event_date' => $holiday['holiday_date'],
                    'event_type' => 'Holiday',
                    'status' => 'approved',
                    'created_at' => $holiday['created_at'],
                    'schedule_option' => 'none',
                    'is_observed' => (int)($holiday['is_observed'] ?? 0),
                    '_isHoliday' => true,
                    '_isVirtual' => true,
                ];
            }
        }

        $allEvents = array_merge($events, $virtualLeaveEvents, $virtualHolidayEvents);
        usort($allEvents, static fn($a, $b) => strcmp((string)$a['event_date'], (string)$b['event_date']));
        wtJsonResponse(['status' => 'success', 'data' => $allEvents]);
    }

    if ($method === 'POST') {
        $requestedUserId = isset($data->user_id) ? (int)$data->user_id : $actorId;
        // Only real admins may create/assign schedules for other users or auto-approve
        $targetUserId = $isAdmin ? $requestedUserId : $actorId;
        $isAdminAssigning = $isAdmin && !empty($data->is_admin_assigning);

        $title = trim((string)($data->title ?? ''));
        $description = trim((string)($data->description ?? ''));
        $event_date = trim((string)($data->event_date ?? ''));
        $event_type = trim((string)($data->event_type ?? 'Other'));
        $schedule_option = $data->schedule_option ?? null;

        if ($targetUserId <= 0 || $title === '' || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $event_date)) {
            wtJsonResponse(['status' => 'error', 'message' => 'Title and valid event date (YYYY-MM-DD) are required.'], 400);
        }

        if (in_array($event_type, ['SL', 'PDO', 'Holiday'], true)) {
            wtJsonResponse(['status' => 'error', 'message' => 'Leaves and Holidays must be managed through their respective modules.'], 400);
        }

        $status = $isAdminAssigning ? 'approved' : 'pending';
        $approved_by_name = $isAdminAssigning ? $actorName : null;

        $conn->beginTransaction();

        // Lock target user row to prevent concurrent schedule / leave-credit race conditions
        $conn->prepare("SELECT id FROM users WHERE id = :uid FOR UPDATE")->execute([':uid' => $targetUserId]);

        $checkEventStmt = $conn->prepare("
            SELECT id FROM events
            WHERE user_id = :user_id AND event_date = :event_date
              AND COALESCE(is_deleted, 0) = 0
              AND status NOT IN ('rejected', 'cancelled')
            LIMIT 1
        ");
        $checkEventStmt->execute([':user_id' => $targetUserId, ':event_date' => $event_date]);

        $checkLeaveStmt = $conn->prepare("
            SELECT id FROM leave_requests
            WHERE user_id = :user_id
              AND :event_date BETWEEN start_date AND end_date
              AND COALESCE(is_deleted, 0) = 0
              AND status NOT IN ('rejected', 'cancelled')
            LIMIT 1
        ");
        $checkLeaveStmt->execute([':user_id' => $targetUserId, ':event_date' => $event_date]);

        if ($checkEventStmt->fetch() || $checkLeaveStmt->fetch()) {
            $conn->rollBack();
            wtJsonResponse(['status' => 'error', 'message' => 'A schedule already exists for this date. Please edit the existing schedule to avoid duplication.'], 409);
        }

        if ($event_type === 'VL') {
            $validation = validateLeaveCredits($conn, $targetUserId, $event_date, $event_date, 1, [
                'is_admin_assigning' => $isAdminAssigning,
                'include_pending' => !$isAdminAssigning,
            ]);
            if (!$validation['ok']) {
                $conn->rollBack();
                wtJsonResponse([
                    'status' => 'error',
                    'message' => $validation['message'],
                    'credit_summary' => $validation['summary'],
                ], 400);
            }

            $reason = $description === '' ? 'Leave via Calendar' : $description;
            $admin_remarks = $isAdminAssigning ? ('Assigned by ' . $actorName . ' via Calendar') : null;

            $conn->prepare("
                INSERT INTO leave_requests (user_id, leave_type, start_date, end_date, total_days, reason, status, admin_remarks)
                VALUES (:user_id, 'Leave', :start_date, :end_date, 1, :reason, :status, :admin_remarks)
            ")->execute([
                ':user_id' => $targetUserId,
                ':start_date' => $event_date,
                ':end_date' => $event_date,
                ':reason' => $reason,
                ':status' => $status,
                ':admin_remarks' => $admin_remarks,
            ]);

            if ($isAdminAssigning) {
                syncAttendanceForLeave($conn, $targetUserId, $event_date, $event_date, true);
                $conn->prepare("UPDATE leave_balances SET used_days = used_days + 1 WHERE user_id = :uid AND leave_type = 'Leave' AND year = :yr")
                     ->execute([':uid' => $targetUserId, ':yr' => (int)substr($event_date, 0, 4)]);
                $notifMsg = 'Admin has assigned a Leave for ' . date('M d, Y', strtotime($event_date)) . '.';
                $conn->prepare("INSERT INTO notifications (user_id, type, message) VALUES (:uid, 'info', :msg)")
                     ->execute([':uid' => $targetUserId, ':msg' => $notifMsg]);
            }

            $conn->commit();
            logAction($conn, $actorId, $isAdminAssigning ? 'ASSIGN_LEAVE' : 'SUBMIT_LEAVE', "{$actorName} " . ($isAdminAssigning ? 'assigned' : 'submitted') . " a Leave for user ID {$targetUserId} on {$event_date}.");
            wtJsonResponse([
                'status' => 'success',
                'message' => $isAdminAssigning ? 'Leave assigned successfully.' : 'Leave request submitted for approval.',
            ], 201);
        }

        $conn->prepare("
            INSERT INTO events (user_id, title, description, event_date, event_type, status, approved_by_name, schedule_option)
            VALUES (:user_id, :title, :description, :event_date, :event_type, :status, :approved_by_name, :schedule_option)
        ")->execute([
            ':user_id' => $targetUserId,
            ':title' => $title,
            ':description' => $description,
            ':event_date' => $event_date,
            ':event_type' => $event_type,
            ':status' => $status,
            ':approved_by_name' => $approved_by_name,
            ':schedule_option' => $schedule_option,
        ]);

        if ($isAdminAssigning) {
            $notifMsg = "Admin has assigned a new {$event_type} for " . date('M d, Y', strtotime($event_date)) . '.';
            $conn->prepare("INSERT INTO notifications (user_id, type, message) VALUES (:uid, 'info', :msg)")
                 ->execute([':uid' => $targetUserId, ':msg' => $notifMsg]);
        }

        $conn->commit();
        logAction($conn, $actorId, $isAdminAssigning ? 'ASSIGN_SCHEDULE' : 'SUBMIT_REQUEST', "{$actorName} " . ($isAdminAssigning ? 'assigned' : 'submitted') . " {$event_type} for user ID {$targetUserId} on {$event_date}.");
        wtJsonResponse(['status' => 'success', 'message' => 'Event created successfully.'], 201);
    }

    if ($method === 'PUT') {
        $event_id = (string)($data->id ?? '');
        if ($event_id === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Event ID is required.'], 400);
        }

        // Virtual leave event handling
        if (str_starts_with($event_id, 'leave_')) {
            $parts = explode('_', $event_id);
            $leave_id = (int)($parts[1] ?? 0);
            if ($leave_id <= 0) {
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid leave ID.'], 400);
            }

            $conn->beginTransaction();
            $oldLeaveStmt = $conn->prepare("SELECT * FROM leave_requests WHERE id = :id FOR UPDATE");
            $oldLeaveStmt->execute([':id' => $leave_id]);
            $oldLeave = $oldLeaveStmt->fetch(PDO::FETCH_ASSOC);
            if (!$oldLeave) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'Leave request not found.'], 404);
            }

            $ownerId = (int)$oldLeave['user_id'];
            if (!$isAdmin) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'Only administrators can edit or approve leave requests here.'], 403);
            }

            if (isset($data->action) && $data->action === 'edit') {
                // Prevent silently truncating multi-day leaves to 1 day
                if ($oldLeave['start_date'] !== $oldLeave['end_date']) {
                    $conn->rollBack();
                    wtJsonResponse([
                        'status' => 'error',
                        'message' => 'Multi-day leave requests must be edited from the Leave Management page to avoid truncating dates.',
                    ], 400);
                }

                $event_date = trim((string)($data->event_date ?? $oldLeave['start_date']));
                $status = isset($data->status) ? (string)$data->status : $oldLeave['status'];
                $new_event_type = (string)($data->event_type ?? 'VL');
                $targetUserId = isset($data->user_id) ? (int)$data->user_id : $ownerId;
                $title = trim((string)($data->title ?? ''));
                $description = trim((string)($data->description ?? ''));
                $schedule_option = $data->schedule_option ?? null;

                if (!in_array($new_event_type, ['VL', 'SL', 'PDO', 'Holiday'], true)) {
                    if ($oldLeave['status'] === 'approved') {
                        syncAttendanceForLeave($conn, $ownerId, $oldLeave['start_date'], $oldLeave['end_date'], false);
                        $yr = (int)date('Y', strtotime($oldLeave['start_date']));
                        $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                             ->execute([':days' => $oldLeave['total_days'], ':uid' => $ownerId, ':lt' => $oldLeave['leave_type'], ':yr' => $yr]);
                    }
                    $conn->prepare("DELETE FROM leave_requests WHERE id = :id")->execute([':id' => $leave_id]);
                    $conn->prepare("
                        INSERT INTO events (user_id, title, description, event_date, event_type, status, schedule_option, approved_by_name)
                        VALUES (:user_id, :title, :description, :event_date, :event_type, :status, :schedule_option, :approved_by)
                    ")->execute([
                        ':user_id' => $targetUserId,
                        ':title' => $title,
                        ':description' => $description,
                        ':event_date' => $event_date,
                        ':event_type' => $new_event_type,
                        ':status' => $status,
                        ':schedule_option' => $schedule_option,
                        ':approved_by' => $status === 'approved' ? $actorName : null,
                    ]);
                    $conn->commit();
                    logAction($conn, $actorId, 'CONVERT_LEAVE_TO_EVENT', "Admin {$actorName} converted leave ID {$leave_id} to {$new_event_type} for user ID {$targetUserId}.");
                    wtJsonResponse(['status' => 'success', 'message' => "Converted to {$new_event_type} successfully."]);
                }

                $conn->prepare("SELECT id FROM users WHERE id = :uid FOR UPDATE")->execute([':uid' => $targetUserId]);
                if ($status === 'approved') {
                    $validation = validateLeaveCredits($conn, $targetUserId, $event_date, $event_date, 1, [
                        'is_admin_assigning' => true,
                        'include_pending' => false,
                        'exclude_request_id' => $leave_id,
                    ]);
                    if (!$validation['ok']) {
                        $conn->rollBack();
                        wtJsonResponse(['status' => 'error', 'message' => $validation['message'], 'credit_summary' => $validation['summary']], 400);
                    }
                }

                $conn->prepare("UPDATE leave_requests SET user_id = :uid, start_date = :dt, end_date = :dt2, total_days = 1, status = :status WHERE id = :id")
                     ->execute([':uid' => $targetUserId, ':dt' => $event_date, ':dt2' => $event_date, ':status' => $status, ':id' => $leave_id]);

                if ($oldLeave['status'] === 'approved') {
                    syncAttendanceForLeave($conn, $ownerId, $oldLeave['start_date'], $oldLeave['end_date'], false);
                }
                if ($status === 'approved') {
                    syncAttendanceForLeave($conn, $targetUserId, $event_date, $event_date, true);
                }

                $conn->commit();
                logAction($conn, $actorId, 'EDIT_LEAVE', "Admin {$actorName} edited leave ID {$leave_id} via calendar.");
                wtJsonResponse(['status' => 'success', 'message' => 'Leave request updated successfully via calendar.']);
            }

            // Approve / reject leave status
            $status = (string)($data->status ?? '');
            if (!in_array($status, ['pending', 'approved', 'rejected', 'cancelled'], true)) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid status.'], 400);
            }

            $conn->prepare("SELECT id FROM users WHERE id = :uid FOR UPDATE")->execute([':uid' => $ownerId]);
            if ($status === 'approved' && $oldLeave['status'] !== 'approved') {
                $validation = validateLeaveCredits($conn, $ownerId, $oldLeave['start_date'], $oldLeave['end_date'], $oldLeave['total_days'], [
                    'is_admin_assigning' => true,
                    'include_pending' => false,
                    'exclude_request_id' => $leave_id,
                ]);
                if (!$validation['ok']) {
                    $conn->rollBack();
                    wtJsonResponse(['status' => 'error', 'message' => $validation['message'], 'credit_summary' => $validation['summary']], 400);
                }
            }

            $adminRemarks = ($status === 'approved') ? ("Approved by {$actorName} via Calendar") : ($oldLeave['admin_remarks'] ?? '');
            $conn->prepare("UPDATE leave_requests SET status = :status, admin_remarks = :remarks WHERE id = :id")
                 ->execute([':status' => $status, ':remarks' => $adminRemarks, ':id' => $leave_id]);

            $yr = (int)date('Y', strtotime($oldLeave['start_date']));
            if ($oldLeave['status'] !== 'approved' && $status === 'approved') {
                $conn->prepare("UPDATE leave_balances SET used_days = used_days + :days WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $oldLeave['total_days'], ':uid' => $ownerId, ':lt' => $oldLeave['leave_type'], ':yr' => $yr]);
                syncAttendanceForLeave($conn, $ownerId, $oldLeave['start_date'], $oldLeave['end_date'], true);
            } elseif ($oldLeave['status'] === 'approved' && $status !== 'approved') {
                $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $oldLeave['total_days'], ':uid' => $ownerId, ':lt' => $oldLeave['leave_type'], ':yr' => $yr]);
                syncAttendanceForLeave($conn, $ownerId, $oldLeave['start_date'], $oldLeave['end_date'], false);
            }

            $conn->commit();
            logAction($conn, $actorId, 'UPDATE_LEAVE', "Admin {$actorName} updated leave ID {$leave_id} to '{$status}' via calendar.");
            wtJsonResponse(['status' => 'success', 'message' => 'Leave status updated via calendar.']);
        }

        // Standard events table handling
        $numericEventId = (int)$event_id;
        if ($numericEventId <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Invalid event ID.'], 400);
        }

        if (isset($data->action) && $data->action === 'edit') {
            $title = trim((string)($data->title ?? ''));
            $description = trim((string)($data->description ?? ''));
            $event_date = trim((string)($data->event_date ?? ''));
            $event_type = trim((string)($data->event_type ?? 'Other'));
            $schedule_option = $data->schedule_option ?? null;

            if (in_array($event_type, ['SL', 'PDO', 'Holiday'], true)) {
                wtJsonResponse(['status' => 'error', 'message' => 'Leaves and Holidays must be managed through their respective modules.'], 400);
            }

            $conn->beginTransaction();
            $checkStmt = $conn->prepare("SELECT * FROM events WHERE id = :id FOR UPDATE");
            $checkStmt->execute([':id' => $numericEventId]);
            $currentEvent = $checkStmt->fetch(PDO::FETCH_ASSOC);
            if (!$currentEvent) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'Event not found.'], 404);
            }

            if (!$isAdmin && (int)$currentEvent['user_id'] !== $actorId) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'You are not authorized to edit this schedule.'], 403);
            }

            $targetUserId = $isAdmin ? (int)($data->user_id ?? $currentEvent['user_id']) : $actorId;

            if ($event_type === 'VL') {
                $targetStatus = $isAdmin ? ((string)($data->status ?? 'approved')) : 'pending';
                $conn->prepare("SELECT id FROM users WHERE id = :uid FOR UPDATE")->execute([':uid' => $targetUserId]);
                $validation = validateLeaveCredits($conn, $targetUserId, $event_date, $event_date, 1, [
                    'is_admin_assigning' => $isAdmin,
                    'include_pending' => !$isAdmin,
                ]);
                if (!$validation['ok']) {
                    $conn->rollBack();
                    wtJsonResponse(['status' => 'error', 'message' => $validation['message'], 'credit_summary' => $validation['summary']], 400);
                }

                $conn->prepare("DELETE FROM events WHERE id = :id")->execute([':id' => $numericEventId]);
                $reason = $description === '' ? 'Leave via Calendar' : $description;
                $conn->prepare("
                    INSERT INTO leave_requests (user_id, leave_type, start_date, end_date, total_days, reason, status)
                    VALUES (:uid, 'Leave', :dt, :dt2, 1, :reason, :status)
                ")->execute([
                    ':uid' => $targetUserId,
                    ':dt' => $event_date,
                    ':dt2' => $event_date,
                    ':reason' => $reason,
                    ':status' => $targetStatus,
                ]);
                if ($targetStatus === 'approved') {
                    syncAttendanceForLeave($conn, $targetUserId, $event_date, $event_date, true);
                    $conn->prepare("UPDATE leave_balances SET used_days = used_days + 1 WHERE user_id = :uid AND leave_type = 'Leave' AND year = :yr")
                         ->execute([':uid' => $targetUserId, ':yr' => (int)substr($event_date, 0, 4)]);
                }
                $conn->commit();
                logAction($conn, $actorId, 'CONVERT_EVENT_TO_LEAVE', "{$actorName} converted event ID {$numericEventId} to Leave for user ID {$targetUserId}.");
                wtJsonResponse(['status' => 'success', 'message' => 'Converted to Leave successfully.']);
            }

            if (!$isAdmin && $currentEvent['status'] === 'approved') {
                $conn->prepare("
                    INSERT INTO events (user_id, title, description, event_date, event_type, status, reschedule_for_event_id, schedule_option)
                    VALUES (:user_id, :title, :description, :event_date, :event_type, 'pending', :original_id, :schedule_option)
                ")->execute([
                    ':user_id' => $actorId,
                    ':title' => $title,
                    ':description' => $description,
                    ':event_date' => $event_date,
                    ':event_type' => $event_type,
                    ':original_id' => $numericEventId,
                    ':schedule_option' => $schedule_option,
                ]);
                $conn->prepare("
                    INSERT INTO attendance (user_id, date, status, total_hours, earnings)
                    VALUES (:user_id, :old_date, 'Rescheduled', 0, 0)
                    ON DUPLICATE KEY UPDATE status = 'Rescheduled'
                ")->execute([':user_id' => $actorId, ':old_date' => $currentEvent['event_date']]);

                $conn->commit();
                logAction($conn, $actorId, 'REQUEST_RESCHEDULE', "{$actorName} submitted a reschedule request for event ID {$numericEventId}.");
                wtJsonResponse(['status' => 'success', 'message' => 'Reschedule request created successfully.']);
            }

            $newStatus = $isAdmin && isset($data->status) ? (string)$data->status : $currentEvent['status'];
            $conn->prepare("
                UPDATE events
                SET title = :title, description = :description, event_date = :event_date,
                    event_type = :event_type, user_id = :user_id, status = :status, schedule_option = :schedule_option
                WHERE id = :id
            ")->execute([
                ':title' => $title,
                ':description' => $description,
                ':event_date' => $event_date,
                ':event_type' => $event_type,
                ':user_id' => $targetUserId,
                ':status' => $newStatus,
                ':schedule_option' => $schedule_option,
                ':id' => $numericEventId,
            ]);
            $conn->commit();

            logAction($conn, $actorId, $isAdmin ? 'EDIT_SCHEDULE' : 'EDIT_REQUEST', "{$actorName} edited event ID {$numericEventId} for user ID {$targetUserId}.");
            wtJsonResponse(['status' => 'success', 'message' => 'Event updated successfully.']);
        }

        // Status change (approve/reject) is admin-only
        if (!$isAdmin) {
            wtJsonResponse(['status' => 'error', 'message' => 'Only administrators can approve or reject requests.'], 403);
        }

        $status = (string)($data->status ?? '');
        if (!in_array($status, ['pending', 'approved', 'rejected', 'cancelled'], true)) {
            wtJsonResponse(['status' => 'error', 'message' => 'Invalid status.'], 400);
        }

        $conn->beginTransaction();
        $stmt = $conn->prepare("SELECT * FROM events WHERE id = :id FOR UPDATE");
        $stmt->execute([':id' => $numericEventId]);
        $event = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$event) {
            $conn->rollBack();
            wtJsonResponse(['status' => 'error', 'message' => 'Event not found.'], 404);
        }

        if ($status === 'approved' && !empty($event['reschedule_for_event_id'])) {
            $origId = (int)$event['reschedule_for_event_id'];
            $getOrig = $conn->prepare("SELECT id, event_date FROM events WHERE id = :orig_id FOR UPDATE");
            $getOrig->execute([':orig_id' => $origId]);
            $origEvent = $getOrig->fetch(PDO::FETCH_ASSOC);
            if (!$origEvent) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'Original schedule event no longer exists.'], 404);
            }

            $isCancel = ($event['event_type'] === 'Cancel' || str_contains((string)$event['title'], '[Cancel Request]'));
            if ($isCancel) {
                $conn->prepare("UPDATE events SET status = 'cancelled' WHERE id = :orig_id")->execute([':orig_id' => $origId]);
                $conn->prepare("DELETE FROM events WHERE id = :id")->execute([':id' => $numericEventId]);
                $notifMsg = "Your schedule cancellation request \"{$event['title']}\" was approved and removed.";
                $conn->prepare("INSERT INTO notifications (user_id, type, message) VALUES (:uid, 'success', :msg)")
                     ->execute([':uid' => (int)$event['user_id'], ':msg' => $notifMsg]);
                $conn->commit();
                logAction($conn, $actorId, 'APPROVE_CANCEL', "Admin {$actorName} approved cancellation for event ID {$origId}.");
                wtJsonResponse(['status' => 'success', 'message' => 'Schedule cancelled and removed successfully.']);
            }

            $conn->prepare("
                UPDATE events
                SET title = :title, description = :description, event_date = :event_date,
                    event_type = :event_type, approved_by_name = :approved_by_name
                WHERE id = :orig_id
            ")->execute([
                ':title' => $event['title'],
                ':description' => $event['description'],
                ':event_date' => $event['event_date'],
                ':event_type' => $event['event_type'],
                ':approved_by_name' => $actorName,
                ':orig_id' => $origId,
            ]);
            $conn->prepare("
                INSERT INTO attendance (user_id, date, status, total_hours, earnings)
                VALUES (:uid, :old_date, 'Rescheduled', 0, 0)
                ON DUPLICATE KEY UPDATE status = 'Rescheduled'
            ")->execute([':uid' => (int)$event['user_id'], ':old_date' => $origEvent['event_date']]);
            $conn->prepare("DELETE FROM events WHERE id = :id")->execute([':id' => $numericEventId]);
            $notifMsg = "Your reschedule request \"{$event['title']}\" was approved and applied.";
            $conn->prepare("INSERT INTO notifications (user_id, type, message) VALUES (:uid, 'success', :msg)")
                 ->execute([':uid' => (int)$event['user_id'], ':msg' => $notifMsg]);
            $conn->commit();

            logAction($conn, $actorId, 'APPROVE_RESCHEDULE', "Admin {$actorName} approved reschedule for event ID {$origId}.");
            wtJsonResponse(['status' => 'success', 'message' => 'Reschedule applied to original event.']);
        }

        if ($status === 'approved') {
            $conn->prepare("UPDATE events SET status = :status, approved_by_name = :approver WHERE id = :id")
                 ->execute([':status' => $status, ':approver' => $actorName, ':id' => $numericEventId]);
        } else {
            $conn->prepare("UPDATE events SET status = :status WHERE id = :id")
                 ->execute([':status' => $status, ':id' => $numericEventId]);
        }

        if ($status === 'rejected' && !empty($event['reschedule_for_event_id'])) {
            $getOrig = $conn->prepare("SELECT event_date FROM events WHERE id = :orig_id LIMIT 1");
            $getOrig->execute([':orig_id' => (int)$event['reschedule_for_event_id']]);
            $origEvent = $getOrig->fetch(PDO::FETCH_ASSOC);
            if ($origEvent) {
                $conn->prepare("DELETE FROM attendance WHERE user_id = :uid AND date = :old_date AND status = 'Rescheduled'")
                     ->execute([':uid' => (int)$event['user_id'], ':old_date' => $origEvent['event_date']]);
            }
        }

        $notifType = $status === 'approved' ? 'success' : 'error';
        $notifMsg = "Your request \"{$event['title']}\" was {$status}.";
        $conn->prepare("INSERT INTO notifications (user_id, type, message) VALUES (:uid, :type, :msg)")
             ->execute([':uid' => (int)$event['user_id'], ':type' => $notifType, ':msg' => $notifMsg]);
        $conn->commit();

        logAction($conn, $actorId, 'UPDATE_REQUEST', "Admin {$actorName} updated calendar request ID {$numericEventId} to '{$status}'.");
        wtJsonResponse(['status' => 'success', 'message' => 'Event status updated.']);
    }

    if ($method === 'DELETE') {
        $event_id = (string)($_GET['id'] ?? ($data->id ?? ''));
        $action = (string)($_GET['action'] ?? 'cancel');
        if ($event_id === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Missing event ID.'], 400);
        }

        // Only admins can perform soft_delete, restore, or permanent_delete
        if (!$isAdmin && $action !== 'cancel') {
            wtJsonResponse(['status' => 'error', 'message' => 'Administrator privileges are required for this action.'], 403);
        }

        if (str_starts_with($event_id, 'leave_')) {
            $parts = explode('_', $event_id);
            $leave_id = (int)($parts[1] ?? 0);
            if ($leave_id <= 0) {
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid leave ID.'], 400);
            }

            $conn->beginTransaction();
            $selStmt = $conn->prepare("SELECT * FROM leave_requests WHERE id = :id FOR UPDATE");
            $selStmt->execute([':id' => $leave_id]);
            $req = $selStmt->fetch(PDO::FETCH_ASSOC);
            if (!$req) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'Leave request not found.'], 404);
            }

            $ownerId = (int)$req['user_id'];
            if (!$isAdmin && $ownerId !== $actorId) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'You are not authorized to cancel this leave request.'], 403);
            }

            $yr = (int)date('Y', strtotime($req['start_date']));
            if ($action === 'permanent_delete') {
                if ($req['status'] === 'approved') {
                    $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                         ->execute([':days' => $req['total_days'], ':uid' => $ownerId, ':lt' => $req['leave_type'], ':yr' => $yr]);
                    syncAttendanceForLeave($conn, $ownerId, $req['start_date'], $req['end_date'], false);
                }
                $conn->prepare("DELETE FROM leave_requests WHERE id = :id")->execute([':id' => $leave_id]);
                $message = 'Leave permanently deleted.';
            } elseif ($action === 'soft_delete') {
                if ($req['status'] === 'approved') {
                    $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                         ->execute([':days' => $req['total_days'], ':uid' => $ownerId, ':lt' => $req['leave_type'], ':yr' => $yr]);
                    syncAttendanceForLeave($conn, $ownerId, $req['start_date'], $req['end_date'], false);
                }
                $conn->prepare("UPDATE leave_requests SET previous_status = status, is_deleted = 1 WHERE id = :id")->execute([':id' => $leave_id]);
                $message = 'Leave moved to recycle bin.';
            } elseif ($action === 'restore') {
                $restoredStatus = $req['previous_status'] ?: 'pending';
                $conn->prepare("SELECT id FROM users WHERE id = :uid FOR UPDATE")->execute([':uid' => $ownerId]);
                if ($restoredStatus === 'approved') {
                    $validation = validateLeaveCredits($conn, $ownerId, $req['start_date'], $req['end_date'], $req['total_days'], [
                        'is_admin_assigning' => true,
                        'include_pending' => false,
                        'exclude_request_id' => $leave_id,
                    ]);
                    if (!$validation['ok']) {
                        $conn->rollBack();
                        wtJsonResponse(['status' => 'error', 'message' => 'Cannot restore approved leave: ' . $validation['message']], 400);
                    }
                }
                $conn->prepare("UPDATE leave_requests SET status = IFNULL(previous_status, 'pending'), is_deleted = 0 WHERE id = :id")->execute([':id' => $leave_id]);
                if ($restoredStatus === 'approved') {
                    $conn->prepare("UPDATE leave_balances SET used_days = used_days + :days WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                         ->execute([':days' => $req['total_days'], ':uid' => $ownerId, ':lt' => $req['leave_type'], ':yr' => $yr]);
                    syncAttendanceForLeave($conn, $ownerId, $req['start_date'], $req['end_date'], true);
                }
                $message = 'Leave restored.';
            } else {
                if ($req['status'] === 'approved') {
                    $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                         ->execute([':days' => $req['total_days'], ':uid' => $ownerId, ':lt' => $req['leave_type'], ':yr' => $yr]);
                    syncAttendanceForLeave($conn, $ownerId, $req['start_date'], $req['end_date'], false);
                }
                $conn->prepare("UPDATE leave_requests SET status = 'cancelled' WHERE id = :id")->execute([':id' => $leave_id]);
                $message = 'Leave request cancelled successfully via calendar.';
            }

            $conn->commit();
            logAction($conn, $actorId, 'DELETE_LEAVE', "{$actorName} performed {$action} on leave ID {$leave_id} via calendar.");
            wtJsonResponse(['status' => 'success', 'message' => $message]);
        }

        $numericEventId = (int)$event_id;
        if ($numericEventId <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Invalid event ID.'], 400);
        }

        $conn->beginTransaction();
        $fetchStmt = $conn->prepare("SELECT * FROM events WHERE id = :id FOR UPDATE");
        $fetchStmt->execute([':id' => $numericEventId]);
        $delEvent = $fetchStmt->fetch(PDO::FETCH_ASSOC);
        if (!$delEvent) {
            $conn->rollBack();
            wtJsonResponse(['status' => 'error', 'message' => 'Event not found.'], 404);
        }

        if (!$isAdmin && (int)$delEvent['user_id'] !== $actorId) {
            $conn->rollBack();
            wtJsonResponse(['status' => 'error', 'message' => 'You are not authorized to delete this event.'], 403);
        }

        if ($action === 'permanent_delete') {
            $conn->prepare("DELETE FROM events WHERE id = :id")->execute([':id' => $numericEventId]);
            $msg = 'Schedule permanently deleted.';
        } elseif ($action === 'soft_delete') {
            $conn->prepare("UPDATE events SET previous_status = status, is_deleted = 1 WHERE id = :id")->execute([':id' => $numericEventId]);
            $msg = 'Schedule moved to recycle bin.';
        } elseif ($action === 'restore') {
            $conn->prepare("UPDATE events SET status = IFNULL(previous_status, 'approved'), is_deleted = 0 WHERE id = :id")->execute([':id' => $numericEventId]);
            $msg = 'Schedule restored.';
        } else {
            $conn->prepare("UPDATE events SET status = 'cancelled' WHERE id = :id")->execute([':id' => $numericEventId]);
            $msg = 'Request cancelled successfully.';

            if (!empty($delEvent['reschedule_for_event_id'])) {
                $getOrig = $conn->prepare("SELECT event_date FROM events WHERE id = :orig_id LIMIT 1");
                $getOrig->execute([':orig_id' => (int)$delEvent['reschedule_for_event_id']]);
                $origEvent = $getOrig->fetch(PDO::FETCH_ASSOC);
                if ($origEvent) {
                    $conn->prepare("DELETE FROM attendance WHERE user_id = :uid AND date = :old_date AND status = 'Rescheduled'")
                         ->execute([':uid' => (int)$delEvent['user_id'], ':old_date' => $origEvent['event_date']]);
                }
            }
        }

        $conn->commit();
        logAction($conn, $actorId, 'CANCEL_REQUEST', "{$actorName} performed {$action} on calendar event ID {$numericEventId}.");
        wtJsonResponse(['status' => 'success', 'message' => $msg]);
    }
} catch (Throwable $e) {
    if (isset($conn) && $conn instanceof PDO && $conn->inTransaction()) {
        $conn->rollBack();
    }
    wtServerError($e, 'Could not process calendar request.');
}
