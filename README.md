# Krikbuzz Live

**A real-time cricket match centre with an AI-assisted fan experience.**

Krikbuzz Live is an India-focused project being developed to bring live match information and interactive fan features into one place. The initial engineering foundation uses a Next.js web application, a NestJS API, PostgreSQL, Prisma and Redis.

> **Development status:** This repository is under active development. The current codebase contains the application scaffolds, database schema and initial migration, local PostgreSQL/Redis configuration, and CI build workflows. Match APIs, authentication, live WebSocket delivery, predictions, chat and AI features are planned work and are not yet implemented.

## Project goals

The intended product experience is to bring together:

- A live cricket scoreboard and ball-by-ball timeline.
- Real-time match updates with reconnect and missed-delivery replay.
- Over-by-over fan predictions and a leaderboard.
- Match-focused fan chat.
- AI-generated ball commentary and a question-and-answer experience grounded in match data.

These are product goals, not a claim that the features are already available in the current build. See [Implementation status](#implementation-status).

## Technology stack

| Area | Technology |
|---|---|
| Web application | Next.js 16, React 19, TypeScript |
| API | NestJS 12, TypeScript |
| Database | PostgreSQL 17 |
| ORM and migrations | Prisma 7 |
| Database driver | `pg` with `@prisma/adapter-pg` |
| Cache / realtime infrastructure | Redis 7 (local service configured; application integration pending) |
| CI | GitHub Actions |

## Repository layout

```text
Krikbuzz-Live/
├── .github/
│   └── workflows/
│       └── ci.yml
├── apps/
│   ├── api/
│   │   ├── prisma/
│   │   │   ├── migrations/
│   │   │   └── schema.prisma
│   │   └── src/
│   │       ├── prisma/
│   │       ├── app.controller.ts
│   │       ├── app.module.ts
│   │       ├── app.service.ts
│   │       └── main.ts
│   └── web/
│       └── app/
├── docker-compose.yml
└── README.md
```

## Current database foundation

The Prisma schema currently defines:

- **User** — account identity, password hash field and FAN / ADMIN role.
- **Match** — teams, match status and current score / innings state.
- **Ball** — delivery-level data, including a per-match sequence number, runs, extras and wicket information.
- **Prediction** — a user's prediction for a match innings and over, with a uniqueness constraint per user / match / innings / over.
- **ChatMessage** — a match-associated user message and moderation status.

The schema and initial migration are present. These models provide the data foundation; they do not by themselves implement the associated API behaviour.

## Getting started

### Prerequisites

- Git
- Node.js (Node 26 is the version currently used for development and CI)
- npm
- Docker Desktop with Docker Compose

### 1. Clone the repository

```bash
git clone https://github.com/kaustubh-ingle/Krikbuzz-Live.git
cd Krikbuzz-Live
```

### 2. Configure the local database password

Create a root-level `.env` file beside `docker-compose.yml`:

```dotenv
POSTGRES_PASSWORD=replace_with_a_strong_local_password
```

This value is required by Docker Compose and must not be committed. The repository's ignore rules exclude local `.env` files.

### 3. Start PostgreSQL and Redis

```bash
docker compose up -d
docker compose ps
```

PostgreSQL is exposed locally on port `5432`; Redis is exposed locally on port `6379`. The Compose file includes health checks and a persistent PostgreSQL volume.

### 4. Configure the API database connection

Create `apps/api/.env`:

```dotenv
DATABASE_URL="postgresql://krikbuzz:YOUR_LOCAL_PASSWORD@localhost:5432/krikbuzz?schema=public"
```

Use the same local password configured in the root `.env` file. Do not commit either environment file.

### 5. Install API dependencies and prepare Prisma

```bash
cd apps/api
npm ci
npx prisma generate
npx prisma migrate dev
```

### 6. Start the applications

In one terminal, from `apps/api`:

```bash
npm run start:dev
```

In another terminal, from `apps/web`:

```bash
npm ci
npm run dev
```

The Next.js development server is normally available at [http://localhost:3000](http://localhost:3000). The API currently starts with its basic NestJS scaffold; application endpoints are still being developed.

## Useful development commands

Run these from the relevant application directory.

**API — `apps/api`**

```bash
npm run build
npm test
npm run test:cov
npx prisma validate
npx prisma migrate status
```

**Web — `apps/web`**

```bash
npm run build
npm run lint
```

## Implementation status

| Area | Current status |
|---|---|
| Next.js and NestJS application scaffolds | Present |
| PostgreSQL and Redis local containers | Configured in Docker Compose |
| Prisma schema and initial migration | Present |
| CI build workflows | Configured |
| Signup, login and server-enforced roles | Not implemented |
| Match and ball APIs | Not implemented |
| WebSocket live feed and replay | Not implemented |
| Prediction submission and scoring | Not implemented |
| Realtime chat and moderation | Not implemented |
| AI commentary and match Q&A | Not implemented |
| Completed responsive match-centre UI | Not implemented |

## Continuous integration

GitHub Actions runs separate backend and frontend jobs on pushes and pull requests targeting `main`. The workflow installs dependencies and builds each application; the backend job also generates the Prisma client.

## Architecture

The current structure and intended evolution of the system are described in [ARCHITECTURE.md](./ARCHITECTURE.md). That document distinguishes existing components from planned runtime flows.

## Security notes

- Never commit `.env` files, database passwords, API keys, access tokens or production credentials.
- Use strong, unique secrets for local and deployed environments.
- The database password in Docker Compose is supplied through the root `.env` file rather than being hardcoded in the Compose configuration.
- Before deployment, configure secrets through the hosting platform's environment-variable manager.

## Contributing

This project is being built incrementally. Before adding a feature, review the current implementation and architecture documentation, keep secrets out of source control, and run the relevant build and test commands.

## License

No open-source license has been added yet. Unless a license is added, the repository is publicly viewable but reuse and redistribution are not automatically granted.
