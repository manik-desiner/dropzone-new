# Dropzone

PUBGM / BGMI training hub built with Next.js 16, Better Auth, Drizzle ORM and PostgreSQL.
It includes a Map Planner (Erangel, Miramar, Rondo, Sanhok, Vikendi) with drawing tools,
nested zone circles, knowledge markers and PNG export. All the best players

## Run locally

Requirements: Node.js 20+, pnpm, PostgreSQL 15+.

```bash
pnpm install
```

The app needs a Postgres database. For a quick local database + dev server using the
included script (installs/starts Postgres and applies `drizzle/0000_init.sql`):

```bash
./scripts/start-local.sh
```

Or point it at your own database and run the app directly:

```bash
export DATABASE_URL="postgres://user:password@127.0.0.1:5432/dropzone"
psql "$DATABASE_URL" -f drizzle/0000_init.sql
pnpm dev
```

Open http://localhost:3000.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `BETTER_AUTH_URL` | Public URL of the app (e.g. `http://localhost:3000`), used by Better Auth |

In production (e.g. Vercel) set both in the project settings. `VERCEL_URL` /
`VERCEL_PROJECT_PRODUCTION_URL` are picked up automatically by Better Auth.

## Project layout

- `app/` – pages, server actions, API routes, global styles
- `components/` – UI, including `planner.tsx` (Leaflet map) and `plan.tsx` (planner tools)
- `lib/` – schema (`work.ts`), auth, database, PNG export (`snapshot.ts`), knowledge icons
- `drizzle/` – SQL schema
- `public/maps/` – map images and tiles for the Map Planner
- `scripts/start-local.sh` – local Postgres + dev server launcher
