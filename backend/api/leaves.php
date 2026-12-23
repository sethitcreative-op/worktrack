<?php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/logger.php';
require_once '../config/leave_credits.php';

$data = json_decode(file_get_contents("php://input"));
$method = $_SERVER['REQUEST_METHOD'];
$currentYear = date('Y');

// syncAttendanceForLeave() is now loaded from ../config/leave_credits.php

/**
 * One-time self-heal: older approved leaves were synced with 8 hours.
 * Bring all Leave attendance rows that have no real clock-in up to 10 hours.
 */
function normalizeLeaveAttendanceHours($conn) {
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        $conn->exec("
            UPDATE attendance a
            JOIN users u ON a.user_id = u.id
            SET a.total_hours = 10,
                a.earnings = CASE WHEN u.employee_type = 'Fixed'
                                  THEN COALESCE(u.weekly_rate, 0)
                                  ELSE ROUND(10 * COALESCE(u.hourly_rate, 0), 2) END
            WHERE a.status = 'Leave'
              AND (a.am_in IS NULL OR a.am_in < '2000-01-01')
        ");
    } catch (Throwable $e) {
        try {
            $conn->exec("
                UPDATE attendance a
                JOIN users u ON a.user_id = u.id
                SET a.total_hours = 10,
                    a.earnings = ROUND(10 * COALESCE(u.hourly_rate, 0), 2)
                WHERE a.status = 'Leave'
                  AND (a.am_in IS NULL OR a.am_in < '2000-01-01')
            ");
        } catch (Throwable $e2) {}
    }
}

normalizeLeaveAttendanceHours($conn);

if ($method === 'GET') {
    $action = isset($_GET['action']) ? $_GET['action'] : '';
    
    if ($action === 'credit_summary') {
        $user_id = isset($_GET['user_id']) ? intval($_GET['user_id']) : 0;
        $year = isset($_GET['year']) ? intval($_GET['year']) : intval($currentYear);
        if (!$user_id) {
            echo json_encode(["status" => "error", "message" => "Missing user_id"]);
            exit;
        }
        $summary = getLeaveCreditSummary($conn, $user_id, $year);
        if (!$summary) {
            echo json_encode(["status" => "error", "message" => "Employee not found"]);
            exit;
        }
        echo json_encode(["status" => "success", "data" => $summary]);
    }
    elseif ($action === 'balances') {
        $user_id = isset($_GET['user_id']) ? $_GET['user_id'] : 0;
        
        // Ensure balance exists for current year
        $checkStmt = $conn->prepare("SELECT * FROM leave_balances WHERE user_id = :user_id AND year = :year");
        $checkStmt->execute([':user_id' => $user_id, ':year' => $currentYear]);
        $balances = $checkStmt->fetchAll(PDO::FETCH_ASSOC);
        
        if (count($balances) === 0 && $user_id != 0) {
            // Initialize default balances (e.g., 0 for now)
            $initStmt = $conn->prepare("INSERT INTO leave_balances (user_id, leave_type, total_days, used_days, year) VALUES (:user_id, 'Leave', 0, 0, :year)");
            $initStmt->execute([':user_id' => $user_id, ':year' => $currentYear]);
            
            $checkStmt->execute([':user_id' => $user_id, ':year' => $currentYear]);
            $balances = $checkStmt->fetchAll(PDO::FETCH_ASSOC);
        }
        echo json_encode(["status" => "success", "data" => $balances]);
    } 
    elseif ($action === 'requests') {
        $role = isset($_GET['role']) ? $_GET['role'] : 'user';
        $user_id = isset($_GET['user_id']) ? $_GET['user_id'] : 0;
        $source = isset($_GET['source']) ? $_GET['source'] : 'calendar';
        
        if ($source === 'recycle') {
            if ($role === 'admin') {
                $query = "SELECT lr.*, u.full_name as user_name FROM leave_requests lr JOIN users u ON lr.user_id = u.id WHERE lr.is_deleted = 1 ORDER BY created_at DESC";
                $stmt = $conn->prepare($query);
                $stmt->execute();
            } else {
                $query = "SELECT lr.*, u.full_name as user_name FROM leave_requests lr JOIN users u ON lr.user_id = u.id WHERE lr.is_deleted = 1 AND lr.user_id = :user_id ORDER BY created_at DESC";
                $stmt = $conn->prepare($query);
                $stmt->execute([':user_id' => $user_id]);
            }
        } else {
            $cancelCondition = ($source === 'tracker') ? "lr.status = 'cancelled'" : "(lr.status = 'cancelled' AND lr.updated_at >= DATE_SUB(NOW(), INTERVAL 3 DAY))";
            
            if ($role === 'admin') {
                $query = "SELECT lr.*, u.full_name as user_name FROM leave_requests lr JOIN users u ON lr.user_id = u.id WHERE lr.is_deleted = 0 AND (lr.status != 'cancelled' OR $cancelCondition) ORDER BY created_at DESC";
                $stmt = $conn->prepare($query);
                $stmt->execute();
            } else {
                $query = "SELECT lr.*, u.full_name as user_name FROM leave_requests lr JOIN users u ON lr.user_id = u.id WHERE lr.is_deleted = 0 AND lr.user_id = :user_id AND (lr.status != 'cancelled' OR $cancelCondition) ORDER BY created_at DESC";
                $stmt = $conn->prepare($query);
                $stmt->execute([':user_id' => $user_id]);
            }
        }
        
        $requests = $stmt->fetchAll(PDO::FETCH_ASSOC);
        echo json_encode(["status" => "success", "data" => $requests]);
    }
} 
elseif ($method === 'POST') {
    $user_id = $data->user_id;
    $leave_type = $data->leave_type;
    $start_date = $data->start_date;
    $end_date = $data->end_date;
    $total_days = $data->total_days;
    $reason = $data->reason;

    // Enforce employee leave credits (0 credits = no leave, pending requests reserved)
    $validation = validateLeaveCredits($conn, $user_id, $start_date, $end_date, $total_days, [
        'is_admin_assigning' => false,
        'include_pending' => true,
    ]);

    if (!$validation['ok']) {
        echo json_encode([
            "status" => "error",
            "message" => $validation['message'],
            "credit_summary" => $validation['summary']
        ]);
        exit;
    }
    
    $query = "INSERT INTO leave_requests (user_id, leave_type, start_date, end_date, total_days, reason, status) VALUES (:user_id, :leave_type, :start_date, :end_date, :total_days, :reason, 'pending')";
    $stmt = $conn->prepare($query);
    try {
        $stmt->execute([
            ':user_id' => $user_id,
            ':leave_type' => $leave_type,
            ':start_date' => $start_date,
            ':end_date' => $end_date,
            ':total_days' => $total_days,
            ':reason' => $reason
        ]);
        
        logAction($conn, $user_id, 'SUBMIT_LEAVE', "Employee successfully submitted a {$leave_type} request for {$total_days} days (From {$start_date} to {$end_date}).");
        
        echo json_encode(["status" => "success", "message" => "Leave request submitted successfully"]);
    } catch (PDOException $e) {
        echo json_encode(["status" => "error", "message" => $e->getMessage()]);
    }
}
elseif ($method === 'PUT') {
    $action = $data->action ?? '';
    
    if ($action === 'update_status') {
        $id = $data->id;
        $status = $data->status;
        $admin_remarks = $data->admin_remarks ?? '';
        $user_id = $data->user_id;
        $leave_type = $data->leave_type;
        $total_days = $data->total_days;
        
        try {
            $conn->beginTransaction();
            
            // Get old status and dates before updating
            $oldStmt = $conn->prepare("SELECT status, total_days, user_id, leave_type, start_date, end_date FROM leave_requests WHERE id = :id");
            $oldStmt->execute([':id' => $id]);
            $oldReq = $oldStmt->fetch(PDO::FETCH_ASSOC);

            if (!$oldReq) {
                $conn->rollBack();
                echo json_encode(["status" => "error", "message" => "Leave request not found"]);
                exit;
            }

            if ($oldReq['status'] !== 'approved' && $status === 'approved') {
                $validation = validateLeaveCredits(
                    $conn,
                    $oldReq['user_id'],
                    $oldReq['start_date'],
                    $oldReq['end_date'],
                    $oldReq['total_days'],
                    [
                        'is_admin_assigning' => true,
                        'include_pending' => false,
                        'exclude_request_id' => $id,
                    ]
                );
                if (!$validation['ok']) {
                    $conn->rollBack();
                    echo json_encode([
                        "status" => "error",
                        "message" => $validation['message'],
                        "credit_summary" => $validation['summary']
                    ]);
                    exit;
                }
            }

            $query = "UPDATE leave_requests SET status = :status, admin_remarks = :admin_remarks WHERE id = :id";
            $stmt = $conn->prepare($query);
            $stmt->execute([
                ':status' => $status,
                ':admin_remarks' => $admin_remarks,
                ':id' => $id
            ]);
            
            // Handle legacy leave_balances deduction/refunds based on status change
            if ($oldReq['status'] !== 'approved' && $status === 'approved') {
                try {
                    $updBalance = "UPDATE leave_balances SET used_days = used_days + :days WHERE user_id = :user_id AND leave_type = :leave_type AND year = :year";
                    $bStmt = $conn->prepare($updBalance);
                    $bStmt->execute([
                        ':days' => $oldReq['total_days'],
                        ':user_id' => $oldReq['user_id'],
                        ':leave_type' => $oldReq['leave_type'],
                        ':year' => date('Y', strtotime($oldReq['start_date']))
                    ]);
                } catch (Throwable $be) {}
            } else if ($oldReq['status'] === 'approved' && $status !== 'approved') {
                try {
                    $updBalance = "UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :user_id AND leave_type = :leave_type AND year = :year";
                    $bStmt = $conn->prepare($updBalance);
                    $bStmt->execute([
                        ':days' => $oldReq['total_days'],
                        ':user_id' => $oldReq['user_id'],
                        ':leave_type' => $oldReq['leave_type'],
                        ':year' => date('Y', strtotime($oldReq['start_date']))
                    ]);
                } catch (Throwable $be) {}
            }
            
            $conn->commit();

            // --- Sync DTR attendance table ---
            // Fetch the full start/end dates from the just-updated record
            $syncStmt = $conn->prepare("SELECT start_date, end_date FROM leave_requests WHERE id = :id");
            $syncStmt->execute([':id' => $id]);
            $syncRow = $syncStmt->fetch(PDO::FETCH_ASSOC);
            if ($syncRow) {
                syncAttendanceForLeave(
                    $conn, $user_id,
                    $syncRow['start_date'], $syncRow['end_date'],
                    $status === 'approved'
                );
            }

            // Log Action for the admin who updated it.
            // Ideally we'd get admin_id from the request, but if not we can use user_id or a general log.
            $admin_id = $data->admin_id ?? 0;
            logAction($conn, $admin_id, 'UPDATE_LEAVE', "Administrator updated leave request ID {$id} to status '{$status}'.");

            echo json_encode(["status" => "success", "message" => "Leave request updated"]);
        } catch (PDOException $e) {
            $conn->rollBack();
            echo json_encode(["status" => "error", "message" => $e->getMessage()]);
        }
    }
    elseif ($action === 'update_request') {
        // Admin edit of a leave request's details + status
        $id           = $data->id;
        $leave_type   = $data->leave_type;
        $start_date   = $data->start_date;
        $end_date     = $data->end_date;
        $total_days   = $data->total_days;
        $reason       = $data->reason;
        $status       = $data->status;
        $admin_remarks = $data->admin_remarks ?? '';
        $user_id      = $data->user_id;

        try {
            $conn->beginTransaction();

            // Fetch old record to handle balance adjustments
            $oldStmt = $conn->prepare("SELECT * FROM leave_requests WHERE id = :id");
            $oldStmt->execute([':id' => $id]);
            $old = $oldStmt->fetch(PDO::FETCH_ASSOC);

            if (!$old) {
                $conn->rollBack();
                echo json_encode(["status" => "error", "message" => "Leave request not found"]);
                exit;
            }

            if ($status === 'approved') {
                $validation = validateLeaveCredits($conn, $user_id, $start_date, $end_date, $total_days, [
                    'is_admin_assigning' => true,
                    'include_pending' => false,
                    'exclude_request_id' => $id,
                ]);
                if (!$validation['ok']) {
                    $conn->rollBack();
                    echo json_encode([
                        "status" => "error",
                        "message" => $validation['message'],
                        "credit_summary" => $validation['summary']
                    ]);
                    exit;
                }
            }

            $query = "UPDATE leave_requests SET leave_type=:leave_type, start_date=:start_date, end_date=:end_date,
                      total_days=:total_days, reason=:reason, status=:status, admin_remarks=:admin_remarks WHERE id=:id";
            $stmt = $conn->prepare($query);
            $stmt->execute([
                ':leave_type'    => $leave_type,
                ':start_date'    => $start_date,
                ':end_date'      => $end_date,
                ':total_days'    => $total_days,
                ':reason'        => $reason,
                ':status'        => $status,
                ':admin_remarks' => $admin_remarks,
                ':id'            => $id
            ]);

            // Adjust balances: reverse old if was approved, apply new if now approved
            $oldYear = date('Y', strtotime($old['start_date']));
            if ($old['status'] === 'approved') {
                $conn->prepare("UPDATE leave_balances SET used_days = used_days - :days WHERE user_id=:uid AND leave_type=:lt AND year=:yr")
                     ->execute([':days' => $old['total_days'], ':uid' => $user_id, ':lt' => $old['leave_type'], ':yr' => $oldYear]);
            }
            if ($status === 'approved') {
                $newYear = date('Y', strtotime($start_date));
                $conn->prepare("UPDATE leave_balances SET used_days = used_days + :days WHERE user_id=:uid AND leave_type=:lt AND year=:yr")
                     ->execute([':days' => $total_days, ':uid' => $user_id, ':lt' => $leave_type, ':yr' => $newYear]);
            }

            $conn->commit();

            // --- Sync DTR attendance table ---
            // 1. Clear old Leave rows for the old date range
            if ($old['status'] === 'approved') {
                syncAttendanceForLeave($conn, $user_id, $old['start_date'], $old['end_date'], false);
            }
            // 2. Apply new Leave rows if the new status is approved
            if ($status === 'approved') {
                syncAttendanceForLeave($conn, $user_id, $start_date, $end_date, true);
            }

            $admin_id = $data->admin_id ?? 0;
            logAction($conn, $admin_id, 'EDIT_LEAVE', "Administrator edited leave request ID {$id}.");

            echo json_encode(["status" => "success", "message" => "Leave request updated successfully"]);
        } catch (PDOException $e) {
            $conn->rollBack();
            echo json_encode(["status" => "error", "message" => $e->getMessage()]);
        }
    }
    elseif ($action === 'update_balance') {
        $user_id = $data->user_id;
        $leave_type = $data->leave_type;
        $total_days = $data->total_days;
        $year = $data->year ?? $currentYear;
        
        $query = "INSERT INTO leave_balances (user_id, leave_type, total_days, used_days, year) 
                  VALUES (:user_id, :leave_type, :total_days, 0, :year) 
                  ON DUPLICATE KEY UPDATE total_days = :total_days";
        $stmt = $conn->prepare($query);
        try {
            $stmt->execute([
                ':user_id' => $user_id,
                ':leave_type' => $leave_type,
                ':total_days' => $total_days,
                ':year' => $year
            ]);
            
            $admin_id = $data->admin_id ?? 0;
            logAction($conn, $admin_id, 'UPDATE_BALANCE', "Administrator updated the {$leave_type} balance for year {$year} to {$total_days} days.");

            echo json_encode(["status" => "success", "message" => "Leave balance updated"]);
        } catch (PDOException $e) {
            echo json_encode(["status" => "error", "message" => $e->getMessage()]);
        }
    }
}
elseif ($method === 'DELETE') {
    $id = isset($_GET['id']) ? intval($_GET['id']) : 0;
    $admin_id = isset($_GET['admin_id']) ? intval($_GET['admin_id']) : 0;
    $action = isset($_GET['action']) ? $_GET['action'] : 'cancel';

    if (!$id) {
        echo json_encode(["status" => "error", "message" => "Invalid leave request ID"]);
        exit;
    }

    try {
        $conn->beginTransaction();

        $selStmt = $conn->prepare("SELECT * FROM leave_requests WHERE id = :id");
        $selStmt->execute([':id' => $id]);
        $req = $selStmt->fetch(PDO::FETCH_ASSOC);

        if (!$req) {
            $conn->rollBack();
            echo json_encode(["status" => "error", "message" => "Leave request not found"]);
            exit;
        }

        if ($action === 'permanent_delete') {
            if ($req['status'] === 'approved') {
                try {
                    $yr = date('Y', strtotime($req['start_date']));
                    $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id=:uid AND leave_type=:lt AND year=:yr")
                         ->execute([':days' => $req['total_days'], ':uid' => $req['user_id'], ':lt' => $req['leave_type'], ':yr' => $yr]);
                } catch (Throwable $be) {}
            }
            $stmt = $conn->prepare("DELETE FROM leave_requests WHERE id = :id");
            $stmt->execute([':id' => $id]);
            if ($req['status'] === 'approved') {
                syncAttendanceForLeave($conn, $req['user_id'], $req['start_date'], $req['end_date'], false);
            }
            $msg = "Leave request permanently deleted";
        } elseif ($action === 'soft_delete') {
            if ($req['status'] === 'approved') {
                try {
                    $yr = date('Y', strtotime($req['start_date']));
                    $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id=:uid AND leave_type=:lt AND year=:yr")
                         ->execute([':days' => $req['total_days'], ':uid' => $req['user_id'], ':lt' => $req['leave_type'], ':yr' => $yr]);
                } catch (Throwable $be) {}
            }
            $stmt = $conn->prepare("UPDATE leave_requests SET previous_status = status, is_deleted = 1 WHERE id = :id");
            $stmt->execute([':id' => $id]);
            if ($req['status'] === 'approved') {
                syncAttendanceForLeave($conn, $req['user_id'], $req['start_date'], $req['end_date'], false);
            }
            $msg = "Leave request moved to recycle bin";
        } elseif ($action === 'restore') {
            $restoredStatus = $req['previous_status'] ?: 'pending';
            if ($restoredStatus === 'approved') {
                $validation = validateLeaveCredits($conn, $req['user_id'], $req['start_date'], $req['end_date'], $req['total_days'], [
                    'is_admin_assigning' => true,
                    'include_pending' => false,
                    'exclude_request_id' => $id,
                ]);
                if (!$validation['ok']) {
                    $conn->rollBack();
                    echo json_encode(["status" => "error", "message" => "Cannot restore approved leave: " . $validation['message']]);
                    exit;
                }
            }
            $stmt = $conn->prepare("UPDATE leave_requests SET status = IFNULL(previous_status, 'pending'), is_deleted = 0 WHERE id = :id");
            $stmt->execute([':id' => $id]);
            if ($restoredStatus === 'approved') {
                try {
                    $yr = date('Y', strtotime($req['start_date']));
                    $conn->prepare("UPDATE leave_balances SET used_days = used_days + :days WHERE user_id=:uid AND leave_type=:lt AND year=:yr")
                         ->execute([':days' => $req['total_days'], ':uid' => $req['user_id'], ':lt' => $req['leave_type'], ':yr' => $yr]);
                } catch (Throwable $be) {}
                syncAttendanceForLeave($conn, $req['user_id'], $req['start_date'], $req['end_date'], true);
            }
            $msg = "Leave request restored";
        } else {
            // Cancel
            if ($req['status'] === 'approved') {
                try {
                    $yr = date('Y', strtotime($req['start_date']));
                    $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id=:uid AND leave_type=:lt AND year=:yr")
                         ->execute([':days' => $req['total_days'], ':uid' => $req['user_id'], ':lt' => $req['leave_type'], ':yr' => $yr]);
                } catch (Throwable $be) {}
            }

            $delStmt = $conn->prepare("UPDATE leave_requests SET status = 'cancelled' WHERE id = :id");
            $delStmt->execute([':id' => $id]);

            // Sync DTR attendance table
            if ($req['status'] === 'approved') {
                syncAttendanceForLeave($conn, $req['user_id'], $req['start_date'], $req['end_date'], false);
            }
            $msg = "Leave request cancelled successfully";
        }

        $conn->commit();
        logAction($conn, $admin_id, 'DELETE_LEAVE', "Administrator performed $action on leave request ID {$id} for user ID {$req['user_id']}.");

        echo json_encode(["status" => "success", "message" => $msg]);
    } catch (PDOException $e) {
        $conn->rollBack();
        echo json_encode(["status" => "error", "message" => $e->getMessage()]);
    }
}
?>
