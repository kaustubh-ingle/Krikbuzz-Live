# Krikbuzz Live

Krikbuzz Live is a mobile-first cricket match centre built with Next.js, NestJS, PostgreSQL, Prisma, Redis and Socket.IO. The application combines a live scoreboard, ordered ball replay, over predictions, a moderated fan chat, grounded match questions and asynchronous delivery commentary.

## Implementation status

M1/M2 foundation and authentication, M3 realtime match centre, M4 predictions and leaderboard, M5 fan chat, M6 AI features and M7 frontend are implemented in `main`.

Implemented behaviour includes:

- Public match and ball reads, with admin-only match/ball writes.
- Authenticated `/ws?matchId=<id>&since=<seq>` Socket.IO delivery on path `/ws`.
- Post-commit ball broadcast, ordered replay, reconnect, duplicate suppression and replay-to-live handoff.
- Transactional one-prediction-per-user/match/innings/over rules, over-start locking, settlement and leaderboard ranking.
- Persistent approved/rejected chat, five-message-per-user-per-ten-seconds throttling, configurable moderation and HTTP 422 abuse rejection.
- Asynchronous one-line commentary jobs with an optional provider and deterministic no-secret fallback.
- Ask the Match answers derived only from stored match/ball records, with an explicit unknown response when data is insufficient.
- Responsive public match-centre UI with loading, empty, error and disconnected states. Scoreboard/feed/demo viewing does not require evaluator login; predictions and chat require a fan session.

## Stack

| Layer | Technology |
| --- | --- |
| Web | Next.js 16, React 19, TypeScript, Socket.IO client |
| API | NestJS 12, TypeScript, Socket.IO gateway |
| Data | PostgreSQL 17, Prisma 7 |
| Realtime/rate limit | Redis 7, Socket.IO |
| Tests | Vitest, Supertest, Nest testing utilities |

## Local setup

Prerequisites: Node.js 26, npm, Docker Desktop and Git.

1. Copy the safe examples and set local-only values. Never commit the resulting files.

   ```powershell
   Copy-Item .env.example .env
   Copy-Item apps/api/.env.example apps/api/.env
   Copy-Item apps/web/.env.example apps/web/.env.local
   ```

2. Start PostgreSQL and Redis.

   ```powershell
   docker compose up -d
   ```

3. Prepare the API database and seed the safe showcase match.

   ```powershell
   cd apps/api
   npm ci
   npx prisma generate
   npx prisma migrate dev
   npm run db:seed
   npm run start:dev
   ```

4. Start the web application in another terminal.

   ```powershell
   cd apps/web
   npm ci
   npm run dev
   ```

The web app is available at [http://localhost:3000](http://localhost:3000), and the API at `http://localhost:3001` when using the example environment. The web `.env.local` points to the API with `NEXT_PUBLIC_API_URL`.

## API and realtime contract

Public read endpoints:

- `GET /api/matches`
- `GET /api/matches/:matchId`
- `GET /api/matches/:matchId/balls?since=<seq>`
- `GET /api/matches/:matchId/predictions/leaderboard`
- `GET /api/matches/:matchId/chat`
- `POST /api/matches/:matchId/ask`
- `GET /api/health`

Protected endpoints use `Authorization: Bearer <JWT>`:

- `POST /api/auth/signup` and `POST /api/auth/login`
- `POST /api/matches/:matchId/predictions`
- `POST /api/matches/:matchId/chat`
- Admin-only `POST /api/matches` and `POST /api/matches/:matchId/balls`

The public demo calls `GET /api/auth/demo` to obtain a short-lived, read-only signed viewer token. A WebSocket client connects with Socket.IO using `path: '/ws'`, query parameters `matchId` and `since`, and `auth.token`. The gateway accepts a normal JWT, validates the match UUID and match record, replays persisted balls in ascending sequence order, buffers live publishes during replay, then serializes the handoff. Events are `ball`, `ball:commentary`, `chat:message` and `replay:complete`.

## AI and moderation configuration

No provider credential is included in this repository. Set these values only in the hosting secret manager or an ignored local environment file:

- `AI_PROVIDER_URL` and optional `AI_PROVIDER_API_KEY`: provider receiving a delivery context and returning `commentary` or `text`.
- `MODERATION_PROVIDER_URL` and optional `MODERATION_PROVIDER_API_KEY`: provider receiving `{ text }` and returning `{ flagged: boolean, reason?: string }`.
- `AI_REQUEST_TIMEOUT_MS`: timeout for both provider integrations; default is 3000 ms.

When no provider URL is configured, commentary uses a transparent deterministic fallback from the stored delivery fields and moderation uses a small local abuse-term safety filter. A configured provider timeout or malformed response fails safely; it never delays the score feed or broadcasts a rejected message.

## Production deployment

`docker-compose.production.yml` defines PostgreSQL, Redis, the API and the standalone Next.js web container. It requires real values for `POSTGRES_PASSWORD` and `JWT_SECRET` supplied through the deployment platform, not committed files.

```powershell
docker compose --env-file .env -f docker-compose.production.yml up --build -d
docker compose --env-file .env -f docker-compose.production.yml exec api npm run db:seed
```

The API container runs `prisma migrate deploy` before starting. Configure `WEB_PUBLIC_URL`, `API_PUBLIC_URL`, `WEB_ORIGIN`, `ENABLE_PUBLIC_DEMO`, database/Redis URLs and optional AI provider values in the hosting environment. The health endpoint is suitable for a load balancer/readiness probe and reports PostgreSQL and Redis separately.

This repository contains deployment configuration but no hosting provider account or credentials. Therefore no deployed URL is claimed here. A deployment operator must provision the service, add the secret values, verify `GET /api/health` and the public web page in an incognito browser, and retain the service through 31 January 2027.

## Verification commands

From `apps/api`:

```powershell
npm test
npm run test:e2e
npm run build
npm run lint
npx prisma validate
```

From `apps/web`:

```powershell
npm run build
npm run lint
```

The integration suite uses mocked infrastructure so it is deterministic without local PostgreSQL or Redis. A full deployed smoke test still requires the configured services.

## Security and secrets

Do not commit `.env`, `.env.local`, passwords, JWTs, API keys, private URLs containing credentials or generated secrets. Use the example files as templates only. Public demo tokens are short-lived and read-only for the realtime viewer; admin match/ball ingestion remains role-protected.

## Repository layout

```text
apps/api/src/auth          JWT signup/login, demo viewer and role guards
apps/api/src/matches       match metadata and public read API
apps/api/src/balls         transactional ball ingestion and realtime gateway
apps/api/src/predictions   prediction locking, settlement and leaderboard
apps/api/src/chat          persistent moderated chat and rate limit
apps/api/src/ai            asynchronous commentary and grounded Q&A
apps/api/prisma            schema, migrations and safe showcase seed
apps/web/app               mobile-first match-centre application
docker-compose.production.yml
```
