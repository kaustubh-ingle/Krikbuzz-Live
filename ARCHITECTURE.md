# Krikbuzz Live — Architecture

This document describes the current repository foundation and the intended architecture for the product. **A component or flow marked “planned” is a design target, not a claim that it is already implemented.** Update the implementation-status sections as features are built and tested.

## 1. Architecture at a glance

Krikbuzz Live is intended to be an India-focused cricket match centre. The target system separates the web experience, API/business logic, durable match data, realtime delivery and AI-assisted features.

### Target logical architecture

```mermaid
flowchart TB
    FAN[Fan browser / mobile web]
    ADMIN[Admin operator]
    WEB[Next.js web application]
    API[NestJS API]
    WS[WebSocket gateway]
    DB[(PostgreSQL)]
    REDIS[(Redis)]
    AI[AI provider / AI service]

    FAN --> WEB
    ADMIN --> WEB
    WEB -->|HTTPS / JSON| API
    WEB <-->|WebSocket| WS
    API --> DB
    WS --> DB
    API <--> REDIS
    WS <--> REDIS
    API -->|async jobs / verified context| AI
    AI -->|commentary / answer| API
```

This diagram is the **planned runtime topology**. The current codebase has the Next.js and NestJS scaffolds, Prisma/PostgreSQL integration, PostgreSQL and Redis Compose services, and a CI workflow. The WebSocket gateway, feature APIs, Redis application integration and AI integration are not implemented yet.

## 2. Current repository architecture

### Web application — `apps/web`

- Next.js 16 application using React 19 and TypeScript.
- The current home page is still the default Next.js starter page.
- No match-centre screens or API integration have been implemented yet.

### API — `apps/api`

- NestJS 12 application using TypeScript.
- `main.ts` bootstraps the Nest application.
- `AppModule` currently registers the basic controller/service, the Nest observe module and `PrismaModule`.
- `PrismaService` creates a Prisma client using the PostgreSQL driver adapter and reads `DATABASE_URL` from the environment.
- The current controller exposes the starter root route. Authentication, match, ball, prediction, chat and Ask Match controllers are future work.

### Data layer

- PostgreSQL 17 is configured as the durable local database.
- Prisma 7 schema and an initial migration are checked in.
- Redis 7 is configured as a local Compose service. The application does not yet use Redis for caching, pub/sub, queues or WebSocket fan-out.

### Local infrastructure and CI

- Root `docker-compose.yml` starts PostgreSQL and Redis with health checks.
- PostgreSQL data is persisted in a named Docker volume.
- `.github/workflows/ci.yml` defines separate backend and frontend build jobs for pushes and pull requests targeting `main`.

## 3. Data model

The current Prisma schema defines the following entities.

| Model | Purpose | Important fields / constraints |
|---|---|---|
| `User` | Fan or administrator account | Unique email, password hash, role |
| `Match` | Match identity and current aggregate state | Teams, status, innings, over, legal balls, runs, wickets |
| `Ball` | One delivery event | Match, sequence, innings, over, delivery, runs, extras, legality, wicket |
| `Prediction` | Fan prediction for an innings and over | User, match, innings, over, bucket, points, settled |
| `ChatMessage` | Match-associated fan message | User, match, text, moderation status, timestamp |

### Relationships

```mermaid
erDiagram
    USER ||--o{ PREDICTION : submits
    USER ||--o{ CHAT_MESSAGE : writes
    MATCH ||--o{ BALL : contains
    MATCH ||--o{ PREDICTION : receives
    MATCH ||--o{ CHAT_MESSAGE : contains

    USER {
      string id PK
      string name
      string email UK
      string passwordHash
      UserRole role
    }
    MATCH {
      string id PK
      string teamA
      string teamB
      MatchStatus status
      int currentInnings
      int currentOver
      int legalBalls
      int totalRuns
      int totalWickets
    }
    BALL {
      string id PK
      string matchId FK
      int seq
      int innings
      int overNumber
      int deliveryNumber
      int totalRuns
      boolean isLegal
      boolean isWicket
    }
    PREDICTION {
      string id PK
      string userId FK
      string matchId FK
      int innings
      int over
      PredictionBucket bucket
      int points
      boolean settled
    }
    CHAT_MESSAGE {
      string id PK
      string userId FK
      string matchId FK
      string text
      ChatStatus status
    }
```

The schema enforces:
- Unique user email.
- Unique ball sequence within a match through `[matchId, seq]`.
- One prediction per user, match, innings and over through `[userId, matchId, innings, over]`.
- Indexes to query deliveries by match / innings / over and chat by match / creation time.

