# Project Rules for Gokulam Finance

## Database Schema & Migration Rule
- Whenever any database schema change (INSERT, ALTER, UPDATE, DELETE) is performed, ALWAYS create a migration SQL file in `migrations/` with format: `YYYYMMDD_HHMMSS_relevant_name.sql`.
- Update `backend/src/schema.sql` and `php-backend/api/schema.sql` to maintain master schema consistency.
- Always commit and push the migration SQL file to Git.

## Deployment Rule
- To deploy to DEV: MUST be on `dev` branch and MUST run `git push origin dev` BEFORE running `python scratch/deploy_all.py dev`.
- To deploy to PRODUCTION: MUST be on `main` branch and MUST run `git push origin main` BEFORE running `python scratch/deploy_all.py prod`.
- `python scratch/deploy_all.py` without arguments auto-checks branch and enforces pushing to Git before uploading.
- Keep `deploy_all.py` / `deploy.py` in `scratch/` or `.gitignore` and NEVER delete or push deployment secret credentials to Git.

## Database & Data Safety Rules (CRITICAL)
- **Zero Data Loss Policy**: No `TRUNCATE`, `DROP`, or bulk `DELETE` SQL operations are permitted in deployment scripts or routine APIs. Destructive testing files (like `clear_data.php`) are strictly prohibited.
- **Automated Pre-Deploy Backup**: Every time `scratch/deploy_all.py` is executed, it automatically performs a full compressed MySQL backup (`.sql.gz`) via SSH to `/var/www/22567531-c8c4-4146-b2ae-b6c8af1c429d/db_backups/` BEFORE any frontend or backend files are uploaded.
- **Automated Backup Rotation**: To prevent server storage exhaustion, the backup utility retains the latest 15 backups and automatically prunes older files (keeping total disk usage well under ~30 MB).
- **User Files & Uploads Protection**: Customer documents, uploads, images, and attachments (`uploads/`, `images/`, `attachments/`) must NEVER be overwritten, cleared, or deleted during builds or deployments.
- **No Database Resets via Scripts**:
  - Deployments and scripts NEVER reset or clear the database.
  - Automated or script-based database resets are completely disabled. Any structural changes must strictly go through migration SQL files in `migrations/`.
  - **Narrowly Scoped Local Dev Exception**: With explicit user authorization, manual/interactive cleanup of test transaction records in the **local development** `gokulam_finance` database on `localhost`/`127.0.0.1` is permitted only after taking and verifying a full backup, confirming the active database is `gokulam_finance`, preserving `users` and settings, and without dropping tables or modifying schema/production/client data.
