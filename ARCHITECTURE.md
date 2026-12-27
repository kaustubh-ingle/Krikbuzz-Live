# Krikbuzz Live — Architecture

This document describes the implemented runtime and the boundaries that keep the live score path deterministic. PostgreSQL is the source of truth for matches, balls, predictions and chat. Redis is used for distributed chat throttling and is available for future fan-out work; Socket.IO handles client delivery.

## Runtime topology

```mermaid
flowchart TB
  B[Fan browser / mobile web]
  W[Next.js match centre]
  A[NestJS API]
  G[Socket.IO gateway /ws]
  P[(PostgreSQL)]
  R[(Redis)]
  AI[Optional AI provider]

  B --> W
  W -->|HTTPS JSON| A
  W <-->|Socket.IO path /ws| G
  A --> P
  G --> P
  A --> R
  A -->|async commentary only| AI
```

The API and web containers are defined in `docker-compose.production.yml`. The API exposes `/api/health`, which reports PostgreSQL and Redis readiness separately and returns HTTP 503 if either dependency is unavailable.

## Backend modules

| Module | Implemented responsibility |
| --- | --- |
| Auth | Signup, login, password hashing, JWT validation, role guard and read-only demo viewer token |
| Matches | Match creation for admins and public match metadata reads |
| Balls | Transactional delivery writes, score aggregation and public history reads |
| Realtime | Authenticated match-scoped Socket.IO gateway, replay and event fan-out |
| Predictions | Validated bucket submission, over-start locking, settlement and ordered leaderboard |
| Chat | Persistent approved/rejected messages, moderation, rate limit and realtime broadcast |
| AI | Asynchronous commentary persistence/broadcast and retrieval-grounded Ask the Match |
| Prisma | PostgreSQL client lifecycle and database access |
| Redis | Five-message-per-user-per-ten-seconds throttle with local fallback if Redis is temporarily unavailable |

## Data model

The Prisma schema contains `User`, `Match`, `Ball`, `Prediction` and `ChatMessage`.

- `Ball` has a monotonically allocated per-match `seq` with a unique `[matchId, seq]` constraint. It stores innings, over/delivery numbers, scoring fields, wicket state and optional commentary.
- `Prediction` has a unique `[userId, matchId, innings, over]` constraint. `bucket` is `ZERO_TO_FIVE`, `SIX_TO_TEN` or `ELEVEN_PLUS`; points and settled state are server-owned.
- `ChatMessage` stores both `APPROVED` and `REJECTED` moderation outcomes. Public history filters to approved rows.
- `Match` stores the current score aggregate. Legal-ball count, not raw delivery count, controls the displayed over.

The initial migration contains these constraints and indexes. M3–M7 do not require an unsafe schema rewrite; the safe showcase seed is repeatable and uses a fixed demo match ID without creating an admin credential.

## Ball ingestion and live delivery

1. An admin submits a delivery to `POST /api/matches/:matchId/balls`.
2. `BallsService` validates extras and wicket fields, then uses a serializable Prisma transaction to read the match, allocate the next sequence, create the ball and update aggregate score.
3. Only after commit does it call `BallsGateway.publishBall`. It also schedules commentary and over settlement asynchronously, so provider latency cannot delay the score response or the live ball event.
4. The gateway room is `match:<matchId>`. Every socket must present a verified JWT or the short-lived public demo JWT. The match UUID and match record are validated before joining.

### Replay and reconnect

Clients connect to the Socket.IO path `/ws` with query parameters:

```text
/ws?matchId=<uuid>&since=<last-processed-seq>
```

The gateway registers the session and joins the room before reading history. It replays persisted balls in ascending sequence order. Any live event arriving during replay is stored in the session buffer. After history is sent, the session switches to live mode and a serialized flush reads any persisted gap and emits the next sequence only. The session tracks `lastSeq`, suppresses duplicates and repeats the flush if a concurrent publish arrives. This closes the query-then-subscribe race and ensures replay-to-live has no gap or out-of-order event.

