# Security review

Date: 23 December 2026. Compared the code with the threat model: passwords and 2FA, sessions, isolation between users, approval, publishing, tokens, files, links, AI and logs. The review was done with AI help by reading code, searching for risky patterns, running the tests, and breaking rules on purpose. It is not an independent penetration test.

**Result: no open critical or high findings.**

## Found and fixed

| Severity | Finding | Fix |
|---|---|---|
| High | Everyone who used the shared demo account could see the IP addresses of the other visitors, and sign them out | `apps/api/src/routes/account.ts:32`, `:38`, `:46`: a demo visitor sees only their own session and cannot end others |
| Medium | Demo visitors could cause alert emails without end and use up the daily email quota. Then nobody could confirm a new account | `packages/db/src/content-scope.ts:307`: no alerts for the demo account. `packages/core/src/alerts.ts:7`: at most 40 single alerts a day |
| Medium | The sign-up form could send any number of notices to an address that already has an account | `packages/auth/src/auth.ts:86`: shares the limit of 5 emails an hour |
| Medium | No hourly limit for new accounts, and each one sends an email and costs a slow password hash | `packages/auth/src/security-plugin.ts:120`: 20 an hour from one address |
| Medium | Uploads and drawing had only the general request limit, although they use storage and processor time | `apps/api/src/routes/media.ts:39`, `:65`: 15 a minute per user |

Each fix has a test. We removed each one again on purpose, and a test failed every time.

## Open, accepted for this version

| Severity | Finding | Why it is acceptable now |
|---|---|---|
| Medium | The limits per address rely on the `x-real-ip` header from Railway (`apps/web/lib/proxy-request.ts:12`). Its behaviour on the live site has not been confirmed | If it were missing, all visitors would share one limit. Strict, but not unsafe. Check: the Security page of a normal account should show your own address |
| Medium | Many addresses together can still use up the 100 free emails a day | Needs a paid email plan or a CAPTCHA |
| Low | No limit on the total storage per user | Uploads are limited per minute, and storage is cheap. Add a quota before opening the app to many users |
| Low | Styles allow `unsafe-inline` (`apps/web/proxy.ts:10`) | Scripts need a random nonce, and user text is never shown as HTML |
| Low | `npm audit`: 4 moderate reports in `drizzle-kit`, through an old `esbuild` | A development tool only. It is not in the running app, and we do not use its web server |
| Low | Photos keep hidden details such as the place | Written in the limitations |

## What was checked

| Threat | Protection | Test |
|---|---|---|
| Guessing passwords | Argon2id, limits per account and address | `limits.test.ts` |
| Skipping or reusing 2FA codes | No session before the code, each code works once | `auth.test.ts` |
| Requests from another site | Origin check, `SameSite` cookies | `auth.test.ts` |
| Reading another user's data | `userScope`, owner in foreign keys. All routes except health and sign-in call `requireUser` | Cross-user tests for each resource |
| Unapproved or changed posts | Fingerprint of text, file and account, checked again before sending | `content.test.ts`, `publishing.test.ts` |
| Duplicate posts | Unique key, lock, attempt saved first | `publishing.test.ts`, `publishing.int.test.ts` |
| Stolen database | Tokens encrypted with AES-256-GCM, key outside the database | `linkedin-connection.test.ts` |
| Links to internal addresses | Address checked while connecting and after each redirect | `safe-fetch.test.ts` |
| Hostile files | Type by content, limits, separate thread without keys | `files.test.ts` |
| Tricking the AI | Outside text is marked as data, assistant tools only read | `assistant.test.ts`, `ai.test.ts` |
| AI costs | Reserved before each request, two daily caps | `ai.test.ts`, `budget.int.test.ts` |
| Secrets in logs | Redaction, no values in errors | `config.test.ts` |
| Misuse of the demo account | Real publishing refused by API, worker and database | `demo.test.ts`, `real-publishing.test.ts` |

Searches found no raw HTML output, no dynamic code, and no database access from routes outside the data layer.
