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

## Milestone 2: brand, posts, approval and calendar

**What was built:** the brand profile, a searchable knowledge base, a post editor with preview and earlier versions, approval, scheduling and a calendar.

**The life of a post**

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> PendingApproval: send for approval
  PendingApproval --> Draft: reject
  PendingApproval --> Scheduled: approve with a time
  Scheduled --> PendingApproval: edit the text
  Scheduled --> Draft: unschedule
  Scheduled --> Published: worker (milestone 3)
  Scheduled --> Failed: worker (milestone 3)
  Failed --> Draft: edit the text
```

**Why it is built this way**
- **The rules are in one place,** `packages/core/src/posts.ts`. The screen only offers buttons. The server decides.
- **Approval is tied to a fingerprint** of the text, media and target account. See `content-hash.ts`. The browser sends back the fingerprint of what the user saw. If the post changed in another tab, approval is refused.
- **Editing cancels approval. Moving the time does not,** because the content is the same.
- **Each action locks the post first,** so two clicks at the same moment cannot both succeed.
- **Every change raises a revision number,** so an old browser tab cannot overwrite newer text.
- **Times are stored as exact moments** and shown in the user's time zone. A time that is skipped when clocks go forward is refused. See `time.ts`.
- **Search uses PostgreSQL.** It finds different forms of a word, such as "automating" and "automated". No extra search service is needed.
- **The database also protects ownership.** A version can only belong to a post of the same user.
- **Posts are shown as plain text,** so nothing written in a post can run as code.

**How we know the tests work:** we removed six rules one at a time in a copy of the code. A test failed each time.

## Milestone 3: scheduler and publishing

**What was built:** a scheduler, a publishing engine with a mock LinkedIn, safe retries, and email alerts.

**How a post goes out**
1. Every 30 seconds the worker asks PostgreSQL which approved posts are due. See `apps/worker/src/sweep.ts`.
2. It puts their IDs in a Redis queue. If Redis loses them, the next round finds them again.
3. A worker locks the post, checks the approval fingerprint again, and saves an attempt. Only then does it send. See `packages/core/src/publishing.ts`.
4. It saves the result.

**What happens when something goes wrong**

| Problem | What we do |
|---|---|
| LinkedIn is busy (429) | Wait as long as it asks, then try again, at most 5 times |
| LinkedIn refuses the content | Failed. The user can edit it or try again |
| No answer, an error during the call, or a worker crash | Outcome unknown. Never sent again until the user confirms that they checked LinkedIn |

**Why it is built this way**
- **A duplicate post is worse than a late one.** When we cannot know, we ask a person.
- **The attempt is saved before the call,** so a crash always leaves a trace.
- **One approval can lead to one publication only.** The database enforces this with a unique key.
- **Redis carries IDs, not decisions.** Queueing the same post many times is harmless.
- **The demo account can only use the mock.** Real publishing is off until milestone 5.
- **The API watches the worker,** because a stopped worker cannot report itself. The worker reports only after a successful round, so a stuck worker is noticed too.
- **Alerts have no post text or names,** and at most 10 go out each hour, then one summary.

**For the demo:** these tags in a post make the mock simulate a problem: `#mock-fail`, `#mock-busy` and `#mock-timeout`.

**How we know the tests work:** we broke eight rules one at a time in a copy of the code. Seven were caught at once. The eighth showed a missing check, which we added.
