# Walkthrough notes for the video

Written as each milestone is finished.

## Milestone 0: foundation

**What was built:** a public web app, a private API, a private worker, a database migration, CI and container images.

**Why it is built this way**
- **Three programs, one repository.** The web app shows pages. The API holds the rules. The worker does slow or scheduled work, so a slow job never blocks a user. They share code through `packages/`.
- **Only the web app is public.** Fewer public services means fewer ways in.
- **Settings are checked at startup.** If one is missing, the program stops and names the variable, never its value. See `packages/config/src/env.ts`.
- **Logs remove secrets.** See `packages/config/src/logger.ts` and its tests.
- **Database changes are files.** Each change is a migration in `packages/db/migrations`, applied before a new API version starts.
- **The worker reports that it is alive** every 30 seconds in PostgreSQL. Later, the API uses this to send an alert if the worker stops.
- **The public health page says only `ok` or `unavailable`.** The cause goes to the private log.
- **The laptop needs no database.** PGlite is PostgreSQL inside Node. CI repeats the database test on real PostgreSQL.

## Milestone 1: accounts and security

**What was built:** registration, email confirmation, sign-in, password reset, 2FA with recovery codes, a session list, and the app layout.

**How a sign-in works**
1. The browser talks only to the web app, which passes `/api` requests to the private API. See `apps/web/lib/proxy-request.ts`.
2. The API checks the password. With 2FA on, this gives a short-lived cookie that proves only the first step. It is not a session.
3. A valid code creates the session. Its token lives in a cookie that page scripts cannot read.

**Why it is built this way**
- **Better Auth does the standard parts.** We added what it lacks in `packages/auth/src/security-plugin.ts`. Only the endpoints we use are reachable. See `apps/api/src/routes/auth.ts`.
- **A 2FA code works once.** Each accepted code step is a row with a unique key. If two requests use the same code together, the database accepts only one.
- **Recovery codes are stored as keyed hashes.** Someone who copies the database cannot use them.
- **Turning off 2FA needs the password and a code**, so an open laptop is not enough.
- **Links put the token after `#`.** Browsers do not send that part to servers, so it stays out of logs. A button confirms the email, so scanners that open links do not use it up.
- **Same answer for known and unknown emails**, so nobody can find out who has an account.
- **Limits count the account and the address together.** An attacker is blocked, but the real user can still sign in from elsewhere.
- **User data goes through `userScope(db, userId)`.** See `packages/db/src/user-scope.ts`. The user ID always comes from the session.
- **Account emails are sent by the API, not the worker.** The links contain secrets, and this keeps them out of Redis.

**How we know the tests work:** we removed six protections one at a time in a copy of the code. Each time, at least one test failed.
