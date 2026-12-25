# Project notes

- Dropzone is a Next.js 16 + Better Auth + Drizzle + PostgreSQL app. Auth is handled by Better Auth (`lib/auth.ts`, `app/api/auth/[...all]/route.ts`); `next-auth` / `@auth/core` / `@auth/drizzle-adapter` are installed but not wired up.
- Preview/dev must be launched with `bash scripts/start-local.sh` (not plain `pnpm run dev`). The script installs/starts PostgreSQL 15, creates the `dropzone` role/database, applies `drizzle/0000_init.sql`, and exports `DATABASE_URL`, `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET`. Without it, `/api/auth/*` fails with `ECONNREFUSED 127.0.0.1:5432` and a "Base URL is not set" warning.
- `scripts/start-local.sh` is not executable; invoke it through `bash`.
- The session secret lives outside the project at `~/.config/dropzone/auth-secret`.
- Theme bootstrapping: the inline `themeBoot` script in `app/layout.tsx` sets `data-theme` (and inline CSS vars for the custom theme) on `<html>` before hydration. `<html>` therefore carries `data-theme="dark"` plus `suppressHydrationWarning`; keep both or the React hydration mismatch error returns.