Replay emits the persisted ball payload. Live ball events additionally include the committed score snapshot. Commentary and chat use separate event names so a late AI result cannot reorder the ball feed.

## Predictions and leaderboard

Prediction creation runs in a serializable transaction. The server checks that the match exists, the target innings is current, and no ball exists for the requested over. Once the first ball of that over exists, further submissions are rejected. The database unique constraint handles simultaneous duplicate requests and maps `P2002` to HTTP 409.

After six legal balls, `BallsService` schedules `settleOver`. Settlement re-reads the over inside a transaction, determines its total-run bucket, and marks each unsettled prediction with:

- 10 points for an exact bucket;
- 3 points for an adjacent bucket;
- 0 points otherwise.

The leaderboard aggregates stored points and sorts by points descending, prediction count descending, then name ascending for deterministic ties.

## Fan chat

`POST /api/matches/:matchId/chat` first checks the match and consumes the user’s Redis window key. The limit is five attempts per ten seconds. If Redis is unavailable, a bounded process-local fallback keeps the instance safe while the deployment health check reports Redis failure.

Moderation uses `MODERATION_PROVIDER_URL` when configured and aborts requests at `AI_REQUEST_TIMEOUT_MS`. The provider must return `{ flagged: boolean }`. Without a provider, a small deterministic safety filter is used for the demo. Flagged text is stored as `REJECTED` and returns HTTP 422; it is never passed to `publishChat`. Approved text is stored first, then emitted to the match room. `GET /chat` returns approved history for reconnects.

## AI features

Commentary is a post-commit asynchronous job. It reads the stored ball, sends only that delivery context to an optional provider, normalizes the result to one line, persists it in `Ball.commentary` and emits `ball:commentary`. Provider timeout, malformed output or network failure rejects the job without changing the score feed. With no provider credentials, a transparent fallback sentence is generated directly from the stored batter, bowler, runs, extras and wicket fields.

Ask the Match is intentionally retrieval-first. It loads the match aggregate and ordered balls, answers supported score/wicket/feed questions from those values, and returns an explicit `grounded: false` unknown answer when the records do not contain enough information. It does not fabricate a score, statistic or event.

## Frontend

The Next.js app is a client-side mobile-first match centre. It loads public match, ball, leaderboard and chat endpoints, then obtains a short-lived demo viewer JWT for the authenticated WebSocket. The client keeps the highest processed sequence, deduplicates by sequence, reconnects with `since`, and applies commentary/chat events independently.

The page includes:

- live score and innings/over state;
- reverse-chronological ball feed;
- prediction bucket controls that require a logged-in FAN;
- public leaderboard and persistent chat history;
- moderated fan chat controls for a logged-in FAN;
- grounded Ask the Match;
- loading, empty, error, demo fallback, live and disconnected states;
- semantic headings, labels, buttons, status announcements, keyboard-focus styles and responsive layout.

Admin controls are intentionally not exposed in the public UI. Admin ingestion remains available through the protected API and role guard.

## Deployment and operations

Required production environment variables are documented in `.env.example`, `apps/api/.env.example` and `apps/web/.env.example`. Secrets are injected by the hosting platform. `docker-compose.production.yml` starts PostgreSQL 17, Redis 7, the API and standalone Next.js web container; the API runs `prisma migrate deploy` before boot.

The repository has deployment configuration but no provisioned hosting account or credentials. A real operator must deploy it, seed the showcase match, set a public API/web URL, test the health endpoint and incognito public page, and maintain availability through 31 January 2027. No deployment URL is asserted until that external setup has actually been performed.

## Verification

Backend unit tests cover scoring, auth, M3 replay/concurrency handoff, predictions, settlement, leaderboard ordering, chat moderation/rate limits and AI fallback/provider errors. The integration suite exercises protected prediction/chat POST routes and public leaderboard/chat GET routes through a Nest HTTP application with mocked infrastructure. CI runs backend tests, e2e tests can be run locally, backend/frontend builds and both linters.
