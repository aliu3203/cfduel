# cfduel

codeforce dueling app

## Layout

- `backend/` — Express API (Node.js, PostgreSQL)
- `frontend/` — React app (Vite)
- `docs/` — API documentation ([`openapi.yaml`](docs/openapi.yaml))

## How it works
<!-- [GenAI] Andrew: Prompt: The duel history search feature is implemented in backened/src/controllers/duel.js,
essentially it receives a username that the current authenticated user wants to search past duels with. I would like
to generate the mermaid code for a sequential UML diagram that communicates between actor, frontend, backend, and PostgreSQL
-->

### Duel history search

```mermaid
sequenceDiagram
    actor U as User
    participant F as Frontend
    participant B as Backend
    participant DB as PostgreSQL

    U->>F: Set filters, click Search
    F->>B: GET /api/duel/history?filters (JWT cookie)
    B->>B: Verify JWT, validate filters
    alt invalid auth or filters
        B-->>F: 401 / 400 {error}
    else valid
        B->>DB: Has user finished any duel?
        B->>DB: Finished duels matching filters, newest first
        DB-->>B: rows
        B-->>F: 200 {duels, playedBefore}
    end
    F-->>U: Win/loss/draw cards, or "no duels" message
```
![Duel State Machine](images/duel-state-machine.png)

## Prerequisites

- Node.js 22+
- PostgreSQL 16 (Homebrew on macOS recommended):
  ```bash
  brew install postgresql@16
  brew services start postgresql@16
  ```

## Backend

All commands in this section run from `backend/`.

### Setup

#### Mac
```bash
cd backend
npm install
cp .env.example .env          # then replace USER with your macOS username (run `whoami`)
createdb cfduel
psql -d cfduel -v ON_ERROR_STOP=1 -f migrations/001_users.sql
psql -d cfduel -v ON_ERROR_STOP=1 -f migrations/002_duels.sql
psql -d cfduel -v ON_ERROR_STOP=1 -f migrations/003_cf_verifications.sql
psql -d cfduel -v ON_ERROR_STOP=1 -f migrations/004_duel_requests.sql
psql -d cfduel -v ON_ERROR_STOP=1 -f migrations/005_messages.sql
```

#### Windows
```bash
cd backend
npm install
cp .env.example .env
# Set DATABASE_URL in .env
docker run --name cfduel-postgres -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=cfduel -p 5432:5432 -d postgres:16 # first time only!
docker start cfduel-postgres # only for subsequent sessions
docker exec -i cfduel-postgres psql -U postgres -d cfduel -v ON_ERROR_STOP=1 < migrations/001_users.sql
docker exec -i cfduel-postgres psql -U postgres -d cfduel -v ON_ERROR_STOP=1 < migrations/002_duels.sql
docker exec -i cfduel-postgres psql -U postgres -d cfduel -v ON_ERROR_STOP=1 < migrations/003_cf_verifications.sql
docker exec -i cfduel-postgres psql -U postgres -d cfduel -v ON_ERROR_STOP=1 < migrations/004_duel_requests.sql
docker exec -i cfduel-postgres psql -U postgres -d cfduel -v ON_ERROR_STOP=1 < migrations/005_messages.sql
```

After copying .env.example to .env, set JWT_SECRET to a randomly generated secret. The backend will not start without it.

