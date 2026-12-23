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
