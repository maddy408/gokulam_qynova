# Gokulam Finance

## Database & Deployment Guidelines

### 1. Database Schema & Migration Protocol
Whenever any database structure or data change is required (such as `CREATE`, `ALTER`, `INSERT`, `UPDATE`, or `DELETE`):
- **Create Migration File**: Always create a new SQL file inside the `migrations/` directory.
  - **Filename Format**: `YYYYMMDD_HHMMSS_relevant_name.sql` (e.g., `20260919_180000_add_nominee_columns.sql`).
- **Update Base Schema**: Update [backend/src/schema.sql](file:///c:/Qynova%20systems/gogulam-finance/backend/src/schema.sql) and [php-backend/api/schema.sql](file:///c:/Qynova%20systems/gogulam-finance/php-backend/api/schema.sql) to keep master schemas in sync.
- **Git Push**: Commit and push the migration file to Git immediately.

### 2. Mandatory Deployment Protocol
Before executing any deployment:
- **Push to Git First**: All local changes, migrations, and bug fixes MUST be committed and pushed to Git (`git push origin dev`) **BEFORE** deploying.
- **Environment-Specific Deployment**:
  - **Deploy to DEV only**: `python scratch/deploy_all.py dev`
  - **Deploy to PROD only**: `python scratch/deploy_all.py prod`
  - **Auto-detect Branch**: `python scratch/deploy_all.py` (Deploys to DEV if on `dev` branch, or PROD if on `main` branch).

---

## Project Structure
- `frontend/` - React + Vite Frontend Application
- `backend/` - Node.js Express API Backend
- `php-backend/` - PHP REST API Backend (for cPanel production hosting)
- `migrations/` - SQL migration files (`YYYYMMDD_HHMMSS_relevant_name.sql`)
- `scratch/` - Local deployment scripts (`deploy_all.py dev` / `deploy_all.py prod`) and development workspace (ignored in Git)

