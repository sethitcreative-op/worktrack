<?php
// backend/api/holidays.php
require_once '../config/cors.php';
require_once '../config/database.php';
require_once '../config/auth.php';
require_once '../config/logger.php';

enforceHttpMethod(['GET', 'POST', 'PUT', 'DELETE']);
$data = json_decode((string)file_get_contents('php://input'));
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

function getObservedDate(DateTime $date): array {
    $dow = (int)$date->format('w');
    $observed = clone $date;
    $isObserved = false;
    if ($dow === 6) {
        $observed->modify('-1 day');
        $isObserved = true;
    } elseif ($dow === 0) {
        $observed->modify('+1 day');
        $isObserved = true;
    }
    return ['date' => $observed, 'is_observed' => $isObserved];
}

function generateUSHolidays(int $year): array {
    $holidays = [];

    $d = new DateTime("{$year}-01-01");
    $obs = getObservedDate($d);
    $holidays[] = ['name' => "New Year's Day", 'date' => $obs['date']->format('Y-m-d'), 'is_observed' => $obs['is_observed']];

    $d = new DateTime("third monday of january {$year}");
    $holidays[] = ['name' => 'Martin Luther King Jr. Day', 'date' => $d->format('Y-m-d'), 'is_observed' => false];

    $d = new DateTime("third monday of february {$year}");
    $holidays[] = ['name' => "Presidents' Day", 'date' => $d->format('Y-m-d'), 'is_observed' => false];

    $d = new DateTime("last monday of may {$year}");
    $holidays[] = ['name' => 'Memorial Day', 'date' => $d->format('Y-m-d'), 'is_observed' => false];

    $d = new DateTime("{$year}-06-19");
    $obs = getObservedDate($d);
    $holidays[] = ['name' => 'Juneteenth', 'date' => $obs['date']->format('Y-m-d'), 'is_observed' => $obs['is_observed']];

    $d = new DateTime("{$year}-07-04");
    $obs = getObservedDate($d);
    $holidays[] = ['name' => 'Independence Day', 'date' => $obs['date']->format('Y-m-d'), 'is_observed' => $obs['is_observed']];

    $d = new DateTime("first monday of september {$year}");
    $holidays[] = ['name' => 'Labor Day', 'date' => $d->format('Y-m-d'), 'is_observed' => false];

    $d = new DateTime("second monday of october {$year}");
    $holidays[] = ['name' => 'Columbus Day', 'date' => $d->format('Y-m-d'), 'is_observed' => false];

    $d = new DateTime("{$year}-11-11");
    $obs = getObservedDate($d);
    $holidays[] = ['name' => 'Veterans Day', 'date' => $obs['date']->format('Y-m-d'), 'is_observed' => $obs['is_observed']];

    $d = new DateTime("fourth thursday of november {$year}");
    $holidays[] = ['name' => 'Thanksgiving', 'date' => $d->format('Y-m-d'), 'is_observed' => false];

    $d = new DateTime("{$year}-12-25");
    $obs = getObservedDate($d);
    $holidays[] = ['name' => 'Christmas Day', 'date' => $obs['date']->format('Y-m-d'), 'is_observed' => $obs['is_observed']];

    return $holidays;
}

