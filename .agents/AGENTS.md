# Project Rules for Gokulam Finance

## Database Schema & Migration Rule
- Whenever any database schema change (INSERT, ALTER, UPDATE, DELETE) is performed, ALWAYS create a migration SQL file in `migrations/` with format: `YYYYMMDD_HHMMSS_relevant_name.sql`.
- Update `backend/src/schema.sql` and `php-backend/api/schema.sql` to maintain master schema consistency.
- Always commit and push the migration SQL file to Git.

## Deployment Rule
- ALWAYS commit and push all pending changes to Git (`git push origin dev`) BEFORE running deployment scripts.
- To deploy to DEV environment ONLY: `python scratch/deploy_all.py dev`
- To deploy to PRODUCTION environment ONLY: `python scratch/deploy_all.py prod`
- `python scratch/deploy_all.py` without arguments will auto-detect the current Git branch and deploy to DEV (if on `dev` branch) or PROD (if on `main` branch).
- Keep `deploy_all.py` / `deploy.py` in `scratch/` or `.gitignore` and NEVER delete or push deployment secret credentials to Git.