Generate a secret using:
```
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

For Windows, the database connection string is DATABASE_URL=postgres://postgres:postgres@localhost:5432/cfduel. 
Change FRONTEND_ORIGIN to the origin you use in development/deployment (eg 127.0.0.1:5173).

**Ensure that the url does NOT contain a trailing /, as this will cause an invalid URL access.**

### Resetting the database (local development only)

**WARNING: The following commands permanently delete ALL data in the local `cfduel` database, including users, duels, and other records. Only use these commands for local development/testing. Never run them against a production or shared database. Return to setup after these commands have been performed.**

#### Mac

```bash
dropdb cfduel
createdb cfduel
```

#### Windows (Git Bash + Docker)

```bash
docker start cfduel-postgres
docker exec cfduel-postgres dropdb -U postgres cfduel # 
```

**Note:** Stop your backend server before resetting the database. Active connections can prevent `dropdb` from succeeding.

These commands reset only the `cfduel` database, not `cfduel_test` or other PostgreSQL databases.

### Dev accounts (local development only)

`seed.sql` adds three accounts you can log in with right away, plus a few sample duels between them:

| Username | Password      | Rating |
| -------- | ------------- | ------ |
| `alice`  | `password123` | 1030   |
| `bob`    | `password123` | 985    |
| `carol`  | `password123` | 1000   |

Load them after running the migrations (and again after resetting the database):

```bash
psql -d cfduel -v ON_ERROR_STOP=1 -f seed.sql                                          # Mac
docker exec -i cfduel-postgres psql -U postgres -d cfduel -v ON_ERROR_STOP=1 < seed.sql  # Windows
```

It is safe to run more than once: it resets these accounts' passwords and adds each missing sample duel. Each account has a real Codeforces handle linked, so they can start duels right away.

**Never run `seed.sql` against a production or shared database.** The passwords are public.

To be logged in as two users at once, use two separate browser sessions, such as a normal window and a private/incognito window, or two different browsers. Tabs in the same browser share the login cookie, so logging in as `bob` in a second tab logs `alice` out.

### Running the server

```bash
npm start                     # http://localhost:3000 
```

The API is documented in [`docs/openapi.yaml`](docs/openapi.yaml).

While the server is running, it checks active duels against Codeforces every 5 seconds and ends a duel as soon as a player solves the problem or the time limit (2 hours) runs out, updating both players' ratings.

### Testing duels without Codeforces (local development only)

To finish a duel without submitting real solutions on Codeforces, start the server in mock mode:

```bash
npm run dev:mock              # same as npm start, but duel results come from fake submissions
```

Set up and start a duel in the UI as usual (for example `alice` vs `bob`). Starting a duel still picks a problem using the real Codeforces API. Then fake a submission for one of the players:

```bash
curl -X POST localhost:3000/api/dev/mock-submission \
  -H 'Origin: http://localhost:5173' -H 'Content-Type: application/json' \
  -d '{"username":"bob"}'
```

The `Origin` header is required; without it the request is rejected with a 403. The submission goes to the problem of that player's active duel, and the duel ends within about 5 seconds.

| To test                                  | Request body                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| An accepted solve (the player wins)      | `{"username":"bob"}`                                                         |
| A wrong answer (doesn't count)           | `{"username":"bob","verdict":"WRONG_ANSWER"}`                                |
| A submission still being judged          | `{"username":"bob","verdict":"TESTING"}`, then send `OK` or `WRONG_ANSWER` for `bob` to finish judging it |
| A submission at a specific time          | `{"username":"bob","at":"2026-11-29T20:15:00Z"}` (same second for both players = draw; after the time limit = doesn't count) |

```bash
curl localhost:3000/api/dev/mock-submissions                                          # list fake submissions
curl -X DELETE localhost:3000/api/dev/mock-submissions -H 'Origin: http://localhost:5173'  # clear them
```

To test a duel running out of time without waiting 2 hours, shorten the active duel's time limit:

```sql
UPDATE duels SET duration_seconds = 60 WHERE status = 'active';
```

Fake submissions are kept in memory and disappear when the server restarts. The `/api/dev` routes only exist in mock mode, and the server refuses to start with `CF_MOCK=1` when `NODE_ENV=production`. See [`backend/src/routes/dev.js`](backend/src/routes/dev.js) for details.

### Running tests

Tests use a separate database, `cfduel_test`, which they wipe and rebuild on every run.

Create `backend/.env.test` (gitignored), with `USER` replaced by your username (postgres for windows):

```env
DATABASE_URL=postgres://USER@localhost:5432/cfduel_test
NODE_ENV=test
JWT_SECRET=your-test-jwt-secret
```
Then:

```bash
npm test                      # all tests
npm run test:unit             # unit tests only (no database needed)
npm run test:integration      # integration tests only (Postgres must be running)
```
## Frontend

```bash
cd frontend
npm install
npm run dev
```

### Summary (full running instructions for Windows)
```bash
cd frontend
npm run dev
```

Make sure Docker Desktop is running, then:
```bash
cd backend
docker start cfduel-postgres
node --watch --env-file=.env src/server.js  # --watch to restart on change
```

## Playwright end-to-end tests

The login and duel history tests use Alice's sample account and finished duels. Complete the [backend setup](#setup), then load [the sample data](#dev-accounts-local-development-only) into your local `cfduel` database using the command for your platform.

Start the backend with `npm start` in `backend/` and the frontend with `npm run dev` in `frontend/`. Keep both running. The tests open `http://localhost:5173`, so make sure Vite is listening on that port and `FRONTEND_ORIGIN` in `backend/.env` is set to `http://localhost:5173`.

In a separate terminal, run these commands from the repository root.

```bash
npm ci
npx playwright install chromium
npx playwright test --project=chromium
```