try {
    if ($method === 'GET') {
        requireAuth($conn);

        if (isset($_GET['check_year'])) {
            $year = (int)$_GET['check_year'];
            $stmt = $conn->prepare("SELECT COUNT(*) FROM holidays WHERE year = :year");
            $stmt->execute([':year' => $year]);
            wtJsonResponse(['status' => 'success', 'count' => (int)$stmt->fetchColumn()]);
        }

        $query = "SELECT id, name, holiday_date, year, is_observed, created_at FROM holidays";
        $params = [];
        if (isset($_GET['year']) && $_GET['year'] !== '') {
            $query .= " WHERE year = :year";
            $params[':year'] = (int)$_GET['year'];
        }
        $query .= " ORDER BY holiday_date ASC";

        $stmt = $conn->prepare($query);
        $stmt->execute($params);
        wtJsonResponse(['status' => 'success', 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($method === 'POST') {
        $admin = requireAdmin($conn);
        $action = (string)($data->action ?? '');

        if ($action === 'seed') {
            $year = (int)($data->year ?? date('Y'));
            if ($year < 2000 || $year > 2100) {
                wtJsonResponse(['status' => 'error', 'message' => 'Invalid year.'], 400);
            }

            $holidays = generateUSHolidays($year);
            $inserted = 0;
            $updated = 0;
            $skipped = 0;

            $checkStmt = $conn->prepare("SELECT id, holiday_date, is_observed FROM holidays WHERE name = :name AND year = :year LIMIT 1");
            $insStmt = $conn->prepare("INSERT INTO holidays (name, holiday_date, year, is_observed) VALUES (:name, :holiday_date, :year, :is_observed)");
            $updStmt = $conn->prepare("UPDATE holidays SET holiday_date = :holiday_date, is_observed = :is_observed WHERE id = :id");

            $conn->beginTransaction();
            foreach ($holidays as $h) {
                $checkStmt->execute([':name' => $h['name'], ':year' => $year]);
                $existing = $checkStmt->fetch(PDO::FETCH_ASSOC);
                $obsFlag = $h['is_observed'] ? 1 : 0;

                if (!$existing) {
                    $insStmt->execute([
                        ':name' => $h['name'],
                        ':holiday_date' => $h['date'],
                        ':year' => $year,
                        ':is_observed' => $obsFlag,
                    ]);
                    $inserted++;
                } elseif ($existing['holiday_date'] !== $h['date'] || (int)$existing['is_observed'] !== $obsFlag) {
                    $updStmt->execute([
                        ':holiday_date' => $h['date'],
                        ':is_observed' => $obsFlag,
                        ':id' => (int)$existing['id'],
                    ]);
                    $updated++;
                } else {
                    $skipped++;
                }
            }
            $conn->commit();

            logAction($conn, $admin['id'], 'SEED_HOLIDAYS', "Admin seeded US holidays for {$year} (inserted: {$inserted}, updated: {$updated}, skipped: {$skipped}).");
            wtJsonResponse([
                'status' => 'success',
                'message' => "Seeded {$inserted} new holidays for {$year} ({$updated} updated, {$skipped} unchanged).",
                'inserted' => $inserted,
                'updated' => $updated,
                'skipped' => $skipped,
            ]);
        }

        $name = trim((string)($data->name ?? ''));
        $holiday_date = trim((string)($data->holiday_date ?? ''));
        if ($name === '' || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $holiday_date)) {
            wtJsonResponse(['status' => 'error', 'message' => 'Valid holiday name and date (YYYY-MM-DD) are required.'], 400);
        }

        $year = (int)substr($holiday_date, 0, 4);
        $stmt = $conn->prepare("INSERT INTO holidays (name, holiday_date, year, is_observed) VALUES (:name, :holiday_date, :year, 0)");
        $stmt->execute([':name' => $name, ':holiday_date' => $holiday_date, ':year' => $year]);

        logAction($conn, $admin['id'], 'CREATE_HOLIDAY', "Admin added holiday '{$name}' on {$holiday_date}.");
        wtJsonResponse(['status' => 'success', 'message' => "Holiday '{$name}' added successfully."], 201);
    }

    if ($method === 'PUT') {
        $admin = requireAdmin($conn);
        $id = (int)($data->id ?? 0);
        $name = trim((string)($data->name ?? ''));
        $holiday_date = trim((string)($data->holiday_date ?? ''));
        if ($id <= 0 || $name === '' || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $holiday_date)) {
            wtJsonResponse(['status' => 'error', 'message' => 'ID, name, and valid date (YYYY-MM-DD) are required.'], 400);
        }

        $year = (int)substr($holiday_date, 0, 4);
        $stmt = $conn->prepare("UPDATE holidays SET name = :name, holiday_date = :holiday_date, year = :year WHERE id = :id");
        $stmt->execute([':name' => $name, ':holiday_date' => $holiday_date, ':year' => $year, ':id' => $id]);

        logAction($conn, $admin['id'], 'UPDATE_HOLIDAY', "Admin updated holiday ID {$id} to '{$name}' ({$holiday_date}).");
        wtJsonResponse(['status' => 'success', 'message' => 'Holiday updated successfully.']);
    }

    if ($method === 'DELETE') {
        $admin = requireAdmin($conn);
        $id = isset($_GET['id']) ? (int)$_GET['id'] : (is_object($data) && isset($data->id) ? (int)$data->id : 0);
        if ($id <= 0) {
            wtJsonResponse(['status' => 'error', 'message' => 'Holiday ID is required.'], 400);
        }

        $stmt = $conn->prepare("DELETE FROM holidays WHERE id = :id");
        $stmt->execute([':id' => $id]);

        logAction($conn, $admin['id'], 'DELETE_HOLIDAY', "Admin deleted holiday ID {$id}.");
        wtJsonResponse(['status' => 'success', 'message' => 'Holiday deleted successfully.']);
    }
} catch (Throwable $e) {
    if (isset($conn) && $conn instanceof PDO && $conn->inTransaction()) {
        $conn->rollBack();
    }
    wtServerError($e, 'Could not process holiday request.');
}
