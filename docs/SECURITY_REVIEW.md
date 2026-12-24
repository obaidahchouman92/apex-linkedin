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

## Found by the stress test and fixed

On 23 December we attacked the running code on a laptop: random publishing steps, another user's IDs on every route, sign-in guessing, hostile files, parallel AI requests and a short load test.

| Severity | Finding | Fix |
|---|---|---|
| High | With an open session and the password, someone could create new recovery codes and use one to turn off 2FA | `packages/auth/src/security-plugin.ts`: new recovery codes need a code too, like turning 2FA off |
| Medium | A small DOCX could lie about its unpacked size and use up the memory of the API | `packages/integrations/src/zip-size.ts`: we unpack it ourselves and stop at 50 MB |
| Low | The public health page had no limit, and each request reached the database and Redis | `apps/web/lib/health.ts`: visitors share one answer for 5 seconds |
| Low | A post with an unknown outcome could be deleted before the user had checked LinkedIn | `packages/core/src/posts.ts`: deleting asks for the check first, like editing |

Each fix has a test.

## Open, accepted for this version

| Severity | Finding | Why it is acceptable now |
|---|---|---|
| Medium | The limits per address rely on the `x-real-ip` header from Railway (`apps/web/lib/proxy-request.ts:12`). Its behaviour on the live site has not been confirmed | If it were missing, all visitors would share one limit. Strict, but not unsafe. Check: the Security page of a normal account should show your own address |
| Medium | Many addresses together can still use up the 100 free emails a day | Needs a paid email plan or a CAPTCHA |
| Medium | Registration is open, so three accounts at their daily AI cap use up the cap of the whole app. Demo visitors share one cap | The cost stays limited, and everything except AI keeps working. A lower `AI_DAILY_CAP_USER_USD` spreads it over more accounts |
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

**Accepted by the owner on 23 December 2026:** real publishing can be opened to every confirmed account with `LINKEDIN_PUBLISH_ALLOWLIST=*`. Anyone who registers can then post through our LinkedIn app, but only to the LinkedIn account they connected, and only after approving the post. If somebody misuses it, LinkedIn could restrict the app. `LINKEDIN_PUBLISHING_ENABLED=false` stops it for everyone at once.

Searches found no raw HTML output, no dynamic code, and no database access from routes outside the data layer.
