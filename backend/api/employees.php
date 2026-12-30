<?php
// backend/api/employees.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/upload.php';
require_once '../config/logger.php';

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$action = $_GET['action'] ?? '';

function wtProfileUploadDir(): string {
    return dirname(__DIR__, 2) . '/img/profiles/';
}

function wtGovIdStorageDir(): string {
    return wtPrivateStorageDir('gov_ids');
}

try {
    if ($method === 'GET' && $action === 'list') {
        $authUser = requireAuth($conn);
        $isAdmin = ($authUser['role'] === 'admin');
        $includeInactive = $isAdmin && (($_GET['include_inactive'] ?? '1') !== '0');

        $where = $includeInactive ? '' : 'WHERE COALESCE(is_active, 1) = 1';

        if ($isAdmin) {
            $query = "
                SELECT id, username, role, full_name, hourly_rate, weekly_rate, ot_rate,
                       profile_picture, email, phone, address, id_number, sex, created_at,
                       is_active, leave_credits, last_active, employee_type
                FROM users
                {$where}
                ORDER BY full_name ASC
            ";
            $stmt = $conn->query($query);
            $employees = $stmt->fetchAll(PDO::FETCH_ASSOC);
        } else {
            // Standard users only see directory fields for coworkers; full personal details only for themselves
            $query = "
                SELECT id, username, role, full_name, profile_picture, email, is_active,
                       last_active, employee_type, hourly_rate, weekly_rate, ot_rate,
                       phone, address, id_number, sex, leave_credits, created_at
                FROM users
                WHERE COALESCE(is_active, 1) = 1
                ORDER BY full_name ASC
            ";
            $stmt = $conn->query($query);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            $employees = array_map(static function (array $emp) use ($authUser): array {
                if ((int)$emp['id'] === (int)$authUser['id']) {
                    return $emp;
                }
                return [
                    'id' => (int)$emp['id'],
                    'username' => $emp['username'],
                    'role' => $emp['role'],
                    'full_name' => $emp['full_name'],
                    'profile_picture' => $emp['profile_picture'],
                    'email' => $emp['email'],
                    'is_active' => (int)$emp['is_active'],
                    'last_active' => $emp['last_active'],
                    'employee_type' => $emp['employee_type'],
                ];
            }, $rows);
        }

        wtJsonResponse(['status' => 'success', 'data' => $employees]);
    }

    if ($method === 'POST') {
        $actor = requireAdmin($conn);
        $rawBody = (string)file_get_contents('php://input');
        $data = json_decode($rawBody);

        $id = isset($_POST['id']) && $_POST['id'] !== '' ? (int)$_POST['id'] : (isset($data->id) ? (int)$data->id : 0);
        $methodParam = strtoupper(trim((string)($_POST['_method'] ?? ($data->_method ?? ''))));
        $isUpdate = ($methodParam === 'PUT') || $id > 0;

        $username = trim((string)($_POST['username'] ?? ($data->username ?? '')));
        $password = (string)($_POST['password'] ?? ($data->password ?? ''));
        $roleRaw = strtolower(trim((string)($_POST['role'] ?? ($data->role ?? 'user'))));
        $role = $roleRaw === 'admin' ? 'admin' : 'user';
        $full_name = trim((string)($_POST['full_name'] ?? ($data->full_name ?? '')));

        if ($username === '' || $full_name === '') {
            wtJsonResponse(['status' => 'error', 'message' => 'Username and full name are required.'], 400);
        }

        if (!$isUpdate) {
            $pwdErr = wtValidatePassword($password);
            if ($pwdErr !== null) {
                wtJsonResponse(['status' => 'error', 'message' => $pwdErr], 400);
            }
        } elseif ($password !== '') {
            $pwdErr = wtValidatePassword($password);
            if ($pwdErr !== null) {
                wtJsonResponse(['status' => 'error', 'message' => $pwdErr], 400);
            }
        }

        $hourly_rate = isset($_POST['hourly_rate']) ? max(0.0, (float)$_POST['hourly_rate']) : (isset($data->hourly_rate) ? max(0.0, (float)$data->hourly_rate) : 0.0);
        $weekly_rate = isset($_POST['weekly_rate']) ? max(0.0, (float)$_POST['weekly_rate']) : (isset($data->weekly_rate) ? max(0.0, (float)$data->weekly_rate) : 0.0);
        $ot_rate = isset($_POST['ot_rate']) && $_POST['ot_rate'] !== '' ? max(0.0, (float)$_POST['ot_rate']) : (isset($data->ot_rate) ? max(0.0, (float)$data->ot_rate) : null);

        $email = trim((string)($_POST['email'] ?? ($data->email ?? ''))) ?: null;
        if ($email !== null && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            wtJsonResponse(['status' => 'error', 'message' => 'Invalid email address format.'], 400);
        }
        $phone = trim((string)($_POST['phone'] ?? ($data->phone ?? ''))) ?: null;
        $address = trim((string)($_POST['address'] ?? ($data->address ?? ''))) ?: null;
        $id_number = trim((string)($_POST['id_number'] ?? ($data->id_number ?? ''))) ?: null;
        $sexRaw = trim((string)($_POST['sex'] ?? ($data->sex ?? '')));
        $sex = in_array($sexRaw, ['Male', 'Female', 'Other'], true) ? $sexRaw : null;
        $is_active = isset($_POST['is_active']) ? ((int)$_POST['is_active'] ? 1 : 0) : (isset($data->is_active) ? ((int)$data->is_active ? 1 : 0) : 1);
        $leave_credits = isset($_POST['leave_credits']) ? max(0.0, (float)$_POST['leave_credits']) : (isset($data->leave_credits) ? max(0.0, (float)$data->leave_credits) : 0.0);
        $employee_type_raw = strtolower(trim((string)($_POST['employee_type'] ?? ($data->employee_type ?? 'Timed'))));
        $employee_type = $employee_type_raw === 'fixed' ? 'Fixed' : 'Timed';

        // Check duplicate username
        $check_query = $isUpdate
            ? "SELECT id FROM users WHERE username = :username AND id != :id LIMIT 1"
            : "SELECT id FROM users WHERE username = :username LIMIT 1";
        $check_stmt = $conn->prepare($check_query);
        $checkParams = [':username' => $username];
        if ($isUpdate) {
            $checkParams[':id'] = $id;
        }
        $check_stmt->execute($checkParams);
        if ($check_stmt->fetch()) {
            wtJsonResponse(['status' => 'error', 'message' => 'Username already exists.'], 409);
        }

        $profile_picture = null;
        if (isset($_FILES['profile_picture']) && ($_FILES['profile_picture']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            $upload = wtValidateAndStoreUpload(
                $_FILES['profile_picture'],
                wtProfileUploadDir(),
                wtAllowedImageMimes(),
                5 * 1024 * 1024,
                'profile_',
                false,
                true
            );
            if (!$upload['ok']) {
                wtJsonResponse(['status' => 'error', 'message' => $upload['error']], 400);
            }
            $profile_picture = 'img/profiles/' . $upload['filename'];
        }

        $govUpload = null;
        if (isset($_FILES['gov_id_file']) && ($_FILES['gov_id_file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            $govUpload = wtValidateAndStoreUpload(
                $_FILES['gov_id_file'],
                wtGovIdStorageDir(),
                wtAllowedGovIdMimes(),
                5 * 1024 * 1024,
                'govid_',
                true,
                true
            );
            if (!$govUpload['ok']) {
                wtJsonResponse(['status' => 'error', 'message' => $govUpload['error']], 400);
            }
        }

        if ($isUpdate) {
            $existingStmt = $conn->prepare("SELECT id, role, is_active, ot_rate FROM users WHERE id = :id LIMIT 1");
            $existingStmt->execute([':id' => $id]);
            $existing = $existingStmt->fetch(PDO::FETCH_ASSOC);
            if (!$existing) {
                wtJsonResponse(['status' => 'error', 'message' => 'Employee not found.'], 404);
            }

            // Preserve existing ot_rate if not explicitly provided
            $effectiveOtRate = $ot_rate !== null ? $ot_rate : (float)($existing['ot_rate'] ?? 0);

            $setClauses = [
                'username = :username',
                'role = :role',
                'full_name = :name',
                'hourly_rate = :rate',
                'weekly_rate = :weekly_rate',
                'ot_rate = :ot_rate',
                'employee_type = :employee_type',
                'leave_credits = :leave_credits',
                'email = :email',
                'phone = :phone',
                'address = :address',
                'id_number = :id_number',
                'sex = :sex',
                'is_active = :is_active',
            ];
            $params = [
                ':username' => $username,
                ':role' => $role,
                ':name' => $full_name,
                ':rate' => $hourly_rate,
                ':weekly_rate' => $weekly_rate,
                ':ot_rate' => $effectiveOtRate,
                ':employee_type' => $employee_type,
                ':leave_credits' => $leave_credits,
                ':email' => $email,
                ':phone' => $phone,
                ':address' => $address,
                ':id_number' => $id_number,
                ':sex' => $sex,
                ':is_active' => $is_active,
                ':id' => $id,
            ];

            if ($password !== '') {
                $setClauses[] = 'password_hash = :pass';
                $params[':pass'] = password_hash($password, PASSWORD_DEFAULT);
            }
            if ($profile_picture !== null) {
                $setClauses[] = 'profile_picture = :pic';
                $params[':pic'] = $profile_picture;
            }

            $conn->beginTransaction();
            $stmt = $conn->prepare("UPDATE users SET " . implode(', ', $setClauses) . " WHERE id = :id");
            $stmt->execute($params);

            if ($govUpload !== null) {
                $gov_stmt = $conn->prepare("
                    INSERT INTO government_ids (user_id, id_type, id_number, file_path)
                    VALUES (:user_id, :id_type, :id_number, :file_path)
                ");
                $gov_stmt->execute([
                    ':user_id' => $id,
                    ':id_type' => 'Primary ID',
                    ':id_number' => $id_number ?? '',
                    ':file_path' => 'gov_ids/' . $govUpload['filename'],
                ]);
            }
            $conn->commit();

            // Revoke sessions on deactivation or password reset
            if ($is_active === 0 || $password !== '') {
                $keepSession = ($id === $actor['id'] && $is_active === 1) ? $actor['_session_id'] : null;
                wtRevokeAllUserSessions($conn, $id, $keepSession);
            }

            $roleNote = ($existing['role'] !== $role) ? " Role changed from {$existing['role']} to {$role}." : '';
            logAction($conn, $actor['id'], 'UPDATE_EMPLOYEE', "Admin {$actor['full_name']} updated employee {$full_name} (ID: {$id}, Username: {$username}).{$roleNote}");
            wtJsonResponse([
                'status' => 'success',
                'message' => 'Employee updated successfully.',
                'profile_picture' => $profile_picture,
            ]);
        }

        // Create new employee
        $password_hash = password_hash($password, PASSWORD_DEFAULT);
        $effectiveOtRate = $ot_rate !== null ? $ot_rate : 0.0;

        $conn->beginTransaction();
        $stmt = $conn->prepare("
            INSERT INTO users (
                username, password_hash, role, full_name, hourly_rate, weekly_rate, ot_rate,
                employee_type, leave_credits, profile_picture, email, phone, address, id_number, sex, is_active
            ) VALUES (
                :username, :pass, :role, :name, :rate, :weekly_rate, :ot_rate,
                :employee_type, :leave_credits, :pic, :email, :phone, :address, :id_number, :sex, :is_active
            )
        ");
        $stmt->execute([
            ':username' => $username,
            ':pass' => $password_hash,
            ':role' => $role,
            ':name' => $full_name,
            ':rate' => $hourly_rate,
            ':weekly_rate' => $weekly_rate,
            ':ot_rate' => $effectiveOtRate,
            ':employee_type' => $employee_type,
            ':leave_credits' => $leave_credits,
            ':pic' => $profile_picture,
            ':email' => $email,
            ':phone' => $phone,
            ':address' => $address,
            ':id_number' => $id_number,
            ':sex' => $sex,
            ':is_active' => $is_active,
        ]);
        $new_id = (int)$conn->lastInsertId();

        if ($govUpload !== null) {
            $gov_stmt = $conn->prepare("
                INSERT INTO government_ids (user_id, id_type, id_number, file_path)
                VALUES (:user_id, :id_type, :id_number, :file_path)
            ");
            $gov_stmt->execute([
                ':user_id' => $new_id,
                ':id_type' => 'Primary ID',
                ':id_number' => $id_number ?? '',
                ':file_path' => 'gov_ids/' . $govUpload['filename'],
            ]);
        }
        $conn->commit();

        logAction($conn, $actor['id'], 'CREATE_EMPLOYEE', "Admin {$actor['full_name']} created employee {$full_name} (ID: {$new_id}, Username: {$username}, Role: {$role}).");
        wtJsonResponse([
            'status' => 'success',
            'message' => 'Employee created successfully.',
            'id' => $new_id,
            'profile_picture' => $profile_picture,
        ], 201);
    }

    if ($method === 'DELETE') {
        $actor = requireAdmin($conn);
        $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
        if ($id <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Employee ID is required.'], 400);
        }
        if ($id === (int)$actor['id']) {
            wtJsonResponse(['status' => 'error', 'message' => 'You cannot deactivate your own account.'], 400);
        }

        $targetStmt = $conn->prepare("SELECT id, full_name, username FROM users WHERE id = :id LIMIT 1");
        $targetStmt->execute([':id' => $id]);
        $target = $targetStmt->fetch(PDO::FETCH_ASSOC);
        if (!$target) {
            wtJsonResponse(['status' => 'error', 'message' => 'Employee not found.'], 404);
        }

        // Soft-delete to preserve payroll, attendance, leave, and audit history
        $conn->prepare("UPDATE users SET is_active = 0 WHERE id = :id")->execute([':id' => $id]);
        wtRevokeAllUserSessions($conn, $id);

        logAction($conn, $actor['id'], 'DEACTIVATE_EMPLOYEE', "Admin {$actor['full_name']} deactivated employee {$target['full_name']} (ID: {$id}, Username: {$target['username']}). Historical records preserved.");
        wtJsonResponse(['status' => 'success', 'message' => 'Employee deactivated. Historical payroll and attendance records were preserved.']);
    }

    enforceHttpMethod(['GET', 'POST', 'DELETE']);
} catch (Throwable $e) {
    if (isset($conn) && $conn instanceof PDO && $conn->inTransaction()) {
        $conn->rollBack();
    }
    wtServerError($e, 'Could not process employee request.');
}