The schema is a starting data model. Runtime validation, authorization, transactional updates and business rules must be implemented in the API.

## 4. Planned backend module boundaries

As features are added, keep responsibilities separated into NestJS modules rather than placing all logic in the root controller.

| Module | Responsibility |
|---|---|
| Auth | Signup, login, password hashing, token validation and role checks |
| Matches | Match metadata, current score and match status |
| Ball feed | Persist deliveries, allocate sequence numbers and calculate score state |
| Realtime | WebSocket connections, subscriptions, replay and live fan-out |
| Predictions | Accept, lock and settle over predictions; calculate points and leaderboard |
| Chat | Validate, rate-limit, moderate and broadcast messages |
| AI | Generate commentary and answer match questions from trusted match records |
| Prisma | Database client lifecycle and persistence access |

These are proposed module boundaries; they are not all present in the current source tree.

## 5. Planned ball ingestion and score calculation

A delivery is the canonical event from which the scorecard and live feed are derived.

### Intended write path

```mermaid
sequenceDiagram
    participant SIM as Admin simulator / trusted feed
    participant API as NestJS ball service
    participant DB as PostgreSQL
    participant RT as Realtime gateway
    participant AI as AI commentary worker
    participant FAN as Connected fans

    SIM->>API: Submit delivery
    API->>DB: Transaction: allocate seq, store ball, update match state
    DB-->>API: Commit
    API->>RT: Publish committed ball event
    RT-->>FAN: Deliver ball event
    API-->>AI: Enqueue commentary task
    AI-->>DB: Store generated commentary (planned)
    Note over API,FAN: Live delivery must not wait for AI generation
```

The simulator or trusted ingestion adapter must be authorized on the server. A browser timer must not be the source of truth for match progression.

### Delivery sequence

- Each match has a monotonically increasing integer `seq`.
- The sequence is allocated on the server and persisted with the delivery.
- The database uniqueness constraint on `[matchId, seq]` prevents duplicate sequence values for a match.
- A committed delivery is broadcast only after its database transaction succeeds.
- Clients should deduplicate events by match and sequence.

Sequence allocation and score aggregation must be performed transactionally so concurrent writers cannot produce duplicate sequence numbers or inconsistent score state.

### Cricket scoring rules

- `totalRuns` is the delivery's batter runs plus applicable extras.
- Legal-ball count increases only for legal deliveries.
- Overs are displayed from legal balls, not raw delivery count. For example, 19 legal balls are displayed as 3.1 overs.
- Wickets increment only when the delivery is recorded as a wicket under the applicable scoring rules.
- Run rate is calculated from runs and legal balls faced: `runs × 6 / legalBalls`. It is undefined before any legal ball has been bowled.

The exact handling of wides, no-balls, byes, leg-byes, penalty runs and dismissal types must be encoded and tested in the scoring service before claiming complete scoring support.

## 6. Planned realtime delivery and reconnect

The intended transport is a WebSocket connection scoped to a match. A client reconnects with its last processed sequence number.

### Intended reconnect behaviour

1. Client connects with `matchId` and `since` (the last sequence it has applied).
2. Server establishes a safe live subscription boundary.
3. Server reads and sends all persisted events after `since`, in ascending sequence order.
4. Events arriving while replay is in progress are buffered or otherwise coordinated.
5. Server hands off to live delivery without a gap.
6. Client ignores duplicate sequence numbers and applies only the next expected event.

A naïve “query history, then subscribe” implementation can lose a delivery between the query and subscription. The implementation must explicitly close this race. PostgreSQL remains the source of truth; Redis pub/sub is intended for cross-instance fan-out when multiple API instances are deployed.

## 7. Planned predictions and leaderboard

Prediction rules are intended to be enforced on the server:

- A fan submits one bucket for a particular match, innings and over.
- Allowed buckets are 0–5, 6–10 and 11+ runs.
- The prediction must be submitted before the target over starts.
- Once the over begins, submissions for that over are locked.
- The schema uniqueness constraint prevents a second prediction for the same user / match / innings / over.
- After the over is complete, the system settles predictions and updates points.

Target scoring: 10 points for an exact bucket and 3 points for an adjacent bucket. The leaderboard is derived from settled prediction points. The settlement transaction must be idempotent so retrying it cannot award points twice.

## 8. Planned fan chat and moderation

The intended chat path is:

