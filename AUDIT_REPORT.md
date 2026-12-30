# WorkTrack DTR System — Security, QA & Production-Readiness Audit Report

**Audit Date:** 2026-12-23  
**Scope:** `c:\xampp\htdocs\DTR` (PHP backend, React/Vite frontend, MySQL/MariaDB schema dump, Apache `.htaccess`, Hostinger deployment layout)  
**Mode:** Read-only static audit + non-destructive local tooling checks (`php -l`, `oxlint`, `vite build` to scratch dir, `npm audit --omit=dev`). No project source files were modified, and no production systems or real databases were accessed.

---

## 1. Verdict

**VERDICT: `NOT READY`**

This application is **not safe to deploy or keep exposed to the internet in its current state**. Under the audit verdict rules, any confirmed Critical or High finding mandates `NOT READY`. This codebase contains **multiple confirmed Critical vulnerabilities** that permit complete, unauthenticated compromise of the application, its database, its server, its corporate email accounts, and employee PII/government ID documents:

1. **Zero server-side authentication or authorization** across every backend API endpoint (`auth.php` issues an unsigned base64-encoded JSON string, and no endpoint reads or validates a session/token).
2. **Unrestricted file upload leading to potential Remote Code Execution (RCE)** in `government_ids.php`, `profile.php`, and `employees.php`, with uploads saved directly inside the public webroot without execution-blocking `.htaccess`.
3. **Hardcoded production database credentials** (`database.php`) and **three hardcoded Google Workspace SMTP App Passwords** (`email_helper.php`) committed to Git, paired with an unauthenticated open email relay (`mailer.php`).
4. **Live production SQL dump, `.git/` directory, debug/maintenance scripts, and uploaded government ID documents** directly exposed in the public webroot with no `.htaccess` deny rules.
5. **Broken password handling & credential leakage**: `auth.php` returns the user's `password_hash` in the login response; `Login.jsx` stores the user's plaintext password (base64-encoded) in `localStorage`; `EmployeeManagement.jsx` writes an admin's newly entered plaintext password into `localStorage`.
6. **Production integrity, crash bugs & stale deployment**: `AdminDtrPage.jsx` throws a `ReferenceError` on weekly punch-record PDF exports; `ProfilePage.jsx` violates React's Rules of Hooks; root `index.html` serves a stale bundle with 92 leftover build files in `assets/`; runtime `ALTER TABLE`/`CREATE TABLE` DDL executes on API requests; `npm audit --omit=dev` reports 5 High and 1 Moderate dependency advisories; and backups/tested restore procedures are completely absent from the repository.

---

## 2. Findings Count by Severity

| Severity | Confirmed | Suspected | Total |
|---|---:|---:|---:|
| **Critical** | 9 | 0 | **9** |
| **High** | 11 | 1 | **12** |
| **Medium** | 12 | 2 | **14** |
| **Low** | 7 | 1 | **8** |
| **Total** | **39** | **4** | **43** |

*(Note: Dependency advisories from `npm audit --omit=dev` are grouped under SEC-16 with individual package/GHSA breakdowns rather than inflating the count.)*

---

## 3. Detailed Findings

### Critical Findings

