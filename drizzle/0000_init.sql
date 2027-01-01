-- Tables generated from lib/db/schema.ts (Better Auth tables + app table).
-- Idempotent so it is safe to re-run on an existing database.

CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL DEFAULT false,
  "image" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" text PRIMARY KEY,
  "expiresAt" timestamp NOT NULL,
  "token" text NOT NULL UNIQUE,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now(),
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "account" (
  "id" text PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamp,
  "refreshTokenExpiresAt" timestamp,
  "scope" text,
  "password" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "verification" (
  "id" text PRIMARY KEY,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" timestamp NOT NULL,
  "createdAt" timestamp DEFAULT now(),
  "updatedAt" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "plays" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId" text NOT NULL,
  "data" jsonb NOT NULL,
  "updated" timestamp with time zone NOT NULL DEFAULT now()
);
-- My Library reads one player's saved work newest first.
CREATE INDEX IF NOT EXISTS "plays_userId_updated_idx" ON "plays" USING btree ("userId", "updated" DESC);

-- Team Discussion: shared posts (one board for every player).
CREATE TABLE IF NOT EXISTS "posts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId" text NOT NULL,
  "name" text NOT NULL,
  "body" text NOT NULL,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "posts_createdAt_idx" ON "posts" ("createdAt");

-- Squad teams (Team Discussion): one team per player, joined by a team code.
CREATE TABLE IF NOT EXISTS "teams" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" text NOT NULL UNIQUE,
  "leaderId" text NOT NULL,
  "planningStartedAt" timestamp with time zone,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now()
);
-- Existing local databases were created before the planning stamp existed.
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "planningStartedAt" timestamp with time zone;
CREATE TABLE IF NOT EXISTS "teamMembers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "teamId" uuid NOT NULL,
  "userId" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "ready" boolean NOT NULL DEFAULT false,
  "joinedAt" timestamp with time zone NOT NULL DEFAULT now()
);
-- Existing local databases were created before the ready column was added.
ALTER TABLE "teamMembers" ADD COLUMN IF NOT EXISTS "ready" boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "teamMembers_teamId_idx" ON "teamMembers" ("teamId");

-- Squad chat (Team Discussion): live messages between members of one team.
CREATE TABLE IF NOT EXISTS "messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "teamId" uuid NOT NULL,
  "userId" text NOT NULL,
  "name" text NOT NULL,
  "body" text NOT NULL,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "messages_teamId_createdAt_idx" ON "messages" ("teamId", "createdAt");

-- Shared squad planner: ordered log of map edits made by the members of a team.
CREATE TABLE IF NOT EXISTS "teamPlanOps" (
  "seq" serial PRIMARY KEY,
  "teamId" uuid NOT NULL,
  "opId" text NOT NULL UNIQUE,
  "userId" text NOT NULL,
  "name" text NOT NULL,
  "ops" jsonb NOT NULL,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "teamPlanOps_teamId_seq_idx" ON "teamPlanOps" ("teamId", "seq");
