<?php
// backend/api/leaves.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/logger.php';
require_once '../config/leave_credits.php';

enforceHttpMethod(['GET', 'PUT', 'DELETE']);
$data = json_decode((string)file_get_contents('php://input'));
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$currentYear = (int)date('Y');

try {
    if ($method === 'GET') {
        $authUser = requireAuth($conn);
        $isAdmin = ($authUser['role'] === 'admin');
        $action = (string)($_GET['action'] ?? '');

        if ($action === 'credit_summary') {
            $requestedUserId = isset($_GET['user_id']) && $_GET['user_id'] !== '' ? (int)$_GET['user_id'] : (int)$authUser['id'];
            requireOwnerOrAdmin($conn, $requestedUserId);
            $year = isset($_GET['year']) ? (int)$_GET['year'] : $currentYear;
            $summary = getLeaveCreditSummary($conn, $requestedUserId, $year);
            if (!$summary) {
                wtJsonResponse(['status' => 'error', 'message' => 'Employee not found.'], 404);
            }
            wtJsonResponse(['status' => 'success', 'data' => $summary]);
        }

        if ($action === 'requests') {
            $source = (string)($_GET['source'] ?? 'calendar');
            $targetUserId = $isAdmin ? (int)($_GET['user_id'] ?? 0) : (int)$authUser['id'];

            $hasPagination = isset($_GET['page']) || isset($_GET['limit']);
            $page = max(1, (int)($_GET['page'] ?? 1));
            $limit = $hasPagination ? min(500, max(10, (int)($_GET['limit'] ?? 200))) : 2000;
            $offset = ($page - 1) * $limit;

            $conditions = [];
            $params = [];

            if ($source === 'recycle') {
                $conditions[] = 'lr.is_deleted = 1';
            } else {
                $cancelCondition = ($source === 'tracker')
                    ? "lr.status = 'cancelled'"
                    : "(lr.status = 'cancelled' AND lr.updated_at >= DATE_SUB(NOW(), INTERVAL 3 DAY))";
                $conditions[] = 'COALESCE(lr.is_deleted, 0) = 0';
                $conditions[] = "(lr.status != 'cancelled' OR {$cancelCondition})";
            }

            if (!$isAdmin || $targetUserId > 0) {
                $conditions[] = 'lr.user_id = :user_id';
                $params[':user_id'] = $isAdmin ? $targetUserId : (int)$authUser['id'];
            }

            $whereSql = ' WHERE ' . implode(' AND ', $conditions);
            $stmt = $conn->prepare("
                SELECT lr.*, u.full_name AS user_name
                FROM leave_requests lr
                JOIN users u ON lr.user_id = u.id
                {$whereSql}
                ORDER BY lr.created_at DESC
                LIMIT {$limit} OFFSET {$offset}
            ");
            $stmt->execute($params);
            wtJsonResponse(['status' => 'success', 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
        }

        wtJsonResponse(['status' => 'error', 'message' => 'Invalid action.'], 400);
    }

    if ($method === 'PUT') {
        $admin = requireAdmin($conn);
        $action = (string)($data->action ?? '');

        if ($action === 'update_status') {
            $id = (int)($data->id ?? 0);
            $status = (string)($data->status ?? '');
            $admin_remarks = (string)($data->admin_remarks ?? '');

            if ($id <= 0 || !in_array($status, ['pending', 'approved', 'rejected', 'cancelled'], true)) {
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid leave ID or status.'], 400);
            }

            $conn->beginTransaction();

            $oldStmt = $conn->prepare("SELECT * FROM leave_requests WHERE id = :id FOR UPDATE");
            $oldStmt->execute([':id' => $id]);
            $oldReq = $oldStmt->fetch(PDO::FETCH_ASSOC);

            if (!$oldReq) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'Leave request not found.'], 404);
            }

            $authoritativeUserId = (int)$oldReq['user_id'];

            // Lock user row to prevent concurrent over-allocation of leave credits
            $conn->prepare("SELECT id FROM users WHERE id = :uid FOR UPDATE")->execute([':uid' => $authoritativeUserId]);

            if ($oldReq['status'] !== 'approved' && $status === 'approved') {
                $validation = validateLeaveCredits(
                    $conn,
                    $authoritativeUserId,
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
                    wtJsonResponse([
                        'status' => 'error',
                        'message' => $validation['message'],
                        'credit_summary' => $validation['summary'],
                    ], 400);
                }
            }

            $conn->prepare("UPDATE leave_requests SET status = :status, admin_remarks = :admin_remarks WHERE id = :id")
                 ->execute([
                     ':status' => $status,
                     ':admin_remarks' => $admin_remarks,
                     ':id' => $id,
                 ]);

            $yr = (int)date('Y', strtotime($oldReq['start_date']));
            if ($oldReq['status'] !== 'approved' && $status === 'approved') {
                $conn->prepare("UPDATE leave_balances SET used_days = used_days + :days WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $oldReq['total_days'], ':uid' => $authoritativeUserId, ':lt' => $oldReq['leave_type'], ':yr' => $yr]);
                syncAttendanceForLeave($conn, $authoritativeUserId, $oldReq['start_date'], $oldReq['end_date'], true);
            } elseif ($oldReq['status'] === 'approved' && $status !== 'approved') {
                $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $oldReq['total_days'], ':uid' => $authoritativeUserId, ':lt' => $oldReq['leave_type'], ':yr' => $yr]);
                syncAttendanceForLeave($conn, $authoritativeUserId, $oldReq['start_date'], $oldReq['end_date'], false);
            }

            $conn->commit();
            logAction($conn, $admin['id'], 'UPDATE_LEAVE', "Admin {$admin['full_name']} updated leave request ID {$id} (user ID {$authoritativeUserId}) to '{$status}'.");
            wtJsonResponse(['status' => 'success', 'message' => 'Leave request updated.']);
        }

        if ($action === 'update_request') {
            $id = (int)($data->id ?? 0);
            $leave_type = trim((string)($data->leave_type ?? 'Leave'));
            $start_date = trim((string)($data->start_date ?? ''));
            $end_date = trim((string)($data->end_date ?? ''));
            $total_days = (float)($data->total_days ?? 0);
            $reason = (string)($data->reason ?? '');
            $status = (string)($data->status ?? 'pending');
            $admin_remarks = (string)($data->admin_remarks ?? '');

            if ($id <= 0 || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $start_date) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $end_date) || !in_array($status, ['pending', 'approved', 'rejected', 'cancelled'], true)) {
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid leave update parameters.'], 400);
            }

            $conn->beginTransaction();

            $oldStmt = $conn->prepare("SELECT * FROM leave_requests WHERE id = :id FOR UPDATE");
            $oldStmt->execute([':id' => $id]);
            $old = $oldStmt->fetch(PDO::FETCH_ASSOC);
            if (!$old) {
                $conn->rollBack();
                wtJsonResponse(['status' => 'error', 'message' => 'Leave request not found.'], 404);
            }

            // Always use authoritative DB user_id
            $authoritativeUserId = (int)$old['user_id'];
            $conn->prepare("SELECT id FROM users WHERE id = :uid FOR UPDATE")->execute([':uid' => $authoritativeUserId]);

            if ($status === 'approved') {
                $validation = validateLeaveCredits($conn, $authoritativeUserId, $start_date, $end_date, $total_days, [
                    'is_admin_assigning' => true,
                    'include_pending' => false,
                    'exclude_request_id' => $id,
                ]);
                if (!$validation['ok']) {
                    $conn->rollBack();
                    wtJsonResponse([
                        'status' => 'error',
                        'message' => $validation['message'],
                        'credit_summary' => $validation['summary'],
                    ], 400);
                }
            }

            $conn->prepare("
                UPDATE leave_requests
                SET leave_type = :leave_type, start_date = :start_date, end_date = :end_date,
                    total_days = :total_days, reason = :reason, status = :status, admin_remarks = :admin_remarks
                WHERE id = :id
            ")->execute([
                ':leave_type' => $leave_type,
                ':start_date' => $start_date,
                ':end_date' => $end_date,
                ':total_days' => $total_days,
                ':reason' => $reason,
                ':status' => $status,
                ':admin_remarks' => $admin_remarks,
                ':id' => $id,
            ]);

            if ($old['status'] === 'approved') {
                $oldYear = (int)date('Y', strtotime($old['start_date']));
                $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $old['total_days'], ':uid' => $authoritativeUserId, ':lt' => $old['leave_type'], ':yr' => $oldYear]);
                syncAttendanceForLeave($conn, $authoritativeUserId, $old['start_date'], $old['end_date'], false);
            }
            if ($status === 'approved') {
                $newYear = (int)date('Y', strtotime($start_date));
                $conn->prepare("UPDATE leave_balances SET used_days = used_days + :days WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $total_days, ':uid' => $authoritativeUserId, ':lt' => $leave_type, ':yr' => $newYear]);
                syncAttendanceForLeave($conn, $authoritativeUserId, $start_date, $end_date, true);
            }

            $conn->commit();
            logAction($conn, $admin['id'], 'EDIT_LEAVE', "Admin {$admin['full_name']} edited leave request ID {$id} for user ID {$authoritativeUserId}.");
            wtJsonResponse(['status' => 'success', 'message' => 'Leave request updated successfully.']);
        }

        wtJsonResponse(['status' => 'error', 'message' => 'Invalid action.'], 400);
    }

    if ($method === 'DELETE') {
        $authUser = requireAuth($conn);
        $isAdmin = ($authUser['role'] === 'admin');
        $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
        $action = (string)($_GET['action'] ?? 'cancel');

        if ($id <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Invalid leave request ID.'], 400);
        }

        if (!$isAdmin && $action !== 'cancel') {
            wtJsonResponse(['status' => 'error', 'message' => 'Administrator privileges are required for this action.'], 403);
        }

        $conn->beginTransaction();

        $selStmt = $conn->prepare("SELECT * FROM leave_requests WHERE id = :id FOR UPDATE");
        $selStmt->execute([':id' => $id]);
        $req = $selStmt->fetch(PDO::FETCH_ASSOC);
        if (!$req) {
            $conn->rollBack();
            wtJsonResponse(['status' => 'error', 'message' => 'Leave request not found.'], 404);
        }

        $ownerId = (int)$req['user_id'];
        if (!$isAdmin && $ownerId !== (int)$authUser['id']) {
            $conn->rollBack();
            wtJsonResponse(['status' => 'error', 'message' => 'You are not authorized to modify this leave request.'], 403);
        }

        $yr = (int)date('Y', strtotime($req['start_date']));

        if ($action === 'permanent_delete') {
            if ($req['status'] === 'approved') {
                $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $req['total_days'], ':uid' => $ownerId, ':lt' => $req['leave_type'], ':yr' => $yr]);
                syncAttendanceForLeave($conn, $ownerId, $req['start_date'], $req['end_date'], false);
            }
            $conn->prepare("DELETE FROM leave_requests WHERE id = :id")->execute([':id' => $id]);
            $msg = 'Leave request permanently deleted.';
        } elseif ($action === 'soft_delete') {
            if ($req['status'] === 'approved') {
                $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $req['total_days'], ':uid' => $ownerId, ':lt' => $req['leave_type'], ':yr' => $yr]);
                syncAttendanceForLeave($conn, $ownerId, $req['start_date'], $req['end_date'], false);
            }
            $conn->prepare("UPDATE leave_requests SET previous_status = status, is_deleted = 1 WHERE id = :id")->execute([':id' => $id]);
            $msg = 'Leave request moved to recycle bin.';
        } elseif ($action === 'restore') {
            $restoredStatus = $req['previous_status'] ?: 'pending';
            $conn->prepare("SELECT id FROM users WHERE id = :uid FOR UPDATE")->execute([':uid' => $ownerId]);
            if ($restoredStatus === 'approved') {
                $validation = validateLeaveCredits($conn, $ownerId, $req['start_date'], $req['end_date'], $req['total_days'], [
                    'is_admin_assigning' => true,
                    'include_pending' => false,
                    'exclude_request_id' => $id,
                ]);
                if (!$validation['ok']) {
                    $conn->rollBack();
                    wtJsonResponse(['status' => 'error', 'message' => 'Cannot restore approved leave: ' . $validation['message']], 400);
                }
            }
            $conn->prepare("UPDATE leave_requests SET status = IFNULL(previous_status, 'pending'), is_deleted = 0 WHERE id = :id")->execute([':id' => $id]);
            if ($restoredStatus === 'approved') {
                $conn->prepare("UPDATE leave_balances SET used_days = used_days + :days WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $req['total_days'], ':uid' => $ownerId, ':lt' => $req['leave_type'], ':yr' => $yr]);
                syncAttendanceForLeave($conn, $ownerId, $req['start_date'], $req['end_date'], true);
            }
            $msg = 'Leave request restored.';
        } else {
            if ($req['status'] === 'approved') {
                $conn->prepare("UPDATE leave_balances SET used_days = GREATEST(0, used_days - :days) WHERE user_id = :uid AND leave_type = :lt AND year = :yr")
                     ->execute([':days' => $req['total_days'], ':uid' => $ownerId, ':lt' => $req['leave_type'], ':yr' => $yr]);
                syncAttendanceForLeave($conn, $ownerId, $req['start_date'], $req['end_date'], false);
            }
            $conn->prepare("UPDATE leave_requests SET status = 'cancelled' WHERE id = :id")->execute([':id' => $id]);
            $msg = 'Leave request cancelled successfully.';
        }

        $conn->commit();
        logAction($conn, $authUser['id'], 'DELETE_LEAVE', "User {$authUser['full_name']} performed {$action} on leave request ID {$id} for user ID {$ownerId}.");
        wtJsonResponse(['status' => 'success', 'message' => $msg]);
    }
} catch (Throwable $e) {
    if (isset($conn) && $conn instanceof PDO && $conn->inTransaction()) {
        $conn->rollBack();
    }
    wtServerError($e, 'Could not process leave request.');
}