#### SEC-01 — Complete Absence of Server-Side Authentication & Unsigned Forged Tokens
- **Severity:** Critical
- **Status:** `CONFIRMED`
- **Location:** [auth.php](file:///c:/xampp/htdocs/DTR/backend/api/auth.php#L26-L36), and every file in `backend/api/*.php`
- **Evidence:**
  ```php
  // backend/api/auth.php:26-32
  // Simple token simulation for demo purposes
  $token = base64_encode(json_encode([
      "id" => $row['id'], 
      "role" => $row['role'],
      "full_name" => $row['full_name'],
      "hourly_rate" => $row['hourly_rate']
  ]));
  ```
  None of the backend endpoints (`employees.php`, `dtr.php`, `leaves.php`, `calendar.php`, `government_ids.php`, `profile.php`, `chat.php`, `notifications.php`, `logs.php`, `holidays.php`, `mailer.php`, `sent_emails.php`, `announcements.php`, `cron_absences.php`) read, parse, or validate the `Authorization` header, cookies, or PHP sessions.
- **Impact:** Any unauthenticated internet user can call any endpoint directly to dump all employee PII, alter payroll/attendance records, read private chats, read government ID records, send corporate emails, reset any admin password, or delete all users.
- **Recommended Fix:** Implement proper server-side authentication using PHP sessions (`HttpOnly`, `Secure`, `SameSite=Lax` cookies, `session_regenerate_id(true)` on login) or signed, expiring JWTs (HS256/EdDSA with a strong secret from environment variables and revocation support). Enforce a shared `requireAuth()` middleware at the top of every protected endpoint and derive actor identity exclusively from the verified server session/token—never from request parameters (`user_id`, `admin_id`, `modifier_id`, `role`, `is_admin`).
- **How to Verify:** Send unauthenticated requests (no cookie/token) to every endpoint in Section 4; confirm HTTP `401 Unauthorized` is returned and no data is read or modified. Send a tampered/forged token; confirm `401`.

---

#### SEC-02 — Missing Server-Side Authorization (Broken Access Control / IDOR / Privilege Escalation)
- **Severity:** Critical
- **Status:** `CONFIRMED`
- **Location:**
  - [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php#L140-L388)
  - [profile.php](file:///c:/xampp/htdocs/DTR/backend/api/profile.php#L31-L148)
  - [announcements.php](file:///c:/xampp/htdocs/DTR/backend/api/announcements.php#L341-L357)
  - [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php#L140-L150), [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php#L784-L806)
  - [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php#L533-L799)
  - [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php#L84-L488)
  - [government_ids.php](file:///c:/xampp/htdocs/DTR/backend/api/government_ids.php#L18-L160)
  - [chat.php](file:///c:/xampp/htdocs/DTR/backend/api/chat.php#L15-L203)
  - [logs.php](file:///c:/xampp/htdocs/DTR/backend/api/logs.php#L7-L115)
  - [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php#L114-L358)
  - [holidays.php](file:///c:/xampp/htdocs/DTR/backend/api/holidays.php#L120-L237)
  - [notifications.php](file:///c:/xampp/htdocs/DTR/backend/api/notifications.php#L9-L75)
- **Evidence:**
  ```php
  // backend/api/announcements.php:341-348
  function requireAdminUser(PDO $conn, int $userId): array {
      $actor = fetchUserRecord($conn, $userId);
      if (!$actor || strtolower((string)$actor['role']) !== 'admin') {
          http_response_code(403);
          ...
  ```
  ```php
  // backend/api/calendar.php:784-786
  $is_admin = isset($_GET['is_admin']) && $_GET['is_admin'] === 'true' || ...;
  if (!$is_admin && $action !== 'permanent_delete') {
  ```
  ```php
  // backend/api/profile.php:32-36, 61-65
  $id = $_POST['id'] ?? null;
  ...
  if (!empty($password)) {
      $password_hash = password_hash($password, PASSWORD_BCRYPT);
  ```
  In addition, `employees.php` allows anyone to set `role: "admin"` on create or update; `dtr.php` `get_records` returns **all employees' attendance** when `user_id` is omitted; `calendar.php` trusts client-sent `is_admin_assigning` to auto-approve shifts/leaves; `calendar.php` `DELETE` bypasses ownership checks whenever `action=permanent_delete`; `announcements.php` trusts client-supplied `user_id`; `government_ids.php` allows reading/deleting any user's IDs by changing `user_id`/`id`; `chat.php` allows reading/editing/deleting any user's private messages by changing `user_id`/`sender_id`.
- **Impact:** Complete privilege escalation, account takeover of any admin via password overwrite, unauthorized access to every employee's salary/attendance/chat/government ID records, and arbitrary data destruction.
- **Recommended Fix:** Enforce centralized role-based access control (`requireRole('admin')`) and ownership checks (`$targetUserId === $authUser['id'] || $authUser['role'] === 'admin'`) on every action using the authenticated session user. Remove all trust in client-supplied `role`, `is_admin`, `is_admin_assigning`, `admin_id`, `modifier_id`, and `user_id` for authorization decisions.
- **How to Verify:** Test each endpoint with (a) no auth, (b) a standard `user` session targeting another user's ID and admin-only actions, and (c) an `admin` session. Confirm `401`/`403` for unauthorized actions.

---

#### SEC-03 — Unrestricted File Upload Leading to Remote Code Execution (RCE)
- **Severity:** Critical
- **Status:** `CONFIRMED`
- **Location:**
  - [government_ids.php](file:///c:/xampp/htdocs/DTR/backend/api/government_ids.php#L61-L82)
  - [profile.php](file:///c:/xampp/htdocs/DTR/backend/api/profile.php#L9-L29)
  - [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php#L84-L121)
- **Evidence:**
  ```php
  // backend/api/government_ids.php:61-69
  // Validate file type
  $allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf'];
  if (!in_array($file['type'], $allowedTypes)) {
      respond('error', 'Invalid file type. Only JPG, PNG, GIF, and PDF are allowed.');
  }
  $extension = pathinfo($file['name'], PATHINFO_EXTENSION);
  $filename = uniqid('govid_') . '_' . time() . '.' . $extension;
  ```
  ```php
  // backend/api/profile.php:17-24 (identical flaw in employees.php:92-99)
  $file_extension = strtolower(pathinfo($file["name"], PATHINFO_EXTENSION));
  // Check if it's an image
  $check = getimagesize($file["tmp_name"]);
  if($check !== false) {
      $new_filename = uniqid() . '.' . $file_extension;
      $target_file = $target_dir . $new_filename;
      if (move_uploaded_file($file["tmp_name"], $target_file)) {
  ```
  Neither `img/profiles/`, `img/gov_ids/`, `backend/uploads/gov_ids/`, nor `backend/uploads/announcements/` has an `.htaccess` disabling PHP execution. Furthermore, `government_ids.php` trusts the attacker-controlled `$_FILES['file']['type']` header with **no extension allowlist** and **no content validation**, while `profile.php` and `employees.php` rely solely on `getimagesize()` (which polyglot files can satisfy) with **no extension allowlist**. `employees.php` `uploadGovIdFile()` checks only the extension string (no `finfo`/content check) and omits file-size limits across all three endpoints.
- **Impact:** Arbitrary server-side PHP execution (full host compromise) via uploading a `.php` file directly into the webroot (`img/gov_ids/` or `img/profiles/`), plus disk exhaustion via unbounded file sizes.
- **Recommended Fix:**
  1. Enforce a strict server-side extension allowlist (`['jpg', 'jpeg', 'png', 'gif', 'webp']` or `['pdf']`) AND verify real file content via `finfo(FILEINFO_MIME_TYPE)` (plus re-encoding uploaded images via GD/Imagick when possible).
  2. Enforce maximum file size checks (e.g., 5 MB).
  3. Generate random filenames using `bin2hex(random_bytes(16))` with a server-mapped extension derived from the validated MIME type—never from the client filename.
  4. Store private files (especially government IDs) **outside the public webroot** and serve them through an authenticated PHP download proxy with `Content-Disposition`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`.
  5. Place a script-blocking `.htaccess` inside every writable upload directory as defense-in-depth.
- **How to Verify:** Attempt uploading benign test files with mismatched MIME headers, disallowed extensions (e.g., `.php`, `.phtml`, `.svg`, `.html`), double extensions, and oversized payloads; confirm all are rejected server-side with `400`/`415`. Verify direct script execution in upload dirs is denied (`403`).

---

#### SEC-04 — Hardcoded Production Database Credentials & Fallback Switch
- **Severity:** Critical
- **Status:** `CONFIRMED`
- **Location:** [database.php](file:///c:/xampp/htdocs/DTR/backend/config/database.php#L14-L32)
- **Evidence:**
  ```php
  // backend/config/database.php:14-31 (password masked)
  if ($is_hostinger) {
      $host = "localhost";
      $username = "u416162286_ems_db";
      $password = "iM**********26";
  } else {
      $host = "localhost";
      $username = "root";
      $password = "";
  }
  ...
  } catch (PDOException $first_ex) {
      $alt_user = ($username === 'root') ? "u416162286_ems_db" : "root";
      $alt_pass = ($username === 'root') ? "iM**********26" : "";
  ```
  Verified via `git ls-files`: `backend/config/database.php` is tracked in Git.
- **Impact:** Anyone with repo access, backup access, or source disclosure gains full production MySQL credentials. The fallback also tries passwordless `root` in production if primary credentials fail.
- **Recommended Fix:** Rotate the production database password immediately. Move all credentials to environment variables or a config file stored **outside the webroot** (excluded via `.gitignore`). Remove the credential-switching fallback entirely.
- **How to Verify:** Confirm no passwords appear in current files or Git history (after rewrite/rotation); confirm the app loads DB credentials strictly from environment/outside-webroot config and fails closed on misconfiguration.

---

#### SEC-05 — Three Hardcoded Google Workspace SMTP App Passwords + Unauthenticated Open Relay
- **Severity:** Critical
- **Status:** `CONFIRMED`
- **Location:** [email_helper.php](file:///c:/xampp/htdocs/DTR/backend/api/email_helper.php#L20-L40), [mailer.php](file:///c:/xampp/htdocs/DTR/backend/api/mailer.php#L19-L68)
- **Evidence:**
  ```php
  // backend/api/email_helper.php:20-39 (passwords masked)
  return [
      'seth.itcreative@impactproph.com' => [
          'password' => '**** **** **** ****',
          'host'     => 'smtp.gmail.com',
          'port'     => 465,
          'secure'   => PHPMailer::ENCRYPTION_SMTPS,
      ],
      'aly@corerxreturns.com' => [
          'password' => '**** **** **** ****', ...
      ],
      'finance@corerxreturns.com' => [
          'password' => '**** **** **** ****', ...
      ],
  ```
  Verified via `git ls-files`: `backend/api/email_helper.php` is tracked in Git. `mailer.php` exposes `POST /api/mailer.php` with **no authentication** and sends emails from any of those three corporate accounts to arbitrary recipients with attachments, and `GET /api/mailer.php` discloses the valid sender email list.
- **Impact:** Compromise of three corporate Google Workspace accounts (full SMTP sending/impersonation, phishing, spam blacklisting, financial fraud via `finance@corerxreturns.com`) by anyone with repo access or access to the live `/api/mailer.php` endpoint.
- **Recommended Fix:** **Immediately revoke and regenerate** all three Google App Passwords in Google Account security settings. Move SMTP credentials into environment variables outside the webroot. Restrict `mailer.php` to authenticated admins only, add rate limiting, validate recipient counts, and purge secrets from Git history.
- **How to Verify:** Confirm old App Passwords are rejected by Google SMTP. Confirm unauthenticated `GET`/`POST` to `/api/mailer.php` returns `401`, and standard `user` role receives `403`.

---

#### SEC-06 — Production Database Dump Exposed in Public Webroot and Tracked in Git
- **Severity:** Critical
- **Status:** `CONFIRMED`
- **Location:** [u416162286_ems_db (1).sql](file:///c:/xampp/htdocs/DTR/u416162286_ems_db%20%281%29.sql) (129,705 bytes), [.htaccess](file:///c:/xampp/htdocs/DTR/.htaccess#L1-L15)
- **Evidence:**
  Header confirms a real export (`Server version: 11.8.9-MariaDB-log`, `Generation Time: Sep 22, 2026 at 03:41 PM`) containing `INSERT INTO` rows for `users` (including `password_hash`, emails, phones, addresses, ID numbers), `chat_messages`, `system_logs` (IP addresses, user agents, activity), `leave_requests`, `attendance`, `events`, and `notifications`.
  Root `.htaccess` lines 6–8 serve existing files directly (`RewriteCond %{REQUEST_FILENAME} -f`), with **no deny rule** for `.sql` files. `git ls-files` confirms it is tracked in Git.
- **Impact:** Unauthenticated download of the entire database (employee PII, bcrypt password hashes for offline cracking, private internal chats, audit logs, attendance history).
- **Recommended Fix:** Immediately delete `u416162286_ems_db (1).sql` from the webroot and Git history (`git filter-repo`), add `*.sql` to a root `.gitignore`, block `.sql`/`.bak`/`.log`/`.env` in `.htaccess`, and consider resetting/rotating user passwords if this file was ever publicly deployed.
- **How to Verify:** Request `/u416162286_ems_db%20(1).sql` (and a dummy `.sql` file on staging); confirm `403`/`404`. Confirm `git log --all -- '*.sql'` returns empty after history cleanup.

---

#### SEC-07 — `.git/` Directory Exposed in Webroot Without `.htaccess` Protection
- **Severity:** Critical
- **Status:** `CONFIRMED`
- **Location:** `c:\xampp\htdocs\DTR\.git\`, [.htaccess](file:///c:/xampp/htdocs/DTR/.htaccess#L1-L15)
- **Evidence:**
  A full `.git` directory exists in the webroot alongside `index.html`. `.htaccess` contains no rule blocking dotfiles or `.git`.
- **Impact:** If deployed the same way to Hostinger, attackers can reconstruct the entire repository source code, commit history, hardcoded DB/SMTP secrets, and SQL dumps via `/.git/HEAD`, `/.git/config`, and `/.git/objects/`.
- **Recommended Fix:** Never deploy `.git/` into `public_html`. Add a hard deny rule in `.htaccess` (`RedirectMatch 404 /\..*` or `RewriteRule (^|/)\. - [F,L]`, allowing `.well-known` only if needed for SSL challenges).
- **How to Verify:** Request `/.git/HEAD` and `/.git/config` on staging; confirm `403` or `404`.

---

#### SEC-08 — Sensitive Government ID Uploads Publicly Accessible in Webroot
- **Severity:** Critical
- **Status:** `CONFIRMED`
- **Location:** `img/gov_ids/` (`govid_6a91cd6d9d874_1787940205.png`, `govid_6ab17b5b66fb4_1790016347.png`), `backend/uploads/gov_ids/` (`govid_6a88718359ddf_1787326851.jpg`, `govid_6a889e69677b4_1787338345.png`), `frontend/img/gov_ids/`, [ProfilePage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Profile/ProfilePage.jsx#L473-L492)
- **Evidence:**
  Government ID files are stored in public webroot folders with no `.htaccess` access control (and are also committed to Git per `git ls-files`). `ProfilePage.jsx` only applies CSS `filter: 'blur(5px)'` visually over the direct public file URL, while linking directly to the unblurred file.
- **Impact:** Permanent exposure of employee government-issued ID documents (identity theft / legal & privacy compliance breach).
- **Recommended Fix:** Move all government ID files outside the public webroot immediately, remove them from Git history, block direct HTTP access to `backend/uploads/`, and serve IDs strictly through an authenticated endpoint that checks owner-or-admin permissions.
- **How to Verify:** Confirm direct URLs to `/img/gov_ids/...` and `/backend/uploads/gov_ids/...` return `403`/`404` and authorized downloads only succeed with a valid owner/admin session.

---

#### SEC-09 — Unauthenticated Debug, Schema-Migration, and Destructive Utility Scripts in Webroot
- **Severity:** Critical
- **Status:** `CONFIRMED`
- **Location:**
  - [fix_absent.php](file:///c:/xampp/htdocs/DTR/backend/api/fix_absent.php#L1-L20) (unauthenticated `DELETE FROM attendance`)
  - [check_db_ids.php](file:///c:/xampp/htdocs/DTR/backend/api/check_db_ids.php#L1-L5) (unauthenticated dump of `government_ids` records!)
  - [check_db.php](file:///c:/xampp/htdocs/DTR/backend/api/check_db.php#L1-L5) (unauthenticated `DESCRIBE chat_messages`)
  - [setup_chat.php](file:///c:/xampp/htdocs/DTR/backend/api/setup_chat.php#L1-L19) (unauthenticated DDL)
  - [test_db.php](file:///c:/xampp/htdocs/DTR/backend/api/test_db.php#L1-L15) (unauthenticated `ALTER TABLE`)
  - [update_db.php](file:///c:/xampp/htdocs/DTR/backend/update_db.php#L1-L9) (unauthenticated `ALTER TABLE`)
  - [test_dir.php](file:///c:/xampp/htdocs/DTR/test_dir.php#L1-L3) (path disclosure)
  - [cron_absences.php](file:///c:/xampp/htdocs/DTR/backend/api/cron_absences.php#L1-L80) (unauthenticated HTTP trigger accepting arbitrary `?date=`)
  - `=`, `patch_dtr.js`, `scratch/*.py` (stray CLI error output and dev scripts in webroot)
- **Evidence:**
  ```php
  // backend/api/check_db_ids.php:3-4
  $stmt = $conn->query("SELECT * FROM government_ids ORDER BY uploaded_at DESC LIMIT 5");
  print_r($stmt->fetchAll(PDO::FETCH_ASSOC));
  ```
  ```php
  // backend/api/fix_absent.php:5-19
  $deleteQuery = "DELETE FROM attendance WHERE status = 'Absent' AND NOT EXISTS (...)";
  $stmt->execute();
  ```
- **Impact:** Unauthenticated data deletion (`fix_absent.php`), government ID record disclosure (`check_db_ids.php`), server filesystem path disclosure (`test_dir.php`), and unauthorized absence generation for arbitrary dates (`cron_absences.php`).
- **Recommended Fix:** Delete all debug, one-off patch, and `scratch/` files from the repo and server. Move `cron_absences.php` outside the webroot and restrict execution to CLI (`if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }`), or protect with a secret CLI/cron token verified via `hash_equals()`.
- **How to Verify:** Request each removed path on staging; confirm `404`. Verify `cron_absences.php` cannot be executed over HTTP.

---

### High Findings

#### SEC-10 — Password Hash Returned by Login API & Plaintext Passwords Stored in `localStorage`
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:**
  - [auth.php](file:///c:/xampp/htdocs/DTR/backend/api/auth.php#L13-L38)
  - [Login.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Login/Login.jsx#L10-L57)
  - [EmployeeManagement.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Employees/EmployeeManagement.jsx#L351-L361)
- **Evidence:**
  - `auth.php:13` executes `SELECT * FROM users` and line 38 returns `"user" => $row`, exposing `password_hash` (and other internal columns) to the client, which `Login.jsx:51` writes into `localStorage.user`.
  - `Login.jsx:55`: `localStorage.setItem('rememberedPassword', btoa(password));` stores the user's plaintext password (base64 is encoding, not encryption) persistently across logouts.
  - `EmployeeManagement.jsx:352-356`: `const updatedUser = { ...user, ...formData, ... }` copies `formData.password` in plaintext into `localStorage.user` whenever an admin edits their own account with a new password.
- **Impact:** Any XSS, browser extension, shared computer, or local inspection immediately steals plaintext credentials and bcrypt hashes.
- **Recommended Fix:** Use an explicit safe column allowlist in `auth.php` (never include `password_hash`). Remove `rememberedPassword` completely (rely on browser password managers and server-side secure session duration). Never spread `formData` containing `password` into `localStorage.user`.
- **How to Verify:** Log in and inspect the network response from `auth.php` and `localStorage`; verify neither `password_hash` nor plaintext passwords appear anywhere.

---

#### SEC-11 — Cross-Site Request Forgery (CSRF) & State-Changing `GET` Endpoint
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php#L755-L772), [AdminDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/AdminDtrPage.jsx#L771), [DtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/DtrPage.jsx#L473), [FixedDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/FixedDtrPage.jsx#L443), and all mutating PHP endpoints
- **Evidence:**
  ```js
  // AdminDtrPage.jsx:771
  const res = await axios.get(`${API_BASE}/dtr.php?action=delete_record&record_id=${recordId}&modifier_id=${user.id}`);
  ```
  `dtr.php` reads `$action` from `$_GET['action']` without checking `$_SERVER['REQUEST_METHOD']`, so **every** action (clock-in, edit, delete, save overtime) can be invoked via a `GET` request. No endpoint implements CSRF tokens or checks `Origin`/`Referer`.
- **Impact:** Once cookie/session auth is added, attackers could trigger record deletion or time/payroll modification simply via an image/link/cross-origin form submission from another website.
- **Recommended Fix:** Enforce strict HTTP methods (`GET` read-only; `POST`/`PUT`/`DELETE` for mutations). Implement CSRF tokens (synchronizer token pattern in session + custom request header, plus `SameSite=Lax` cookies). Move `delete_record` to `DELETE` or `POST`.
- **How to Verify:** Send `GET` to `dtr.php?action=delete_record&record_id=1`; confirm `405 Method Not Allowed`. Send mutating requests without a valid CSRF token; confirm `403`.

---

#### SEC-12 — Overly Permissive CORS Policy (`Access-Control-Allow-Origin: *`)
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [cors.php](file:///c:/xampp/htdocs/DTR/backend/config/cors.php#L3-L5)
- **Evidence:**
  ```php
  header("Access-Control-Allow-Origin: *");
  header("Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS");
  header("Access-Control-Allow-Headers: Content-Type, Access-Control-Allow-Headers, Authorization, X-Requested-With");
  ```
- **Impact:** Any malicious origin in a user's browser can issue cross-origin API requests and read responses (combined with missing auth, full cross-origin data exfiltration). Also incompatible with `Access-Control-Allow-Credentials: true` when switching to cookie sessions.
- **Recommended Fix:** Replace `*` with an explicit origin allowlist loaded from environment config (e.g., `https://impactprophcrm.com` in prod, `http://localhost:5173` in dev). Return `Vary: Origin`.
- **How to Verify:** Send an `OPTIONS`/API request with `Origin: https://evil.example`; confirm no matching `Access-Control-Allow-Origin` header is returned.

---

#### SEC-13 — HTML Injection / Stored XSS in Email Bodies and Archived HTML Downloads
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [email_helper.php](file:///c:/xampp/htdocs/DTR/backend/api/email_helper.php#L733-L735), [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php#L84-L86), [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php#L171-L179), [mailer.php](file:///c:/xampp/htdocs/DTR/backend/api/mailer.php#L35-L45)
- **Evidence:**
  ```php
  // backend/api/email_helper.php:733-734
  $allowedTags = '<br><b><i><u><strong><em><div><p><span><ul><li><ol><a>';
  $messageHtml = strip_tags($message, $allowedTags);
  ```
  PHP's `strip_tags()` **does not strip HTML attributes**, so event handlers and `javascript:` links inside allowed tags survive verbatim into outbound emails and archived HTML. `sent_emails.php` also serves `type=html` with `Content-Type: text/html; charset=UTF-8` (and `type=attachment` with `inline=1` and MIME fallback via `mime_content_type()`), without a restrictive CSP sandbox header. *(Mitigated partially in React modal preview via `<iframe sandbox="" srcDoc={...} />`.)*
- **Impact:** Stored XSS if archived `.html` or uploaded HTML/SVG attachments are opened directly on the app's origin, plus malicious HTML/phishing injection in corporate emails.
- **Recommended Fix:** Sanitize rich HTML server-side with an allowlist-based HTML sanitizer (e.g., HTML Purifier) restricting both tags and safe attributes (`href` scheme `http`/`https`/`mailto` only). Always serve downloaded `.html` archives and attachments as `Content-Disposition: attachment` with `Content-Security-Policy: sandbox;` and `X-Content-Type-Options: nosniff`.
- **How to Verify:** Submit benign test markup containing disallowed attributes on an `<a>` or `<p>` tag; confirm attributes/handlers are stripped in both outbound email and archive response.

---

#### SEC-14 — No Rate Limiting, Account Lockout, or Login Security Controls + User Enumeration
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [auth.php](file:///c:/xampp/htdocs/DTR/backend/api/auth.php#L10-L43)
- **Evidence:**
  - Zero failed-login tracking, throttling, CAPTCHA, or temporary lockout.
  - Distinct error messages: `"Invalid password."` (line 40) vs. `"User not found."` (line 43) allow username/email enumeration.
  - Failed login attempts are not audit-logged.
  - No password strength/length validation in `profile.php` or `employees.php` (even empty password allowed when creating users in `employees.php:271`).
  - No self-service password reset flow (users see "Please contact IT Support").
- **Impact:** Online brute-force/credential stuffing attacks against user and admin accounts, silent enumeration of valid accounts, weak/empty passwords permitted.
- **Recommended Fix:** Return a generic `"Invalid credentials."` message for both unknown user and wrong password. Add IP + account-based rate limiting / exponential backoff, audit-log failed logins, enforce minimum password length (10–12+ chars) and non-empty requirement on creation.
- **How to Verify:** Submit repeated failed logins; confirm HTTP `429 Too Many Requests` / lockout triggers and failed attempts appear in `system_logs`. Confirm unknown user and bad password return identical responses.

---

#### SEC-15 — Raw Exception / Database Error Leakage & Missing Security Headers
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:**
  - [database.php](file:///c:/xampp/htdocs/DTR/backend/config/database.php#L148-L152)
  - [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php#L384), [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php#L807), [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php#L156), [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php#L276), [government_ids.php](file:///c:/xampp/htdocs/DTR/backend/api/government_ids.php#L112), [profile.php](file:///c:/xampp/htdocs/DTR/backend/api/profile.php#L90), [holidays.php](file:///c:/xampp/htdocs/DTR/backend/api/holidays.php#L186), [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php#L364), [announcements.php](file:///c:/xampp/htdocs/DTR/backend/api/announcements.php#L951), [cron_absences.php](file:///c:/xampp/htdocs/DTR/backend/api/cron_absences.php#L78), [notifications.php](file:///c:/xampp/htdocs/DTR/backend/api/notifications.php#L52)
  - [.htaccess](file:///c:/xampp/htdocs/DTR/.htaccess)
- **Evidence:**
  - Endpoints return raw `$e->getMessage()` directly in JSON responses.
  - No `ini_set('display_errors', '0')` or centralized error handler exists anywhere in `backend/`.
  - `.htaccess` omits HTTPS redirect and all security headers (`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Content-Security-Policy`, `Permissions-Policy`) and `Options -Indexes`.
- **Impact:** Leaks SQL schema details, table/column names, file paths, and internal stack info to attackers; leaves the frontend vulnerable to clickjacking, MIME-sniffing, and HTTP downgrade attacks.
- **Recommended Fix:** Create a shared `bootstrap.php` that disables `display_errors`, enables `log_errors` to a non-web-accessible log file, and registers an exception handler returning generic error messages with a correlation ID. Add HTTPS redirect, `Options -Indexes`, and standard security headers in `.htaccess`.
- **How to Verify:** Force a DB error on staging; verify client receives generic `500` JSON with no SQL details while server error log records the full exception. Inspect response headers with `curl -I` / browser DevTools.

---

#### SEC-16 — Known Vulnerable Production npm Dependencies (5 High, 1 Moderate)
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [package.json](file:///c:/xampp/htdocs/DTR/frontend/package.json#L12-L20), `frontend/package-lock.json`
- **Evidence:** Output of `npm.cmd audit --omit=dev`:
  - `axios@1.19.0` (High — multiple advisories: prototype pollution gadgets `GHSA-vh66-26gq-q6x8`, `GHSA-9fr6-4gfg-395g`, `GHSA-x97p-jq2g-jp4f`, `GHSA-m8m8-qj5v-23w3`, `GHSA-6746-99mh-37fc`; ReDoS `GHSA-c29m-xwm3-cm6r`, `GHSA-mghh-pgcx-3jjj`; SSRF redirect bypass `GHSA-r4gj-5m52-g5wh`; header injection `GHSA-j8rh-479h-cp32`, `GHSA-4hqw-qxg8-jxx2`, etc.)
  - `dompurify@3.4.13` (High — transitive via `jspdf@4.2.1`: multiple XSS/bypass advisories `GHSA-p98j-92pf-mc4p`, `GHSA-6688-9rhm-gjv2`, `GHSA-c6gr-qvv4-5v3f`, `GHSA-cg2g-xh64-v4q7`, `GHSA-mrv2-3pqr-j5jr`, `GHSA-qm7q-q8h9-jg8q`, `GHSA-hrxw-jjj6-2g2j`)
  - `es-toolkit@1.50.0` (High — transitive via `recharts@3.10.1`: `GHSA-mc5p-3gj7-h877`)
  - `follow-redirects@1.16.0` (High — transitive via `axios`: `GHSA-q3jh-wrc6-jgq8`, `GHSA-8r9p-f939-6h3c`, `GHSA-mrwp-f3q8-3g9p`)
  - `react-router@7.18.2` / `react-router-dom@7.18.2` (High — `GHSA-2rq8-3rm6-2w8f`, `GHSA-qhgm-jj2j-75wj`, `GHSA-mjj8-rxh9-q8f5`, `GHSA-7m2v-44vx-v55w`, `GHSA-x8j4-g9rr-8j87`, `GHSA-8wpx-2pj4-ggvx`)
  *(Note: Several advisories target Node/SSR code paths, reducing immediate browser-only exploitability, but `dompurify`, `axios`, and `react-router` fixes should still be applied.)*
- **Impact:** Supply-chain / known-vulnerability exposure in client-side bundles and tooling.
- **Recommended Fix:** Upgrade all affected packages to patched versions, review breaking changes, rebuild `frontend/dist/` and deploy cleanly, and re-run `npm audit --omit=dev`.
- **How to Verify:** Run `npm audit --omit=dev` and verify 0 High/Critical vulnerabilities remain.

---

#### BUG-01 — `ReferenceError: dateStr is not defined` Crashes Weekly Punch Record PDF Export
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [AdminDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/AdminDtrPage.jsx#L2130-L2140)
- **Evidence:**
  ```js
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dt = String(d.getDate()).padStart(2, '0');
  const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
  daysList.push({ dateStr, dayNum: d.getDate(), dayName }); // dateStr is undefined!
  ```
- **Impact:** Exporting **Report Salary - Attendance Punch** for a specific week (when `customDays` is not passed) throws an unhandled `ReferenceError` and fails.
- **Recommended Fix:** Define `` const dateStr = `${y}-${m}-${dt}`; `` before pushing to `daysList`.
- **How to Verify:** Open Attendance and Payroll Management, select `Report Salary - Attendance Punch` + `Specific Week`, and export PDF.

---

#### BUG-02 — React Rules of Hooks Violation in `ProfilePage.jsx` (Confirmed `oxlint` Error)
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [ProfilePage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Profile/ProfilePage.jsx#L88-L96), [ProfilePage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Profile/ProfilePage.jsx#L216-L227)
- **Evidence:** `oxlint` failed with **1 error**:
  `x react-hooks(rules-of-hooks): React Hook "useEffect" is called conditionally.`
  Line 88 has an early `if (!user) return (...)` before the `useEffect` at line 216.
- **Impact:** Violates React's hook ordering invariant; crashes React if `user` transitions between null and non-null across renders.
- **Recommended Fix:** Move the `useEffect` above the early `if (!user) return`.
- **How to Verify:** Re-run `npm run lint` in `frontend/` and confirm `0 errors`.

---

#### SEC-17 — Missing Client-Side Role Guards on Admin Routes
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [App.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/App.jsx#L26-L118), [SystemLogsPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/SystemLogs/SystemLogsPage.jsx), [ApprovalRequestsPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/ApprovalRequestsPage.jsx), [RecycleBinPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/RecycleBinPage.jsx), [ScheduleTrackerPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/ScheduleTrackerPage.jsx), [AdminDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/AdminDtrPage.jsx), [LeaveManagement.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Leaves/LeaveManagement.jsx)
- **Evidence:** `ProtectedRoute` in `App.jsx` only verifies `localStorage` `token` and `tokenExpiry`. Standard users can navigate directly to `/logs`, `/calendar/requests`, `/recycle-bin`, `/calendar/tracker`, `/leave-management`, and `/admin-dtr` and view/trigger admin UIs (only `EmployeeManagement.jsx` and `SentEmailsPage.jsx` render an access-denied message).
- **Impact:** Full exposure of admin screens (logs, other employees' leave/schedule/DTR data, recycle bin) to standard users.
- **Recommended Fix:** Add a `RoleProtectedRoute` wrapper enforcing `allowedRoles={['admin']}` in `App.jsx` (UX layer), strictly paired with server-side RBAC (SEC-02).
- **How to Verify:** Log in as a standard user and navigate directly to each admin URL; confirm redirect/403 screen AND verify APIs return `403`.

---

#### DATA-01 — Soft-Deleted Leaves & Events Not Filtered in Auto-Absence Logic + Hard Deletes Wipe History
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php#L425-L497), [cron_absences.php](file:///c:/xampp/htdocs/DTR/backend/api/cron_absences.php#L22-L44), [fix_absent.php](file:///c:/xampp/htdocs/DTR/backend/api/fix_absent.php#L5-L15), [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php#L325-L333), [u416162286_ems_db (1).sql](file:///c:/xampp/htdocs/DTR/u416162286_ems_db%20%281%29.sql#L1213-L1250)
- **Evidence:**
  - `dtr.php` `autoAbsentQuery` and `updateAbsentQuery` do **not** check `COALESCE(lr.is_deleted, 0) = 0` or `COALESCE(ev.is_deleted, 0) = 0` / `COALESCE(ev_sched.is_deleted, 0) = 0`.
  - `cron_absences.php` and `fix_absent.php` also omit `is_deleted = 0` checks.
  - `employees.php` `DELETE` executes a hard `DELETE FROM users WHERE id = :id`, and the SQL schema defines `ON DELETE CASCADE` on `attendance`, `events`, `government_ids`, `leave_balances`, `leave_requests`, and `notifications`—permanently destroying payroll/attendance/audit history for any deleted employee.
- **Impact:** Employees with soft-deleted shifts get wrongly marked Absent; employees with soft-deleted leaves evade Absent marking; deleting a user destroys historical payroll and compliance records.
- **Recommended Fix:** Filter `COALESCE(is_deleted, 0) = 0` in every query on `events` and `leave_requests` (including reports, DTR auto-absent, and cron jobs). Switch user deletion to soft-delete (`is_active = 0` / `deleted_at`) and change FK constraints on historical records from `CASCADE` to `RESTRICT`.
- **How to Verify:** Soft-delete an approved leave and WS event; verify auto-absent logic ignores them. Attempt user deletion; verify historical attendance and leave rows remain intact.

---

#### DATA-02 — `localStorage`-Only Payroll Overrides & Fixed-Employee Earnings Calculation Bug
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [AdminDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/AdminDtrPage.jsx#L326-L378), [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php#L155-L215), [leave_credits.php](file:///c:/xampp/htdocs/DTR/backend/config/leave_credits.php#L261-L263), [EmployeeManagement.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Employees/EmployeeManagement.jsx#L316)
- **Evidence:**
  - `AdminDtrPage.jsx` persists manual `editedGrandTotals` **only in `localStorage`** (`dtr_edited_grand_totals`). Another admin, device, or cleared browser sees completely different payroll totals.
  - `dtr.php:156-160` (`fixed_in` and `pm_out`) and `leave_credits.php:261` store the **full `weekly_rate`** into a **single day's** `attendance.earnings` row (not `weekly_rate / 5`). Summing `attendance.earnings` (as `DtrDashboardPage.jsx` does for Payroll Run Rate!) multiplies Fixed employees' pay by ~5×!
  - `EmployeeManagement.jsx:316` hardcodes `data.append('ot_rate', '0')`, silently overwriting any configured `ot_rate` whenever an employee is edited.
- **Impact:** Incorrect payroll totals across dashboards, PDF reports, and admins; silent loss of `ot_rate`.
- **Recommended Fix:** Persist grand total overrides in a MySQL table with audit history. Standardize Fixed-employee daily earnings calculation (`weekly_rate / 5` or compute weekly pay separately without inflating daily `earnings`). Preserve `ot_rate` in `EmployeeManagement.jsx` (add UI field or stop sending `0`).
- **How to Verify:** Edit a Fixed employee's attendance/leave and compare `attendance.earnings` total across a 5-day week against `weekly_rate`. Edit an employee with non-zero `ot_rate` and confirm it is preserved.

---

#### OPS-01 — Root Production Deployment Is Out of Sync with `frontend/src/` & Polluted with 92 Stale Bundles
- **Severity:** High
- **Status:** `CONFIRMED`
- **Location:** [index.html](file:///c:/xampp/htdocs/DTR/index.html#L18-L19), [frontend/dist/index.html](file:///c:/xampp/htdocs/DTR/frontend/dist/index.html), `c:\xampp\htdocs\DTR\assets\` (92 files)
- **Evidence:**
  - Root `index.html` loads `/assets/index-BGW0FBVS.js` and `/assets/index-CkkOvuAA.css`.
  - `frontend/dist/index.html` (verified identical to a fresh `vite build` output in scratch) loads `/assets/index-cfl_o4DV.js` and `/assets/index-CrBUeone.css`.
  - Root `assets/` contains 92 accumulated old build files (`html2canvas-*.js`, `index-*.js`, `index.es-*.js`, `index-*.css`).
- **Impact:** Production serves an outdated frontend build that may not match current backend APIs (e.g., leave credit fixes), and exposes old JS/CSS versions indefinitely.
- **Recommended Fix:** Establish a repeatable build/deploy script that cleans `assets/` before copying fresh `frontend/dist/` contents into the deploy root.
- **How to Verify:** Confirm root `index.html` asset hashes match a fresh `vite build` and only one set of active hashed bundles exists in `assets/`.

---

### Medium Findings

#### SEC-18 — CSV Formula Injection in Exports
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [EmployeeManagement.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Employees/EmployeeManagement.jsx#L491-L520), [LeaveManagement.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Leaves/LeaveManagement.jsx#L466-L521), [LeaveTracker.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Leaves/LeaveTracker.jsx#L94-L120), [SummaryDetailModal.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/SummaryDetailModal.jsx#L175-L237)
- **Evidence:** User-supplied fields (`full_name`, `reason`, `address`, `admin_remarks`) are interpolated into CSV cells without neutralizing leading `=`, `+`, `-`, `@`, `\t`, or `\r`. Also `LeaveManagement.jsx:507` does not even escape quotes in `req.user_name` or `req.admin_remarks`, and `LeaveManagement.jsx:507` will crash if `req.reason` is `null` (`req.reason.replace(...)`).
- **Impact:** Spreadsheet formula execution when admins open exported CSVs in Excel/Calc; malformed CSV / runtime crash on null values.
- **Recommended Fix:** Create a shared `csvCell(value)` helper that handles `null`/`undefined`, doubles internal `"`, wraps in quotes, and prefixes dangerous leading characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with `'`.
- **How to Verify:** Export records containing leading `=`, `+`, quotes, commas, and `null` reason; confirm safe escaping and no crash.

---

#### SEC-19 — World-Writable Upload Directories (`0777`) & Missing `.htaccess` in Upload Subfolders
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [database.php](file:///c:/xampp/htdocs/DTR/backend/config/database.php#L139-L145), [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php#L89), [profile.php](file:///c:/xampp/htdocs/DTR/backend/api/profile.php#L15), [government_ids.php](file:///c:/xampp/htdocs/DTR/backend/api/government_ids.php#L78), [announcements.php](file:///c:/xampp/htdocs/DTR/backend/api/announcements.php#L142), [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php#L11), [email_helper.php](file:///c:/xampp/htdocs/DTR/backend/api/email_helper.php#L807)
- **Evidence:** All `mkdir(..., 0777, true)` calls create world-writable directories. Only `backend/uploads/sent_emails/.htaccess` exists; `backend/uploads/gov_ids/`, `backend/uploads/announcements/`, `img/gov_ids/`, and `img/profiles/` have no `.htaccess`.
- **Impact:** Broadens blast radius on shared hosting (Hostinger) and permits directory listing / script execution if a dangerous file lands in those folders.
- **Recommended Fix:** Use `0755` permissions and add `Options -Indexes` + script-blocking `.htaccess` inside every upload directory (or store private uploads outside webroot).
- **How to Verify:** Verify directory mode is `0755` and direct `.php` / directory listing requests return `403`.

---

#### SEC-20 — `mailer.php` Attachment Validation Trusts Client MIME Type & Leaves Temp/Unvalidated File Extensions
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [mailer.php](file:///c:/xampp/htdocs/DTR/backend/api/mailer.php#L33-L49), [email_helper.php](file:///c:/xampp/htdocs/DTR/backend/api/email_helper.php#L814-L824)
- **Evidence:** `mailer.php` validates only client-supplied `$_FILES['attachment']['type']` with no size cap and no extension check; `email_helper.php` appends the original sanitized filename extension to the saved file path.
- **Impact:** Arbitrary file types (e.g., HTML, SVG, executables) can be stored in `sent_emails/.../attachments/` and emailed out from corporate accounts. (Mitigated from PHP RCE on Apache by `backend/uploads/sent_emails/.htaccess`.)
- **Recommended Fix:** Validate real MIME via `finfo`, enforce extension allowlist and max file size (e.g., 10 MB), and map stored extensions server-side.
- **How to Verify:** Attempt uploading a disguised non-PDF/image file with forged MIME header and confirm rejection.

---

#### SEC-21 — Weak Audit Logging Integrity & Missing Audit Logs on Critical Events
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [logs.php](file:///c:/xampp/htdocs/DTR/backend/api/logs.php#L95-L111), [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php#L535), [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php#L266), [holidays.php](file:///c:/xampp/htdocs/DTR/backend/api/holidays.php), [chat.php](file:///c:/xampp/htdocs/DTR/backend/api/chat.php), [auth.php](file:///c:/xampp/htdocs/DTR/backend/api/auth.php)
- **Evidence:**
  - `POST /api/logs.php` lets any client inject forged audit log entries with arbitrary `user_id`, `action`, and `description`.
  - `dtr.php` defaults `modifier_id` to `1`, falsely attributing edits/deletes/overtime changes to user ID 1.
  - `employees.php:266` and `321` log `UPDATE_EMPLOYEE` / `CREATE_EMPLOYEE` under the **target employee's ID** instead of the acting admin.
  - `employees.php:331` logs `DELETE_EMPLOYEE` under the deleted employee's ID (which becomes `NULL` due to `ON DELETE SET NULL`!).
  - `holidays.php` (create/edit/delete/seed), `auth.php` (failed logins / logouts), `calendar.php` (`edit` leave / approve / reject), and `employees.php` (role/permission changes explicitly) lack dedicated or complete actor attribution.
- **Impact:** Audit trail cannot be relied upon for forensics, payroll disputes, or compliance.
- **Recommended Fix:** Remove public `POST /api/logs.php` (or restrict to whitelisted frontend events like PDF exports using the session user). Always log the **authenticated actor's ID** plus target entity ID and before/after values for create/update/delete/permission changes.
- **How to Verify:** Perform create/update/delete/role change actions as Admin #2 on Employee #5; confirm `system_logs.user_id` is `2`, not `1` or `5`.

---

#### DATA-03 — Runtime Self-Healing DDL (`ALTER TABLE` / `CREATE TABLE`) & Global `UPDATE` on Every Request
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [database.php](file:///c:/xampp/htdocs/DTR/backend/config/database.php#L41-L136), [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php#L6-L52), [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php#L8-L50), [chat.php](file:///c:/xampp/htdocs/DTR/backend/api/chat.php#L6-L9), [logs.php](file:///c:/xampp/htdocs/DTR/backend/api/logs.php#L12-L22), [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php#L17-L48), [announcements.php](file:///c:/xampp/htdocs/DTR/backend/api/announcements.php#L10-L72), [email_helper.php](file:///c:/xampp/htdocs/DTR/backend/api/email_helper.php#L853-L880), [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php#L17-L46)
- **Evidence:** Every API request executes multiple `ALTER TABLE` / `CREATE TABLE` DDL statements (swallowing exceptions). `chat.php` uses MariaDB-only `ADD COLUMN IF NOT EXISTS`, which fails on MySQL 8. `leaves.php:17-46` runs an unconditional `UPDATE attendance JOIN users` on **every** `GET` and `POST` request! `dtr.php?action=get_records` executes multiple `UPDATE`/`INSERT` queries and loops over every user with a 1,000-row virtual calendar cross-join on **every** `GET`.
- **Impact:** Severe metadata locking, poor latency under concurrent load, non-idempotent side effects on `GET`, and schema drift between production and the SQL dump.
- **Recommended Fix:** Replace runtime DDL with versioned SQL migration scripts run once during deployment. Move auto-absence and auto-close logic strictly to a scheduled CLI cron job.
- **How to Verify:** Run `SHOW PROCESSLIST` / query logging during normal `GET` traffic; confirm zero DDL and zero write queries execute on read endpoints.

---

#### DATA-04 — Schema vs. Code Mismatches, Missing Indexes, and Missing Foreign Keys
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [u416162286_ems_db (1).sql](file:///c:/xampp/htdocs/DTR/u416162286_ems_db%20%281%29.sql#L30-L1250)
- **Evidence:**
  - **Missing tables in SQL dump:** `employee_overtime`, `sent_emails`, `announcements`, `announcement_reactions`, `announcement_comments`.
  - **Missing columns in SQL dump:** `users.ot_rate`, `users.weekly_rate`, `users.employee_type`, `attendance.is_manual` (and `announcements` email columns missing from `database.php`'s `CREATE TABLE`).
  - **Type mismatch:** `users.leave_credits` is `int(11)` while `leave_requests.total_days` is `decimal(5,2)` and `leave_credits.php` calculates floats/half-days.
  - **Default string mismatch:** `leave_balances.leave_type` and `leave_requests.leave_type` default to `'Vacation Leave'`, while `leaves.php` and `calendar.php` insert/query `'Leave'`.
  - **Missing FK:** `chat_messages` has no foreign keys on `sender_id`, `receiver_id`, or `employee_id`.
  - **Missing UNIQUE constraint:** `events` has no unique index on `(user_id, event_date)` (or active event guard), enabling race-condition duplicate schedules.
  - **Missing indexes:** `attendance.(date, status)`, `events.(event_date, status, is_deleted)`, `leave_requests.(start_date, end_date, status, is_deleted)`, `chat_messages.(receiver_id, sender_id, is_read)`, `users.is_active`, `users.email`.
- **Impact:** Fresh DB imports from the dump cannot start cleanly without runtime DDL; slow full-table scans as data grows; duplicate schedules possible under concurrency.
- **Recommended Fix:** Export/author a canonical schema migration matching all live tables, columns, FKs, and indexes, and test clean DB creation from scratch.
- **How to Verify:** Create an empty test database, run migrations only, disable runtime DDL, and exercise all core workflows with `EXPLAIN` on key queries.

---

#### DATA-05 — Missing Transactions & Client-Supplied `user_id` Bugs in Multi-Step Writes
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:**
  - [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php#L244-L253), [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php#L315-L327)
  - [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php#L326-L348), [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php#L525-L553), [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php#L615-L685)
  - [announcements.php](file:///c:/xampp/htdocs/DTR/backend/api/announcements.php#L812-L815)
  - [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php#L334-L341)
- **Evidence:**
  - `leaves.php:247` (`update_status`) calls `syncAttendanceForLeave($conn, $user_id, ...)` using **client-supplied `$user_id`** instead of `$oldReq['user_id']` (and runs outside the already-committed transaction!).
  - `leaves.php:319` (`update_request`) deducts `used_days = used_days - :days` without `GREATEST(0, ...)` and uses client-supplied `$user_id`.
  - `calendar.php:326` (convert Leave → WS) permanently `DELETE`s from `leave_requests` and inserts into `events` **without a transaction**.
  - `calendar.php:525` (convert WS → VL) `DELETE`s from `events` **before** inserting into `leave_requests`, **without a transaction**—failure leaves the record permanently lost.
  - `calendar.php:620-665` (approve reschedule/cancel) performs multiple writes/deletes without a transaction and accesses `$origEvent['event_date']` without checking if `$origEvent` is false.
  - `announcements.php:812-815` deletes comments, reactions, and announcement without a transaction.
- **Impact:** Partial writes, lost schedules/leaves on error, negative `used_days`, and attendance desynced to the wrong user.
- **Recommended Fix:** Wrap every multi-step DB operation in `beginTransaction()` / `commit()` / `rollBack()`. Always use the authoritative DB row's `user_id` (`$oldReq['user_id']`). Use `GREATEST(0, ...)` on deductions and check `$origEvent` before dereferencing.
- **How to Verify:** Simulate failure mid-operation (e.g., invalid constraint) in staging and verify full rollback leaves tables consistent.

---

#### DATA-06 — Double-Counting / Inconsistent Overtime & Leave Credit Sync Bugs
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php#L238-L274), [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php#L478), [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php#L180-L220), [holidays.php](file:///c:/xampp/htdocs/DTR/backend/api/holidays.php#L140-L157)
- **Evidence:**
  - `dtr.php:238-274` (`auto_close_query`) computes `earnings = total_hours * u.hourly_rate` without the overtime rate calculation used in punches (`line 195`) and `recalc_stmt` (`line 318`).
  - `dtr.php:401-411` (`get_records` `auto_absent`) does not wrap `validateLeaveCredits` or check concurrent punch-in race conditions (`am_in` vs duplicate submit has no row-level lock, though `UNIQUE(user_id, date)` prevents duplicate rows).
  - `leaves.php` `POST` and `calendar.php` `POST` check leave credits without a transaction / `SELECT ... FOR UPDATE` row lock, allowing concurrent requests to over-allocate credits.
  - `holidays.php:145` reports `$inserted++` using `$stmt->rowCount()`, which MySQL returns as `2` when `ON DUPLICATE KEY UPDATE` modifies an existing row (misleading counts).
  - `calendar.php:356` updates `leave_requests.start_date` and `end_date` on `edit`, resetting multi-day leaves down to `total_days = 1` silently!
- **Impact:** Payroll discrepancies, race-condition leave credit over-allocation, accidental truncation of multi-day leaves, misleading holiday seed reports.
- **Recommended Fix:** Centralize earnings calculation in one helper function. Wrap leave credit check + insert inside a transaction with `SELECT ... FROM users WHERE id = :id FOR UPDATE`. Reject single-day calendar edits on multi-day leave rows.
- **How to Verify:** Fire two concurrent leave requests exceeding remaining credits; verify only one succeeds. Check overtime earnings match across punch, auto-close, and recalculation.

---

#### BUG-03 — Local Government ID Retrieval Bug Deletes Valid DB Records
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [government_ids.php](file:///c:/xampp/htdocs/DTR/backend/api/government_ids.php#L33-L42), [government_ids.php](file:///c:/xampp/htdocs/DTR/backend/api/government_ids.php#L71-L75)
- **Evidence:**
  - `POST` saves files to `frontend/public/img/gov_ids/` when `$isLocal` is true, and `img/gov_ids/` on production.
  - `GET` only checks `__DIR__ . '/../../' . $id['file_path']` (`img/gov_ids/`) — **never** `frontend/public/` — and if missing, **permanently deletes the database record**!
- **Impact:** Viewing government IDs in local XAMPP silently deletes valid DB records for newly uploaded IDs.
- **Recommended Fix:** Unify the storage path into a single private directory outside webroot and never silently delete DB records on read (`GET`).
- **How to Verify:** Upload a gov ID locally and call `GET /api/government_ids.php?user_id=X`; confirm record remains intact and file resolves.

---

#### BUG-04 — Undefined Function & Dead Admin Code in `FixedDtrPage.jsx` (and Duplicated Dead Code in `DtrPage.jsx`)
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [FixedDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/FixedDtrPage.jsx#L140), [FixedDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/FixedDtrPage.jsx#L628), [DtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/DtrPage.jsx#L155), [DtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/DtrPage.jsx#L803)
- **Evidence:**
  - Both `FixedDtrPage.jsx` and `DtrPage.jsx` hardcode `const isAdmin = false; // Admin functions moved to AdminDtrPage`, yet retain ~600+ lines of dead admin functions/modals/state.
  - Both call `exportWeeklySchedulePDF(...)` (at `FixedDtrPage.jsx:628` and `DtrPage.jsx:803`), which is **not defined** in either file.
- **Impact:** Maintainability hazard, bloated JS bundle (`1.71 MB` single chunk!), and latent `ReferenceError` if re-enabled.
- **Recommended Fix:** Remove dead admin logic from `DtrPage.jsx` and `FixedDtrPage.jsx` and extract shared DTR helpers/components.
- **How to Verify:** Confirm `oxlint` unused-variable warnings drop sharply and bundle size decreases.

---

#### BUG-05 — Missing `try/catch` on `localStorage` JSON Parsing & Missing 404 Route
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [App.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/App.jsx#L74), [App.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/App.jsx#L90-L118), [NotificationContext.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/context/NotificationContext.jsx#L75), [FloatingEmail.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/components/FloatingEmail.jsx#L45), [Sidebar.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/components/layout/Sidebar.jsx#L11), [ProfilePage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Profile/ProfilePage.jsx#L10), [DtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/DtrPage.jsx#L154), [FixedDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/FixedDtrPage.jsx#L139), [AdminDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/AdminDtrPage.jsx#L140), [CalendarPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/CalendarPage.jsx#L137), [ApprovalRequestsPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/ApprovalRequestsPage.jsx#L11), [MyRequestsPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/MyRequestsPage.jsx#L12), [RecycleBinPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/RecycleBinPage.jsx#L13), [ScheduleTrackerPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/ScheduleTrackerPage.jsx#L22), [LeaveTracker.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Leaves/LeaveTracker.jsx#L13), [SentEmailsPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/SentEmails/SentEmailsPage.jsx#L61)
- **Evidence:** Unguarded `JSON.parse(localStorage.getItem('user'))` crashes the whole React tree if `localStorage.user` is corrupted or tampered with. Also `App.jsx` has no `<Route path="*" ... />` fallback route (unknown URLs render a blank shell) and no React Error Boundary.
- **Impact:** White-screen crashes on malformed client state or typos in URLs.
- **Recommended Fix:** Create a shared `getCurrentUser()` helper with `try/catch`, add a React Error Boundary in `main.jsx`, and add a `<Route path="*" element={<Navigate to="/" />} />` (or NotFound page).
- **How to Verify:** Set invalid JSON in `localStorage.user` and reload; confirm graceful redirect to `/login`. Visit `/nonexistent-page`; confirm fallback renders.

---

#### BUG-06 — Timezone Mismatch Between US ET (`America/New_York`) and Browser Local Time
- **Severity:** Medium
- **Status:** `CONFIRMED`
- **Location:** [DtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/DtrPage.jsx#L159-L167), [DtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/DtrPage.jsx#L583), [FixedDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/FixedDtrPage.jsx#L148-L154), [AdminDtrPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/DTR/AdminDtrPage.jsx#L149-L154), [CalendarPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/CalendarPage.jsx#L1239), [database.php](file:///c:/xampp/htdocs/DTR/backend/config/database.php#L4)
- **Evidence:**
  - Backend forces `America/New_York` (PHP & MySQL `SET time_zone = '{$offset}'`).
  - Frontend mixes `America/New_York` (`getLocalDateStr`), local browser timezone (`new Date().toISOString().slice(0, 7)` which is UTC, `new Date().getHours()`, `new Date(dateStr + 'T00:00:00')`), and UTC date math.
  - Around midnight ET / PH time (UTC+8 vs EST UTC-5), "today", week start, and date comparisons shift by a day.
  - Also `new Date('YYYY-MM-DD')` parses as UTC while `new Date('YYYY-MM-DDT00:00:00')` parses as local time (`MyRequestsPage.jsx`, `LeaveManagement.jsx`, `DtrPage.jsx`).
- **Impact:** Off-by-one day bugs in calendar requests, leave displays, "today" filters, and absent badges for international teams (PH/US).
- **Recommended Fix:** Standardize on ISO date strings (`YYYY-MM-DD`) and one explicit timezone utility (`America/New_York` via `Intl.DateTimeFormat`) everywhere—never mix `toISOString()` (UTC) with local `getDate()`.
- **How to Verify:** Run browser tests with OS timezone set to `Asia/Manila` at `09:00` local time (previous day ET) and confirm all "Today" badges, filters, and dates match backend ET.

---

#### OPS-02 — Missing Backups, Restore Verification, Migrations, Monitoring, and Setup Docs
- **Severity:** Medium
- **Status:** `SUSPECTED` *(Hostinger control-panel backups may exist outside the repo, but are unverified)*
- **Location:** Repository root (absent: `README.md`, `migrations/`, `.env.example`, `BACKUP.md`, CI/CD config)
- **Evidence:** No backup scripts, restore test documentation, deployment/rollback runbook, uptime/error monitoring (e.g., Sentry/healthcheck endpoint), or root `README.md` exist in the repository. Only the default Vite template `frontend/README.md` is present.
- **Impact:** Cannot verify RPO/RTO or recover reliably from a bad deployment, accidental deletion (especially given `ON DELETE CASCADE`), or security incident.
- **Recommended Fix:** Document Hostinger automated daily DB+file backups and test restoring into a staging DB. Add a `README.md` with setup/env/deploy/rollback steps, versioned DB migrations, and basic uptime/error alerting.
- **How to Verify:** Perform and document a full restore drill onto an isolated staging database and confirm table row counts and app logins succeed.

---

#### OPS-03 — Potential PHP 7.x vs 8.x Compatibility Mismatch on Hostinger
- **Severity:** Medium
- **Status:** `SUSPECTED` *(phpMyAdmin dump reports PHP 7.2.34, which may differ from the web server PHP version)*
- **Location:** [u416162286_ems_db (1).sql](file:///c:/xampp/htdocs/DTR/u416162286_ems_db%20%281%29.sql#L8), [email_helper.php](file:///c:/xampp/htdocs/DTR/backend/api/email_helper.php#L127), [EmailPdfGenerator.php](file:///c:/xampp/htdocs/DTR/backend/api/EmailPdfGenerator.php#L676), [announcements.php](file:///c:/xampp/htdocs/DTR/backend/api/announcements.php#L10), [PHPMailer.php](file:///c:/xampp/htdocs/DTR/backend/api/PHPMailer/PHPMailer.php#L772)
- **Evidence:** The SQL dump header lists `-- PHP Version: 7.2.34`, while `email_helper.php` uses PHP 8.0+ `str_contains()`, `EmailPdfGenerator.php` uses PHP 8.0+ `match`, `announcements.php` uses typed return values/arrow functions (`static fn`), and `PHPMailer` is `7.1.1`. Local CLI runs PHP `8.2.12`.
- **Impact:** If Hostinger's web PHP version is 7.x, email sending, PDF archiving, and announcements will fatal-error immediately.
- **Recommended Fix:** Confirm Hostinger web + cron PHP version is pinned to PHP **8.2 or 8.3** (note: PHP 7.x is EOL).
- **How to Verify:** Check Hostinger hPanel → PHP Configuration and CLI `php -v` via SSH, confirming 8.2+.

---

### Low Findings

#### QA-01 — No Pagination on Major Endpoints & Tables (`dtr.php`, `employees.php`, `calendar.php`, `leaves.php`, `logs.php`, `sent_emails.php`)
- **Severity:** Low
- **Status:** `CONFIRMED`
- **Location:** [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php#L510-L530), [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php#L125-L127), [logs.php](file:///c:/xampp/htdocs/DTR/backend/api/logs.php#L46), [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php#L262)
- **Evidence:** `dtr.php`, `employees.php`, `calendar.php`, and `leaves.php` return entire tables unbounded; `logs.php` and `sent_emails.php` cap at `LIMIT 500` with no offset/page controls.
- **Impact:** Growing datasets will slow API responses, blow up browser memory, and truncate logs/emails older than 500 rows with no UI access.
- **Recommended Fix:** Add server-side `page`/`limit` + date-range filtering to `dtr.php`, `logs.php`, `sent_emails.php`, `leaves.php`, and `calendar.php`.
- **How to Verify:** Seed 1,000+ rows in staging and confirm fast paginated responses and UI navigation.

---

#### QA-02 — Dead Code, Unused Functions, and Orphan Backend Endpoints
- **Severity:** Low
- **Status:** `CONFIRMED`
- **Location:**
  - [ProfilePage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Profile/ProfilePage.jsx#L232-L278) (`handleGovIdUpload`, `handleDeleteGovId`, `govIdForm`, `govIdUploading` never wired to JSX)
  - [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php) / [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php#L67-L82), [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php#L118-L157), [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php#L345-L370) (`balances`, `update_balance`, `POST` submit leave never called by frontend)
  - [profile.php](file:///c:/xampp/htdocs/DTR/backend/api/profile.php#L94-L147) (`PUT` unused), [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php#L335-L380) (`PUT` unused)
  - [FloatingEmail.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/components/FloatingEmail.jsx#L45) (hardcoded fallback `'admin@gmail.com'`)
  - [Login.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Login/Login.jsx#L37) (artificial 1-second `setTimeout` delay on every login)
  - `oxlint`: 142 warnings across 36 files (mostly unused imports/vars and missing hook deps).
- **Impact:** Expanded attack surface (unused write endpoints still reachable!), clutter, and slower UX.
- **Recommended Fix:** Remove unused endpoints and dead UI code; clean up `oxlint` warnings; remove artificial login delay.
- **How to Verify:** Run `npm run lint` (0 errors, minimal warnings) and confirm unused endpoints return `404`/`405`.

---

#### QA-03 — Missing Empty, Error, and Loading States on Several Views
- **Severity:** Low
- **Status:** `CONFIRMED`
- **Location:** [ApprovalRequestsPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/ApprovalRequestsPage.jsx#L10-L100), [EmployeeManagement.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Employees/EmployeeManagement.jsx#L139-L156), [ChatPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Chat/ChatPage.jsx#L148-L295), [ScheduleTrackerPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Calendar/ScheduleTrackerPage.jsx#L61-L65), [DtrDashboardPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Dashboard/DtrDashboardPage.jsx#L216-L270), [AnnouncementsPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Announcements/AnnouncementsPage.jsx#L208-L218)
- **Evidence:** Several fetch failures only call `console.error(...)` with no user-facing error banner or retry button; `ApprovalRequestsPage` has no initial loading indicator; `ChatPage` leaves an optimistic message in the thread even if `POST` fails; `ScheduleTrackerPage` calls `evt.user_name.toLowerCase()` without null guard; `MyRequestsPage.jsx:82` uses strict `===` (`evt.user_id === user.id`), which fails if PHP returns string vs int IDs.
- **Impact:** Silent failures confuse users during network/server outages; potential null-dereference crash.
- **Recommended Fix:** Add user-visible error banners + retry actions, rollback failed optimistic UI updates in `ChatPage`, add loading states, normalize ID comparisons with `String(...)`, and null-guard string operations.
- **How to Verify:** Throttle/abort network requests in DevTools and confirm every page displays a clear error state and recovers cleanly.

---

#### QA-04 — Large Monolithic Bundle (`1.71 MB` JS) & High-Frequency Polling
- **Severity:** Low
- **Status:** `CONFIRMED`
- **Location:** `frontend/dist/assets/index-cfl_o4DV.js` (1,712.67 kB / 475.62 kB gzip), [NotificationContext.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/context/NotificationContext.jsx#L186) (10s poll), [ChatPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Chat/ChatPage.jsx#L194) & [236](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Chat/ChatPage.jsx#L236) (5s polls), [AnnouncementsPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Announcements/AnnouncementsPage.jsx#L223) (20s poll), [Header.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/components/layout/Header.jsx#L128) (30s poll), [AnnouncementPopup.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/components/AnnouncementPopup.jsx#L56) (30s poll), [Sidebar.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/components/layout/Sidebar.jsx#L70) (30s poll), [DtrDashboardPage.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/pages/Dashboard/DtrDashboardPage.jsx#L283) (60s poll)
- **Evidence:** Vite emitted a chunk-size warning (`>500 kB`). Additionally, `Header.jsx` and `AnnouncementPopup.jsx` both independently poll `announcements.php?action=recent` every 30s; `Sidebar.jsx` polls full `calendar.php?role=admin` every 30s; `ChatPage` polls `chat.php` every 5s even when tab is hidden.
- **Impact:** Slow initial load on mobile networks and elevated shared-hosting CPU/DB load on Hostinger as user count grows.
- **Recommended Fix:** Code-split routes with `React.lazy()` + `Suspense`; consolidate duplicate polling into shared context; pause polling when `document.hidden === true`.
- **How to Verify:** Run `vite build` and verify chunks are split; check Network tab while tab is backgrounded.

---

#### SEC-22 — `email_helper.php` & `sent_emails.php` Header / Subject / Filename Hygiene & Incomplete `.htaccess` Caching
- **Severity:** Low
- **Status:** `CONFIRMED`
- **Location:** [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php#L170), [.htaccess](file:///c:/xampp/htdocs/DTR/.htaccess#L20-L29), [announcements.php](file:///c:/xampp/htdocs/DTR/backend/api/announcements.php#L367)
- **Evidence:**
  - `sent_emails.php` uses `basename()` + strips `"`, `\r`, `\n` from `Content-Disposition` (good), and `resolveSentEmailPath()` checks `realpath()` containment (good), though `download` is unauthenticated.
  - `.htaccess` sets 1-month caching on CSS/JS with no `no-cache` directive on `index.html`, risking users loading stale `index.html` after deploys.
  - `announcements.php:367` queries `GET ?action=image&id=X` with `Cache-Control: public, max-age=86400` without auth.
- **Impact:** Stale SPA loads post-deploy; unauthenticated image enumeration.
- **Recommended Fix:** Add `Cache-Control: no-cache, no-store, must-revalidate` for `index.html`; gate announcement images behind auth with `private` caching.
- **How to Verify:** Inspect response headers on `/index.html` and `/api/announcements.php?action=image&id=1`.

---

#### QA-05 — Insecure/Deprecated `document.execCommand()` & Missing `rel="noopener"` Check
- **Severity:** Low
- **Status:** `CONFIRMED`
- **Location:** [FloatingEmail.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/components/FloatingEmail.jsx#L285), [FloatingEmail.jsx](file:///c:/xampp/htdocs/DTR/frontend/src/components/FloatingEmail.jsx#L266)
- **Evidence:** `FloatingEmail.jsx` uses deprecated `document.execCommand(command, false, null)` and sets `editorRef.current.innerHTML = t.body` (currently static hardcoded templates). All `target="_blank"` links inspected use `rel="noopener noreferrer"`.
- **Impact:** Browser compatibility drift and fragile rich-text behavior if templates ever become user-editable.
- **Recommended Fix:** Replace with a maintained editor or sanitized plain-text/Markdown composer.
- **How to Verify:** Test formatting buttons across Chrome, Firefox, and Safari.

---

#### OPS-04 — Root `.gitignore` Missing & `frontend/public/img/` Duplicates Large Sample Files
- **Severity:** Low
- **Status:** `CONFIRMED`
- **Location:** Repository root (no `.gitignore`), `img/UMID_EMV_sample.png` (3.9 MB × 3 copies), `frontend/img/`, `frontend/dist/img/`
- **Evidence:** Root directory lacks `.gitignore`, allowing `u416162286_ems_db (1).sql`, `img/gov_ids/`, `backend/uploads/gov_ids/`, `=`, `test_dir.php`, and `scratch/` to be committed. Large duplicate images bloat deployment size.
- **Impact:** Accidental commits of secrets/dumps/PII and bloated repo/deploy archives.
- **Recommended Fix:** Add a comprehensive root `.gitignore` (`*.sql`, `.env*`, `backend/uploads/*`, `img/gov_ids/*`, `img/profiles/*`, `scratch/`, `test_*.php`, `=`).
- **How to Verify:** Run `git status` with a dummy `.sql` or `.env` file and confirm it is ignored.

---

#### SEC-23 — Potential Double-Counting or Unauthorized `email_sent_at` Spam / Denial-of-Wallet via Announcements Email Blast
- **Severity:** Low
- **Status:** `SUSPECTED` *(Depends on Gmail/Workspace sending quotas)*
- **Location:** [announcements.php](file:///c:/xampp/htdocs/DTR/backend/api/announcements.php#L714-L760), [email_helper.php](file:///c:/xampp/htdocs/DTR/backend/api/email_helper.php#L675-L785)
- **Evidence:** `send_email` calls `@set_time_limit(0)` and loops through every active employee sending individual SMTP emails with no throttle, batch cap, or confirmation/idempotency token.
- **Impact:** Combined with SEC-01/02, an attacker (or double-clicked button) can exhaust Google Workspace daily sending limits and hang PHP workers indefinitely.
- **Recommended Fix:** Gate behind admin auth + CSRF, add idempotency/debounce lock, cap recipients per request or queue emails via cron.
- **How to Verify:** Test duplicate submission of `send_email`; verify server rejects duplicate within cooldown window.

---

## 4. Complete Endpoint Map

> **Important:** Currently **ZERO** backend endpoints enforce real server-side authentication or authorization. The "Intended Role" column reflects the apparent business intent; "Actual Auth / Role" reflects what the code enforces today.

| Method | Path / Action | File | Actual Auth | Actual Role Check | Intended Role | Input Validation | Tables Touched | Frontend Caller(s) | Flags |
|---|---|---|---|---|---|---|---|---|---|
| `POST` | `/api/auth.php` (`action=login`) | [auth.php](file:///c:/xampp/htdocs/DTR/backend/api/auth.php) | None | None | Public | None (no null/type checks) | `users`, `system_logs` | `Login.jsx` | Leaks `password_hash`, unsigned token, no rate limit, user enum |
| `GET` | `/api/employees.php?action=list` | [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php) | **NONE** | **NONE** | Auth (limited for user) / Admin | None | `users` (+DDL) | `EmployeeManagement`, `FloatingEmail`, `AnnouncementsPage`, `ChatPage`, `ProfilePage`, `CalendarPage`, `ScheduleTrackerPage`, `LeaveManagement`, `DtrDashboardPage`, `AdminDtrPage` | Missing auth; leaks all employee PII & rates to anyone |
| `POST` | `/api/employees.php` (create/update) | [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php) | **NONE** | **NONE** | Admin | Username dup check only; allows empty pwd/role escalation | `users`, `government_ids`, `system_logs` | `EmployeeManagement.jsx` | Missing auth/RBAC; RCE upload; wrong audit actor ID |
| `PUT` | `/api/employees.php` | [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php) | **NONE** | **NONE** | Admin | Minimal (`isset(id)`) | `users`, `system_logs` | **None (orphan)** | Unused write endpoint; missing auth/RBAC |
| `DELETE` | `/api/employees.php?id=` | [employees.php](file:///c:/xampp/htdocs/DTR/backend/api/employees.php) | **NONE** | **NONE** | Admin | Checks truthy `$id` | `users` (CASCADE!), `system_logs` | `EmployeeManagement.jsx` | Hard delete wipes history; missing auth/RBAC |
| `POST` | `/api/profile.php` | [profile.php](file:///c:/xampp/htdocs/DTR/backend/api/profile.php) | **NONE** | **NONE** | Owner / Admin | Username dup check only | `users`, `system_logs` | `ProfilePage.jsx` | Any caller can reset any password; RCE upload; no current-pwd check |
| `PUT` | `/api/profile.php` | [profile.php](file:///c:/xampp/htdocs/DTR/backend/api/profile.php) | **NONE** | **NONE** | Owner | Username dup check only | `users`, `system_logs` | **None (orphan)** | Unused endpoint; missing auth; missing return fields |
| `GET` | `/api/dtr.php?action=get_records` | [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php) | **NONE** | **NONE** | Owner / Admin | Optional `user_id` | `attendance`, `users`, `holidays`, `leave_requests`, `events` (+DDL) | `DtrPage`, `FixedDtrPage`, `AdminDtrPage`, `DtrDashboardPage`, `CalendarPage`, `EmployeeManagement` | Missing auth; returns ALL users if `user_id` omitted; mutates DB on GET; ignores `is_deleted` |
| `POST` | `/api/dtr.php` (`am_in`/`am_out`/`pm_in`/`pm_out`/`fixed_in`) | [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php) | **NONE** | **NONE** | Owner | None (no method check) | `attendance`, `users`, `system_logs` | `DtrPage`, `FixedDtrPage`, `AdminDtrPage` | Missing auth; Fixed `earnings` bug |
| `POST` | `/api/dtr.php` (`edit_record`/`add_record`) | [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php) | **NONE** | **NONE** | Admin | Basic casts | `attendance`, `users`, `system_logs` | `AdminDtrPage` (plus dead code in `DtrPage`/`FixedDtrPage`) | Missing auth/RBAC; `modifier_id` defaults to `1` |
| `GET`/`POST` | `/api/dtr.php?action=delete_record` | [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php) | **NONE** | **NONE** | Admin | Checks `record_id` | `attendance`, `system_logs` | `AdminDtrPage.jsx:771` (`GET`!) | **State-changing GET (CSRF)**; missing auth/RBAC |
| `GET` | `/api/dtr.php?action=get_overtime` | [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php) | **NONE** | **NONE** | Owner / Admin | Optional `user_id` | `employee_overtime` (+DDL) | `AdminDtrPage`, `DtrDashboardPage` | Missing auth |
| `POST` | `/api/dtr.php` (`save_overtime`) | [dtr.php](file:///c:/xampp/htdocs/DTR/backend/api/dtr.php) | **NONE** | **NONE** | Admin | Checks `period_type` enum | `employee_overtime`, `system_logs` | `AdminDtrPage.jsx` | Missing auth/RBAC; `modifier_id` defaults to `1` |
| `GET` | `/api/calendar.php` | [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php) | **NONE** | Client `?role=` | Owner / Admin | None | `events`, `leave_requests`, `holidays`, `users` | `CalendarPage`, `ApprovalRequestsPage`, `MyRequestsPage`, `RecycleBinPage`, `ScheduleTrackerPage`, `Sidebar`, `DtrDashboardPage`, `DtrPage`, `FixedDtrPage`, `AdminDtrPage` | Trusts `?role=admin`; missing auth |
| `POST` | `/api/calendar.php` | [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php) | **NONE** | Client `is_admin_assigning` | Owner / Admin | Duplicate date check, leave credits | `events`, `leave_requests`, `leave_balances`, `attendance`, `notifications`, `system_logs` | `CalendarPage`, `ScheduleTrackerPage` | Employee can self-approve via `is_admin_assigning:true` |
| `PUT` | `/api/calendar.php` | [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php) | **NONE** | Client `is_admin` | Owner / Admin | Leave credits | `events`, `leave_requests`, `leave_balances`, `attendance`, `notifications`, `system_logs` | `CalendarPage`, `ApprovalRequestsPage`, `ScheduleTrackerPage`, `DtrDashboardPage` | Missing tx; trusts `is_admin`; truncates multi-day leaves to 1 day on edit |
| `DELETE` | `/api/calendar.php` | [calendar.php](file:///c:/xampp/htdocs/DTR/backend/api/calendar.php) | **NONE** | Client `?is_admin=true` | Owner / Admin | Bypassed when `permanent_delete` | `events`, `leave_requests`, `leave_balances`, `attendance`, `system_logs` | `CalendarPage`, `MyRequestsPage`, `RecycleBinPage`, `ScheduleTrackerPage` | Any user can permanently delete any event |
| `GET` | `/api/leaves.php?action=credit_summary` | [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php) | **NONE** | **NONE** | Owner / Admin | `intval(user_id)` | `users`, `leave_requests` (+global UPDATE) | `LeaveTracker`, `CalendarPage` | Missing auth; global `UPDATE` on every request |
| `GET` | `/api/leaves.php?action=balances` | [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php) | **NONE** | **NONE** | Owner / Admin | None | `leave_balances` | **None (orphan)** | Unused legacy endpoint; writes default row on GET |
| `GET` | `/api/leaves.php?action=requests` | [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php) | **NONE** | Client `?role=` | Owner / Admin | None | `leave_requests`, `users` | `LeaveTracker`, `LeaveManagement`, `ApprovalRequestsPage`, `RecycleBinPage`, `DtrDashboardPage`, `DtrPage`, `FixedDtrPage`, `AdminDtrPage` | Trusts `?role=admin`; missing auth |
| `POST` | `/api/leaves.php` | [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php) | **NONE** | **NONE** | Owner | Leave credit check (no row lock) | `leave_requests`, `system_logs` | **None (orphan)** | Never called by frontend (leaves submitted via `calendar.php`) |
| `PUT` | `/api/leaves.php` (`update_status`/`update_request`) | [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php) | **NONE** | **NONE** | Admin | Leave credit check | `leave_requests`, `leave_balances`, `attendance`, `system_logs` | `LeaveManagement`, `ApprovalRequestsPage`, `DtrDashboardPage` | Uses client `user_id` for attendance sync; missing `GREATEST(0,...)` |
| `PUT` | `/api/leaves.php` (`update_balance`) | [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php) | **NONE** | **NONE** | Admin | None | `leave_balances`, `system_logs` | **None (orphan)** | Unused legacy endpoint |
| `DELETE` | `/api/leaves.php` | [leaves.php](file:///c:/xampp/htdocs/DTR/backend/api/leaves.php) | **NONE** | **NONE** | Admin / Owner | Checks `intval(id)` | `leave_requests`, `leave_balances`, `attendance`, `system_logs` | `LeaveManagement`, `RecycleBinPage` | Missing auth/RBAC |
| `GET`/`POST`/`PUT`/`DELETE` | `/api/holidays.php` | [holidays.php](file:///c:/xampp/htdocs/DTR/backend/api/holidays.php) | **NONE** | **NONE** | Read: Auth; Write: Admin | Basic presence check | `holidays` | `CalendarPage`, `DtrDashboardPage` (`GET`) | Missing auth/RBAC; no audit logs; `rowCount()` bug on seed |
| `GET`/`POST`/`DELETE` | `/api/government_ids.php` | [government_ids.php](file:///c:/xampp/htdocs/DTR/backend/api/government_ids.php) | **NONE** | **NONE** | Owner / Admin | Trusts client `$_FILES['type']` | `government_ids`, `system_logs` | `EmployeeManagement`, `ProfilePage` (GET only; upload/del dead code), `DtrDashboardPage` | **RCE upload**; IDOR; local GET deletes valid DB rows |
| `POST` | `/api/chat.php` (7 actions) | [chat.php](file:///c:/xampp/htdocs/DTR/backend/api/chat.php) | **NONE** | Client `sender_id` | Auth participant | Non-empty check on edit only | `chat_messages`, `notifications`, `users` (+DDL) | `ChatPage`, `DtrDashboardPage` | Missing auth/IDOR; DDL on every call (MySQL 8 syntax error) |
| `GET`/`POST`/`PUT` | `/api/notifications.php` | [notifications.php](file:///c:/xampp/htdocs/DTR/backend/api/notifications.php) | **NONE** | **NONE** | Owner / Admin | Checks `user_id`/`message` | `notifications`, `users` | `NotificationContext.jsx` | Missing auth; `GET` updates `last_active` for any `user_id` |
| `GET`/`POST` | `/api/logs.php` | [logs.php](file:///c:/xampp/htdocs/DTR/backend/api/logs.php) | **NONE** | **NONE** | Admin | Basic presence check | `system_logs`, `users` (+DDL) | `SystemLogsPage`, `DtrDashboardPage`, `utils/logger.js` | Missing auth/RBAC; client can forge logs; hardcoded `LIMIT 500` |
| `GET`/`POST` | `/api/mailer.php` | [mailer.php](file:///c:/xampp/htdocs/DTR/backend/api/mailer.php) | **NONE** | **NONE** | Admin | Trusts client MIME type | `sent_emails`, `users`, `system_logs` | `FloatingEmail`, `AnnouncementsPage` (`GET`) | **Open corporate email relay**; leaks sender emails |
| `GET`/`DELETE` | `/api/sent_emails.php` | [sent_emails.php](file:///c:/xampp/htdocs/DTR/backend/api/sent_emails.php) | **NONE** | **NONE** | Admin | `realpath()` check (good) | `sent_emails`, `users`, `system_logs` (+DDL) | `SentEmailsPage`, `DtrDashboardPage` | Missing auth/RBAC; `type=html`/inline attachment XSS risk |
| `GET`/`POST` | `/api/announcements.php` (8 actions) | [announcements.php](file:///c:/xampp/htdocs/DTR/backend/api/announcements.php) | **NONE** | Client `user_id` lookup | Read: Auth; Write: Admin | Ext + `getimagesize` + 5MB cap (good) | `announcements`, `announcement_reactions`, `announcement_comments`, `notifications`, `sent_emails`, `users`, `system_logs` (+DDL) | `AnnouncementsPage`, `AnnouncementPopup`, `Header` | `requireAdminUser` bypassed via client `user_id` |
| `GET`/`CLI` | `/api/cron_absences.php` | [cron_absences.php](file:///c:/xampp/htdocs/DTR/backend/api/cron_absences.php) | **NONE** | **NONE** | CLI / Cron only | None on `?date=` | `users`, `events`, `holidays`, `attendance` | None (cron) | HTTP-exposed; ignores `is_deleted` |
| `GET` | `/api/check_db.php`, `check_db_ids.php`, `fix_absent.php`, `setup_chat.php`, `test_db.php`, `/backend/update_db.php`, `/test_dir.php` | Various | **NONE** | **NONE** | **Should not exist in webroot** | None | `chat_messages`, `government_ids`, `attendance`, `users` | None | Critical debug/destructive scripts exposed |

- **Frontend calls with no matching backend endpoint:** None found (every `API_BASE` call maps to an existing PHP file and action).
- **Orphan backend endpoints (no frontend caller):** `employees.php` `PUT`, `profile.php` `PUT`, `leaves.php` `GET action=balances`, `leaves.php` `POST`, `leaves.php` `PUT action=update_balance`, plus all 7 debug/setup PHP scripts.
- **Method mismatch:** `dtr.php?action=delete_record` is invoked via **`GET`** instead of `DELETE`/`POST`.
- **Parameter mismatch:** `LeaveManagement.jsx` sends `start_date` in `update_status`, which `leaves.php` ignores (reading `start_date` from DB instead); `employees.php` ignores `ot_rate` updates because `EmployeeManagement.jsx` hardcodes `'0'`; `ApprovalRequestsPage.jsx` omits `admin_id` on `leaves.php` `PUT update_status` (logs `user_id = 0`); `LeaveManagement.jsx` omits `admin_id` on `PUT` and `DELETE` (logs `user_id = 0`).

---

## 5. Missing and Incomplete Features

- Real session/JWT authentication, token expiration/revocation, and logout endpoint (`auth.php` only has `login`; logout is purely client-side `localStorage.removeItem`).
- Self-service password reset flow (`Login.jsx` displays "Please contact IT Support").
- Role-based route guards on admin routes in `App.jsx`.
- Government ID upload/delete UI in `ProfilePage.jsx` (functions exist as dead code; only admins can upload/delete via `EmployeeManagement.jsx`).
- UI input for `ot_rate` in `EmployeeManagement.jsx` (backend supports it, frontend forces `'0'`).
- Server-side persistence for `AdminDtrPage.jsx`'s manual Grand Total overrides (currently `localStorage` only).
- Server-side pagination for `dtr.php`, `employees.php`, `calendar.php`, `leaves.php`, `logs.php`, `sent_emails.php`.
- Soft-delete & restore for employees (currently hard `DELETE` cascading to all payroll/DTR history).
- Dedicated DB migration script(s) matching current schema (missing 5 tables & 4+ columns from the SQL dump).
- Automated test suite (no PHPUnit, Vitest, Jest, Playwright, or Cypress tests exist).
- Root `README.md` with setup, environment config, Hostinger deployment, cron schedule, backup/restore, and rollback documentation.

---

## 6. Test Cases

| ID | Module | Preconditions | Steps | Test Data | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|---|---|
| TC-01 | Auth (SEC-01) | App running on staging | Call `GET /api/employees.php?action=list` with no auth header/cookie | No credentials | HTTP `401 Unauthorized`; no employee data returned | Code has zero auth check; returns all users | **Fail** (static) |
| TC-02 | Auth (SEC-01) | User knows format of token | Send forged `Authorization: Bearer <base64({"id":1,"role":"admin"})>` | Forged token | HTTP `401 Unauthorized` | Backend ignores token completely | **Fail** (static) |
| TC-03 | Auth (SEC-10) | Valid test user exists | Submit valid login via `POST /api/auth.php` | Valid creds | Response excludes `password_hash`; `localStorage` stores no plaintext password | `auth.php` returns `password_hash`; `Login.jsx` saves `btoa(password)` when Remember Me checked | **Fail** (static) |
| TC-04 | Auth (SEC-14) | App running on staging | Submit 15 invalid passwords in a row; compare unknown user vs wrong password | Invalid creds | Generic `"Invalid credentials."`; `429`/lockout after threshold; failed attempts logged | Distinct messages; no throttling; no failed-login log | **Fail** (static) |
| TC-05 | AuthZ / IDOR (SEC-02) | Logged in as standard `user` (ID 2) | Call `POST /api/profile.php` with `id=1` and new password | `id=1`, `password=TestNewPass!1` | HTTP `403 Forbidden`; Admin password unchanged | Code updates `WHERE id=:id` using client `id` | **Fail** (static) |
| TC-06 | AuthZ / RBAC (SEC-02) | Logged in as standard `user` (ID 2) | Call `POST /api/announcements.php` (`action=delete`, `user_id=1`, `id=5`) | Spoofed `user_id=1` | HTTP `403 Forbidden` | `requireAdminUser()` trusts client `user_id` | **Fail** (static) |
| TC-07 | AuthZ / RBAC (SEC-02) | Logged in as standard `user` (ID 2) | Call `DELETE /api/calendar.php?id=99&action=permanent_delete&user_id=2` | Another user's event ID | HTTP `403 Forbidden` | Bypassed when `action=permanent_delete` | **Fail** (static) |
| TC-08 | Upload (SEC-03) | Upload endpoint accessible | Upload benign `.php`/`.phtml` test file with forged `Content-Type: image/jpeg` to `government_ids.php` | Benign text file named `test.php` | Rejected (`400`/`415`); file not saved | Code checks only `$_FILES['file']['type']` and preserves `.php` ext | **Fail** (static) |
| TC-09 | Upload (SEC-03) | Profile upload endpoint | Upload image polyglot with `.php` extension to `profile.php` / `employees.php` | Benign test image named `poly.php` | Rejected (`400`/`415`) | Code checks only `getimagesize()` and preserves `.php` ext | **Fail** (static) |
| TC-10 | Exposure (SEC-06/07/08/09) | Staging deployment mirrors root | Request `/.git/HEAD`, `/u416162286_ems_db%20(1).sql`, `/backend/api/check_db_ids.php`, `/img/gov_ids/<file>` | Direct GET | All return `403` or `404` | `.htaccess` allows direct serving of existing files | **Fail** (static) |
| TC-11 | Mailer (SEC-05) | Staging deployment | Send unauthenticated `POST /api/mailer.php` | Test recipient | HTTP `401 Unauthorized` | No auth check; sends via corporate SMTP | **Fail** (static) |
| TC-12 | CSRF (SEC-11) | Authenticated admin | Send `GET /api/dtr.php?action=delete_record&record_id=999` | Valid record ID | HTTP `405 Method Not Allowed`; record intact | `dtr.php` deletes record on `GET` | **Fail** (static) |
| TC-13 | XSS (SEC-13) | Admin sends email | Submit `<a href="javascript:void(0)" onclick="void(0)">test</a>` in `mailer.php` | Benign attribute payload | Attributes stripped before SMTP & archive | `strip_tags()` preserves attributes | **Fail** (static) |
| TC-14 | Data Integrity (DATA-01) | Approved WS event is soft-deleted | Trigger `dtr.php?action=get_records` / `cron_absences.php` for next day | Soft-deleted event | User is NOT marked Absent | `is_deleted = 0` missing from queries | **Fail** (static) |
| TC-15 | Data Integrity (DATA-02) | Fixed employee (`weekly_rate=500`) | Click `MARK PRESENT` for 5 consecutive days; check sum of `attendance.earnings` | 5 daily records | Weekly total equals `$500.00` | Stores `$500.00` **per day** (`$2,500.00`/wk) | **Fail** (static) |
| TC-16 | Data Integrity (DATA-02) | Admin edits employee with `ot_rate=25.00` | Open edit modal in `EmployeeManagement.jsx` and save | Any update | `ot_rate` remains `25.00` | Frontend hardcodes `ot_rate: '0'` | **Fail** (static) |
| TC-17 | Leave Credits (DATA-06) | User has `1` credit remaining | Submit two concurrent 1-day `VL` requests via `calendar.php` | 2 simultaneous POSTs | Exactly 1 succeeds, 1 rejected | No transaction / `FOR UPDATE` lock | **Not Run** (runtime) |
| TC-18 | PDF Export (BUG-01) | Admin on `AdminDtrPage` | Open export modal → `Report Salary - Attendance Punch` → `Specific Week` → Export | Any week | PDF downloads successfully | Throws `ReferenceError: dateStr is not defined` at line 2138 | **Fail** (static) |
| TC-19 | UI Hook Crash (BUG-02) | `oxlint` executed | Run `npm run lint` in `frontend/` | Source code | 0 errors | 1 error: conditional `useEffect` in `ProfilePage.jsx:216` | **Fail** (run) |
| TC-20 | Boundary / Local Gov ID (BUG-03) | Local XAMPP environment | Upload gov ID via `POST`, then `GET /api/government_ids.php?user_id=X` | Valid JPG/PNG | Record and file returned | `GET` checks wrong directory and deletes DB row | **Fail** (static) |
| TC-21 | Timezone Boundary (BUG-06) | Browser in `Asia/Manila` | Open DTR at 09:00 PH time (previous day ET) | Cross-midnight timestamp | "Today" & filters match `America/New_York` | Mixes UTC, local browser time, and ET | **Not Run** (runtime) |
| TC-22 | CSV Export (SEC-18) | Employee reason starts with `=SUM(1,1)` | Export CSV from `LeaveManagement.jsx` and open in spreadsheet | Formula string | Neutralized as literal text `'=SUM(1,1)` | Exported raw | **Fail** (static) |
| TC-23 | Deploy Sync (OPS-01) | Fresh build run | Compare root `index.html` asset hash vs `frontend/dist/index.html` | Asset filenames | Matching hashes | Root serves `index-BGW0FBVS.js`; dist has `index-cfl_o4DV.js` | **Fail** (run) |
| TC-24 | Backup & Restore (OPS-02) | Hostinger production DB | Restore latest automated backup into isolated staging DB | Backup snapshot | App boots, logins and counts match | No backups/restore docs in repo | **Not Run** |

---

## 7. Coverage List & Unverified Items

### Reviewed in Full (First-Party Code)
- **Root / Config:** `.htaccess`, `index.html`, `test_dir.php`, `=`, `patch_dtr.js`
- **Backend Config:** `backend/config/cors.php`, `backend/config/database.php`, `backend/config/leave_credits.php`, `backend/config/logger.php`, `backend/update_db.php`, `backend/uploads/sent_emails/.htaccess`
- **Backend API:** `announcements.php`, `auth.php`, `calendar.php`, `chat.php`, `check_db.php`, `check_db_ids.php`, `cron_absences.php`, `dtr.php`, `email_helper.php`, `EmailPdfGenerator.php`, `employees.php`, `fix_absent.php`, `government_ids.php`, `holidays.php`, `leaves.php`, `logs.php`, `mailer.php`, `notifications.php`, `profile.php`, `sent_emails.php`, `setup_chat.php`, `test_db.php`
- **Frontend Config & Entry:** `frontend/package.json`, `frontend/vite.config.js`, `frontend/.oxlintrc.json`, `frontend/.gitignore`, `frontend/index.html`, `frontend/README.md`, `frontend/src/main.jsx`, `frontend/src/App.jsx`, `frontend/src/config/api.js`, `frontend/src/utils/logger.js`
- **Frontend Context & Components:** `ThemeContext.jsx`, `NotificationContext.jsx`, `DashboardLayout.jsx`, `Header.jsx`, `Sidebar.jsx`, `AnnouncementPopup.jsx`, `FloatingEmail.jsx`, `CustomWeekPicker.jsx`
- **Frontend Pages:** `Login.jsx`, `AnnouncementsPage.jsx`, `AnnouncementEmailOptions.jsx`, `ApprovalRequestsPage.jsx`, `CalendarPage.jsx`, `MyRequestsPage.jsx`, `RecycleBinPage.jsx`, `ScheduleTrackerPage.jsx`, `ChatPage.jsx`, `DashboardCharts.jsx`, `dashboardUtils.js`, `DtrDashboardPage.jsx`, `EmployeeDashboardView.jsx`, `AdminDtrPage.jsx`, `DtrPage.jsx`, `FixedDtrPage.jsx`, `SummaryDetailModal.jsx`, `EmployeeManagement.jsx`, `LeaveManagement.jsx`, `LeaveTracker.jsx`, `ProfilePage.jsx`, `SentEmailsPage.jsx`, `SystemLogsPage.jsx`

### Partially Reviewed
- `u416162286_ems_db (1).sql` — Reviewed header, all `CREATE TABLE` definitions, primary/unique keys, indexes, and foreign key constraints. **Skipped `INSERT INTO` rows** to avoid printing real PII, chat content, or password hashes.
- `frontend/package-lock.json` — Checked exact versions for vulnerable dependencies and core libraries via `node` and `npm audit --omit=dev`.
- `backend/api/PHPMailer/*` — Checked version (`7.1.1`) and presence in repo; vendored third-party library not audited line-by-line.

### Skipped (with Reason)
- `frontend/src/**/*.css`, `frontend/src/index.css`, `frontend/src/App.css`, `frontend/src/styles/mobile/*.css` — Presentation stylesheets; out of scope for security/backend logic audit.
- `assets/*` (92 files), `frontend/dist/*`, `frontend/node_modules/*` — Build outputs / third-party dependencies (root `assets/` count & `frontend/dist/index.html` checked).
- `img/*`, `frontend/img/*`, `frontend/public/img/*`, `backend/uploads/gov_ids/*`, `frontend/src/assets/*` — Binary image assets (filenames, locations, and Git tracking verified).
- `scratch/*.py` (14 scripts) — One-off development patching scripts (flagged as exposed webroot artifacts in SEC-09).
- `.agents/`, `.claude/` — Assistant skill definitions, not application code.
- `frontend/bun.lock` — Secondary lockfile (npm `package-lock.json` audited).

### Checks Executed vs. Not Run / Unverified
- **Executed:**
  - `php -l` on all 28 first-party PHP files → **28/28 Pass** (PHP 8.2.12).
  - Case-sensitive import check across `frontend/src/` and backend PHP `require`/`include` paths → **Pass**.
  - `npm.cmd run lint` (`oxlint`) → **Fail** (1 error in `ProfilePage.jsx:216`, 142 warnings).
  - `npx.cmd vite build` (output to isolated scratch dir) → **Pass** (1.69s, chunk size warning >500 kB).
  - `npm.cmd audit --omit=dev` → **Fail** (5 High, 1 Moderate).
  - `git ls-files` secret/artifact tracking check → Confirmed sensitive files tracked in Git.
- **Could Not Verify (Static / Local Audit Only):**
  - Live Hostinger server config (Apache version, PHP web/cron version, SSL/TLS certs, HTTPS redirect, real `.htaccess` overrides, directory permissions, `display_errors` in live `php.ini`).
  - Whether Hostinger automated backups exist and whether a restore succeeds.
  - Runtime dynamic tests (concurrency/race conditions, end-to-end browser UI flows, real SMTP delivery, real database query plans/`EXPLAIN`).
  - Whether hardcoded credentials or the SQL dump have already been leaked externally or pushed to a public remote.

---

## 8. Prioritized Fix Plan

### Phase 0 — Immediate Containment (Day 1, Do Before Anything Else)
1. **Rotate compromised secrets immediately:** Hostinger MySQL password (`database.php`) and all 3 Google Workspace App Passwords (`email_helper.php`).
2. **Remove exposed sensitive files from webroot & Git:** Delete `u416162286_ems_db (1).sql`, `.git/` (from webroot deploy), `test_dir.php`, `=`, `patch_dtr.js`, `scratch/`, and all debug PHP scripts (`check_db.php`, `check_db_ids.php`, `fix_absent.php`, `setup_chat.php`, `test_db.php`, `update_db.php`). Move `cron_absences.php` outside webroot (CLI-only).
3. **Lock down `.htaccess` immediately:** Block dotfiles (`.git`, `.env`), `*.sql`, `*.bak`, `*.log`, `backend/config/`, `backend/uploads/`, enable `Options -Indexes`, force HTTPS, and add security headers.
4. **Move government IDs out of webroot** (`img/gov_ids/`, `backend/uploads/gov_ids/`) and revoke/remove them from Git history; add root `.gitignore`.
5. **Purge secrets and SQL dumps from Git history** (`git filter-repo` / force-push coordinated with team).

### Phase 1 — Authentication, Authorization & Upload Security (Week 1)
6. **Build centralized `bootstrap.php` + auth middleware:** Environment-variable config (no hardcoded creds), `display_errors = 0`, server-side error logging, strict CORS origin allowlist, PHP sessions (`HttpOnly`, `Secure`, `SameSite=Lax`) or signed expiring JWTs, logout endpoint, CSRF tokens, rate limiting, generic login errors, password strength rules.
7. **Enforce server-side RBAC & ownership checks** on every endpoint in Section 4; derive actor ID strictly from session; stop returning `password_hash` from `auth.php`; remove `rememberedPassword` and plaintext password storage in `localStorage`.
8. **Harden all file uploads** (`government_ids.php`, `profile.php`, `employees.php`, `mailer.php`): strict extension + `finfo` MIME validation, size limits, random filenames, `0755` permissions, private storage served via authenticated download proxy.
9. **Add `RoleProtectedRoute` & safe `getCurrentUser()`** + Error Boundary + 404 fallback in `App.jsx`.
10. **Enforce HTTP methods & CSRF** (convert `dtr.php?action=delete_record` from `GET` to `DELETE`/`POST`).

### Phase 2 — Data Integrity & Critical Bug Fixes (Week 2)
11. **Fix confirmed crashes/bugs:** `dateStr` undefined in `AdminDtrPage.jsx:2138`; conditional `useEffect` in `ProfilePage.jsx:216`; local gov ID path mismatch in `government_ids.php`; `ot_rate` wipe in `EmployeeManagement.jsx:316`; Fixed-employee daily vs weekly earnings calculation.
12. **Replace runtime DDL with versioned SQL migrations** matching all live tables, columns, FKs, and indexes (fix `users.leave_credits` decimal precision, add `events` uniqueness & missing indexes, remove global `UPDATE` on `leaves.php` GET and `dtr.php` GET).
13. **Wrap multi-step writes in transactions** with row locking (`FOR UPDATE`) for leave credit checks, reschedule/cancel approvals, and leave↔event conversions; use DB row `user_id` (not client payload); enforce `COALESCE(is_deleted, 0) = 0` everywhere.
14. **Switch user deletion to soft-delete** and change historical table FKs from `ON DELETE CASCADE` to `RESTRICT`; move `editedGrandTotals` from `localStorage` into MySQL; fix audit logging actor attribution and remove unauthenticated `POST /api/logs.php`.
15. **Sanitize rich HTML** in `email_helper.php` (HTML Purifier), serve archived HTML/attachments as `attachment` with CSP `sandbox`, and neutralize CSV formula injection across all CSV exports.

### Phase 3 — Dependencies, Performance & Production Readiness (Week 3)
16. **Update vulnerable npm packages** (`axios`, `react-router-dom`, `jspdf`/`dompurify`, `recharts`/`es-toolkit`), confirm clean `npm audit --omit=dev`.
17. **Clean build/deploy pipeline:** Rebuild `frontend/dist/`, wipe stale files in `assets/`, add `no-cache` headers for `index.html`, code-split routes with `React.lazy()`.
18. **Standardize timezone handling** (`America/New_York` helper across frontend & backend), add pagination to `dtr.php`, `logs.php`, `sent_emails.php`, `leaves.php`, and `calendar.php`, consolidate/pause background polling.
19. **Remove dead code & orphan endpoints** (`DtrPage.jsx`/`FixedDtrPage.jsx` dead admin code, `ProfilePage.jsx` dead gov ID handlers, orphan PHP endpoints) and resolve `oxlint` warnings.
20. **Verify Hostinger PHP 8.2+, configure automated daily backups + perform a tested restore drill**, set up uptime/error monitoring, add root `README.md` (setup/deploy/rollback), and add automated tests covering every test case in Section 6.
