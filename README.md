# WorkTrack DTR System

Employee Daily Time Record (DTR), scheduling, leave management, announcements, and internal messaging system built with **React (Vite)** and **PHP 8.2+ / MySQL (MariaDB)**.

> **Security Status:** Codebase has been remediated following the 2026-12-23 Security & Production-Readiness Audit (`AUDIT_REPORT.md`). Complete the **Mandatory Operator Actions** below before deploying or exposing to the internet.

---

## Mandatory Operator Actions (Do Immediately)

1. **Rotate compromised credentials (cannot be done in code):**
   - Rotate the Hostinger MySQL password for `u416162286_ems_db`.
   - Revoke and regenerate all three Google Workspace SMTP App Passwords (`seth.itcreative@impactproph.com`, `aly@corerxreturns.com`, `finance@corerxreturns.com`).
   - Consider forcing password resets for existing users if the old `.sql` dump or `.git/` was ever publicly accessible.
2. **Purge secrets & historical PII from Git history (coordinate with team):**
   ```bash
   git filter-repo --invert-paths \
     --path "u416162286_ems_db (1).sql" \
     --path "img/gov_ids" \
     --path "backend/uploads/gov_ids" \
     --path "frontend/img/gov_ids" \
     --path "frontend/public/img/gov_ids"
   ```
   Also rotate `APP_KEY`, DB password, and SMTP passwords rather than relying solely on history rewrite.
3. **Verify Hostinger PHP version:**
   - Ensure both web PHP and CLI cron PHP are pinned to **PHP 8.2 or 8.3** in hPanel → PHP Configuration.
4. **Never upload `.git/` or `.env` into public webroot (`public_html`).**
   - Prefer placing environment config outside `public_html` at `../worktrack.env` (automatically loaded by `backend/config/env.php`).
5. **Backups & Restore Drill:**
   - Enable automated daily database + file backups (`backend/storage/`, `backend/uploads/`, `img/profiles/`) in Hostinger.
   - Perform and document a staging restore drill verifying table row counts and login.

---

## Environment Configuration

Copy `.env.example` to `../worktrack.env` (outside `public_html`, recommended) or `.env` (blocked by `.htaccess` and ignored by `.gitignore`), and populate real values:

- `APP_ENV`: `production` or `local`
- `APP_KEY`: random 64-char hex secret (`php -r "echo bin2hex(random_bytes(32));"`)
- `CORS_ALLOWED_ORIGINS`: comma-separated origin allowlist (no wildcard `*`)
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`
- `SMTP_CREDENTIALS_JSON`: JSON map of sender email → `{ password, host, port, secure }`
- `PRIVATE_STORAGE_DIR`: optional absolute path outside `public_html` for government IDs & logs

---

## Database Setup & Migrations

Runtime `ALTER TABLE` / `CREATE TABLE` DDL has been removed from API endpoints. Run migrations explicitly:

- **Fresh database:** Execute `backend/migrations/001_canonical_schema.sql`.
- **Existing database upgrade (BACKUP FIRST):** Review and execute `backend/migrations/002_upgrade_existing_db.sql`.

---

## Scheduled Cron Job (CLI-only)

`backend/cron/cron_absences.php` replaces the old HTTP-exposed script and removes write side effects from `GET /api/dtr.php?action=get_records`.

Schedule daily (e.g., 00:10 AM `America/New_York`):
```cron
10 0 * * * /usr/bin/php /path/to/DTR/backend/cron/cron_absences.php >> /path/to/DTR/backend/storage/logs/cron.log 2>&1
```

---

## Build & Deployment

```bash
cd frontend
npm ci
npm run lint
npm audit --omit=dev
npm run build
```

When deploying to the webroot:
1. Remove old hashed files in root `assets/` before copying fresh `frontend/dist/assets/` and `frontend/dist/index.html`.
2. Ensure `.htaccess` files remain in place at root, `backend/config/`, `backend/storage/`, `backend/cron/`, `backend/migrations/`, `backend/uploads/sent_emails/`, `backend/uploads/announcements/`, and `img/profiles/`.
3. Exclude `.git/`, `frontend/node_modules/`, `frontend/src/`, and `.env` from production uploads.

### Rollback
Keep the previous `frontend/dist/` bundle and DB backup snapshot before each release. Revert by restoring the previous `index.html` + `assets/` directory and backend release tag.

---

## Local Development (XAMPP)

- Place project at `C:\xampp\htdocs\DTR`.
- Start Apache & MySQL, import `backend/migrations/001_canonical_schema.sql` (or upgrade existing DB with `002_upgrade_existing_db.sql`).
- Create `.env` from `.env.example` with `APP_ENV=local`, `DB_USER=root`, `DB_PASS=`, `FORCE_SECURE_COOKIES=false`.
- Run frontend dev server:
  ```bash
  cd frontend && npm run dev
  ```
