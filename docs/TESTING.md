# Tests

## How to run them

```powershell
npm run check
```

This runs types, lint and all offline tests. It needs no internet, keys or database: PostgreSQL runs in memory, and LinkedIn, the AI and email are replaced.

`npm run test:integration` needs real PostgreSQL and Redis. CI runs it on every push.

## Latest results

Laptop with Windows, 23 December 2026:

| Check | Result |
|---|---|
| Offline tests | 325 of 325 passed, in 33 files |
| Types and lint | No errors |
| Production build | Works |

CI repeats this on Linux and Windows, runs the tests on PostgreSQL 18 and Redis 8, builds both container images, and scans for secrets and known weaknesses. The result of each run is on the **Actions** page in GitHub.

## Important cases

| Case | Test |
|---|---|
| The whole path: register, confirm, 2FA, create, approve, schedule, publish (Mock), analytics | `apps/api/src/e2e.test.ts` |
| Sign-in with and without 2FA, used codes, sessions ended | `apps/api/src/auth.test.ts` |
| One user cannot reach another user's data | `auth`, `content`, `ai`, `linkedin`, `engagement` and `assistant` tests |
| Edit after approval | `apps/api/src/content.test.ts` |
| Duplicate jobs, crash, timeout, 429 | `packages/core/src/publishing.test.ts` |
| Two workers at once on a real database | `apps/worker/src/publishing.int.test.ts` |
| Expired LinkedIn access | `packages/integrations/src/official-linkedin.test.ts` |
| Links to private addresses | `packages/integrations/src/safe-fetch.test.ts` |
| Hostile text in a document or message | `apps/api/src/ai.test.ts`, `packages/ai/src/assistant.test.ts` |
| Secrets removed from logs | `packages/config/src/config.test.ts` |
| Demo account and reset | `apps/api/src/demo.test.ts` |

The end-to-end test uses the real API and the real worker code. It does not click through a browser, and it replaces the queue with a direct call. The queue has its own test in CI.

**Do the tests notice mistakes?** At each milestone we broke important rules on purpose, one at a time. When no test failed, we added one.

## Checked by hand

| What | When |
|---|---|
| Registration with a real email, voice, infographic, link on Railway | 22 December |
| LinkedIn connection, and one text, image and carousel post | 22 and 23 December |
| Assistant with the brief's four example questions, recommendations, trick message | 23 December |
| The signed-in pages at desktop, tablet and phone size, with filled, empty and error states | 22 and 23 December, laptop |
| Alert emails after a failed simulated post and after stopping and restarting the worker, on Railway | 23 December |
| Demo account on Railway: reset and sign-in | 23 December |
| 2FA with an authenticator app on a phone, on Railway | 23 December |
| Production on Railway: LinkedIn connection, a real text post, and its "View on LinkedIn" link | 23 December |
| Production on Railway: registration email, AI post, infographic after reload, simulated publishing, demo sign-in | 23 December |

## Not checked yet

- Reading documents on Railway
- Automatic browser tests and load tests do not exist