1. Authenticate the user and verify access to the match room.
2. Validate message length and content.
3. Apply a server-side rate limit of five messages per user per ten seconds.
4. Submit the message for moderation.
5. Reject disallowed content with an appropriate validation response (the product requirement specifies HTTP 422).
6. Persist approved messages and broadcast them to the match room.

The current `ChatMessage` model includes `APPROVED` and `REJECTED` status values. Rate limiting, moderation, persistence endpoints and realtime broadcasting remain to be implemented.

## 9. Planned AI features

AI must be an enhancement to the match experience, not a source of authoritative match facts.

### Ball commentary

- Generate a concise one-line commentary from the committed delivery and verified match context.
- Run generation asynchronously so a slow or unavailable AI provider cannot delay score updates or ball delivery.
- Associate generated commentary with the relevant match and ball sequence.
- Treat generated text as optional enrichment; the structured ball record remains authoritative.

### Ask the Match

- Retrieve relevant match and delivery records from PostgreSQL first.
- Construct the model context only from those retrieved records and clearly scoped statistics.
- Do not let the model invent scores, player statistics or events.
- If the requested information is unavailable in stored data, respond that it is not available rather than guessing.

AI provider credentials must be stored in deployment secrets or environment variables, never in source control.

## 10. Authentication and authorization plan

The database schema contains a `UserRole` enum with `FAN` and `ADMIN`. The API must enforce authorization on the server; hiding UI controls is not a security boundary.

Planned controls include:
- Hash passwords with a modern password-hashing algorithm.
- Validate credentials on login and issue a signed access token.
- Validate the token on protected HTTP and WebSocket connections.
- Restrict match simulation and administrative operations to the ADMIN role.
- Derive the acting user identity from the validated token, not from a user ID supplied in the request body.
- Validate and normalize all incoming request data.

These controls are not implemented merely by defining the role enum or password hash field.

## 11. Reliability, observability and failure handling

Design principles for implementation:

- **Database first:** do not broadcast a delivery before it is durably committed.
- **Idempotency:** make event processing, prediction settlement and retryable jobs safe to repeat.
- **Replayability:** persisted delivery sequence numbers allow clients to recover after disconnects.
- **Graceful degradation:** AI failure must not stop the live score feed.
- **Backpressure:** prevent slow clients or AI jobs from blocking ingestion.
- **Health checks:** expose service health and verify database / Redis dependencies as appropriate.
- **Observability:** use structured logs, request correlation and metrics for ingestion latency, WebSocket delivery, reconnects and AI job failures.

The Nest observe module is currently registered in the API scaffold. Application-specific metrics and operational dashboards have not yet been implemented.

## 12. Local deployment topology

The current Compose file provides the local infrastructure services:

```mermaid
flowchart LR
    API[ NestJS API process ]
    WEB[ Next.js dev server ]
    PG[(PostgreSQL container)]
    RD[(Redis container)]

    WEB --> API
    API --> PG
    API -. planned integration .-> RD
```

- PostgreSQL: local port `5432`, named volume for persistent data.
- Redis: local port `6379`.
- API: configured to read `DATABASE_URL` from `apps/api/.env`.
- Web: Next.js development server, normally on port `3000`.

The Compose file currently starts the data services only; it does not containerize the API or web application.

## 13. CI pipeline

The GitHub Actions workflow currently has two jobs:

1. **Backend:** install API dependencies, generate the Prisma client and build the NestJS application.
2. **Frontend:** install web dependencies and build the Next.js application.

The workflow runs for pushes and pull requests targeting `main`. Build success verifies compilation; it does not establish that unimplemented product features work end to end.

## 14. Implementation roadmap

A sensible implementation order is:

1. Configuration and health checks; reliable API startup and database connectivity.
2. Authentication, password hashing, token validation and role guards.
3. Match and ball persistence, scoring calculations and an admin-only simulator.
4. WebSocket delivery, sequence replay and reconnect correctness.
5. Prediction submission, locking, settlement and leaderboard.
6. Chat persistence, rate limiting, moderation and realtime delivery.
7. Asynchronous AI commentary and grounded Ask the Match.
8. Responsive match-centre UI, accessibility, loading and error states.
9. Deployment hardening, monitoring and end-to-end verification.

Update this roadmap and the status statements as implementation progresses.

---

**Architecture principle:** PostgreSQL is the source of truth for match events and user actions. Realtime transport distributes committed state; Redis supports scaling; AI provides non-authoritative enrichment based on verified data.
