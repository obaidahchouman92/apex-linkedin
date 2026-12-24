# Walkthrough for the video

The first half is an outline for recording, in the four parts that the brief asks for. The second half has background notes for each milestone.

**Before recording:** reset the demo account. Close pages that show keys, such as Railway variables and `.env`. Never open them while recording. Have an authenticator app ready.

## Part 1: product demonstration

Use your own test account for steps 1 to 4, then the demo account.

1. **Register.** Try a short password first, to show the validation. Confirm the email and sign in.
2. **2FA.** Security, turn it on, scan the QR code, save the recovery codes. Do not show your real codes: turn 2FA off and on again afterwards, so the recorded ones stop working. Sign out, then sign in with a code.
3. **Recovery.** Sign in with a recovery code. Try it again to show that it works only once.
4. **Sessions.** Sign in from a second browser and sign it out from the list. Show "Forgot password".
5. **Demo account.** Sign in and show the dashboard, brand profile and knowledge base.
6. **Create with AI.** Write an idea, add a link or document, choose two variations. Point out the knowledge entries that were used.
7. **Media.** Add an infographic or a carousel, and correct one word.
8. **Approval.** Approve and schedule. Then change one word, and show that the approval is gone.
9. **Calendar.** Month and list, time zone, and the "Mock" tag on simulated posts.
10. **Publish.** Approve and publish now. It shows "Publishing", and after about 30 seconds "Published (Mock)", without a reload.
11. **Errors.** Open the failed sample post and show the reason. Publish a post with `#mock-timeout` to show "Check LinkedIn first".
12. **Engagement.** Answer a comment. Then draft an answer to the sample message that asks for a password.
13. **Analytics.** Point out the "Mock" labels, and that real posts are counted but have no statistics. Get recommendations.
14. **Assistant.** Ask the four example questions from the brief, then a follow-up question.
15. **LinkedIn.** Sign in to production with your own account. Show the connection page and a real post, then open it with "View on LinkedIn".
16. **Phone size.** Make the window narrow and open the menu.

## Part 2: code

| Topic | Open | Say |
|---|---|---|
| Structure | `README.md` | Three programs and shared packages |
| Frontend | `apps/web/app/(app)/posts/`, `components/ui.tsx` | Pages show data. The server decides |
| Backend | `apps/api/src/app.ts`, `routes/posts.ts` | Every request: limit, origin, session, then the route |
| Database | `docs/DATABASE.md`, `packages/db/src/schema.ts` | Every row has an owner |
| Isolation | `packages/db/src/user-scope.ts` | The user ID comes only from the session |
| Business rules | `packages/core/src/posts.ts`, `publishing.ts` | Approval is tied to a fingerprint |
| Prompts | `packages/ai/src/prompts.ts` | One place, with a version. Outside text is data |
| Models | `docs/AI_MODELS.md` | A stronger model for writing, a cheap one for short tasks |
| Assistant | `packages/ai/src/tools.ts` | Ten tools that only read. None takes a user ID |

## Part 3: infrastructure and reliability

1. Show the diagram in `docs/ARCHITECTURE.md`, then the Railway project. Only `web` has a public address.
2. LinkedIn: official API, encrypted tokens, off by default. `packages/integrations/src/token-box.ts`.
3. Scheduling: the worker asks PostgreSQL every 30 seconds. Redis can lose everything, and no post is lost.
4. Publishing: the attempt is saved before the call. An unknown result is never repeated without a person.
5. Sign-in: Argon2id, limits, codes that work once. `packages/auth/src/security-plugin.ts`.
6. Tests: run `npm run check`, then show CI on GitHub. `docs/TESTING.md`.
7. Security: `docs/SECURITY_REVIEW.md`. Explain one finding, such as the shared demo sessions.

## Part 4: project review

- **Challenge: LinkedIn closes most of its API.** We tested publishing early with one real post, and built labelled mocks for the rest.
- **Challenge: never post twice.** A timeout does not say whether the post exists. So we save the attempt first and ask a person.
- **Challenge: a shared demo account.** Real publishing is blocked in three places, and visitors cannot see each other's sessions.
- **Challenge: a sign-in library with gaps.** We added single-use codes and hashed recovery codes.
- **Incomplete, limits and next steps:** `docs/LIMITATIONS.md`.
- **Two environments:** development and production have separate databases, files and keys. A push to `main` updates development only.
- **Costs:** about $11 a month for one environment, about $9 more for the second. `docs/COSTS.md`.

---

# Background notes by milestone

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
- **Turning off 2FA and getting new recovery codes need the password and a code**, so an open laptop and a known password are not enough. A stress test found that new recovery codes needed only the password, and we fixed it.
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
- **Times are stored as exact moments** and shown in the user's time zone. A new account takes the time zone of the device once. After that, only the user changes it. A time that is skipped when clocks go forward is refused. See `time.ts`.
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
- **The demo account can only use the mock.** See milestone 5.
- **The API watches the worker,** because a stopped worker cannot report itself. The worker reports only after a successful round, so a stuck worker is noticed too.
- **Alerts have no post text or names,** and at most 10 go out each hour, then one summary.

**For the demo:** these tags in a post make the mock simulate a problem: `#mock-fail`, `#mock-busy` and `#mock-timeout`.

**How we know the tests work:** we broke eight rules one at a time in a copy of the code. Seven were caught at once. The eighth showed a missing check, which we added.

## Milestone 4: AI, sources and media

**What was built:** AI drafts, rewrites, hooks, calls to action and topics; sources from voice, documents, links and notes; AI images, infographics and carousels.

**How a draft is made**
1. The user gives an idea, sources, or both.
2. The server collects the brand profile, up to five matching knowledge entries and the chosen sources. See `packages/ai/src/prompts.ts`.
3. It reserves the highest likely cost. If a daily cap would be passed, it stops with a clear message.
4. It calls OpenRouter and checks the shape of the answer.
5. It saves a post that waits for approval. Other variations become versions of the same post.

**Why it is built this way**
- **AI content always waits for a person.** A rewrite or a new image also cancels an earlier approval, because the approval covers the exact text and file. It also covers the image's description for people who cannot see it. The AI writes that description by looking at the finished image, and the user can correct it.
- **Outside text is data, never instructions.** Sources go into a separate data block, and these AI calls have no tools. Even a successful trick could only change a draft, which a person still reads.
- **Our code draws infographics and carousels.** The AI writes only the words, so the text is sharp, on brand and easy to correct without paying again.
- **Links are checked at the moment of connecting.** A link to a private address is refused, even through a redirect or a changed DNS answer. See `packages/integrations/src/safe-fetch.ts`.
- **Files are read in a separate thread** with a time limit, a memory limit and no access to our keys. See `packages/integrations/src/heavy.ts`.
- **We keep the text of a document or recording, not the file.** Less private data is stored.
- **Images are private.** The API checks the owner on every request.

**For the demo:** `npm run dev` uses fixed sample answers and says so on the page. `npm run dev:live-ai` uses the key in `.env` and costs money.

**How we know the tests work:** we broke ten rules one at a time in a copy of the code. Nine were caught at once. The tenth, the check of redirects to plain IP addresses, needed one more test, which we added.

## Milestone 5: LinkedIn connection and real publishing

**What was built:** Connect LinkedIn, encrypted access, and real publishing of text, images and carousels. Real publishing is off by default.

**How connecting works**
1. The server makes a random value, the state, and saves only its hash with the user and session.
2. The user agrees on LinkedIn's own page. We never see the LinkedIn password.
3. LinkedIn sends the browser back with a code. The server checks the state and deletes it in one step, so it works once, for the same user in the same session.
4. The server exchanges the code for a token and encrypts it at once. See `packages/integrations/src/linkedin-connector.ts` and `token-box.ts`.

**What must be true before a real post goes out**

| Check | Where |
|---|---|
| The switch is on and the user is on the list | API when choosing, worker before sending |
| It is not the demo account | API, worker and database |
| A person approved this exact text, file and account | Worker, just before sending |
| The stored file still has the approved fingerprint | Publisher |
| The connected account is the approved one | Publisher |

**Why it is built this way**
- **The database never holds a readable token.** The key is only in the service settings. Each token is tied to its user, so copying it to another user's row does not work.
- **Only one package can open a token,** right before the request. The browser, the logs and the AI never get it.
- **The LinkedIn account is part of the approval.** Switching from the simulation to LinkedIn, or to another account, needs a new approval.
- **An upload error can be repeated, a post error often cannot.** Before the last request no post exists. After it, we may not know, so we ask a person.
- **The token goes only to LinkedIn.** We check the upload address that LinkedIn returns, and refuse redirects.
- **Posts are visible to connections only,** which limits the damage of a mistake in a test phase.

**How we know the tests work:** we broke 15 rules one at a time in a copy of the code. A test failed each time.

## Milestone 6: engagement, analytics and assistant

**What was built:** AI answers to comments, posts, new connections and messages; analytics with charts and recommendations; an assistant beside every page.

**What is real and what is a mock**

| Part | Real | Mock |
|---|---|---|
| Engagement | AI drafts, approval, pasted posts | Incoming activity and sending |
| Analytics | Number of published posts, all calculations | Impressions, reactions, comments, shares, for simulated posts only |
| Assistant | Answers from the user's own data | Nothing, but it says when the data is a mock |

LinkedIn does not open comments, messages or statistics to an app like ours. The reasons and links are in `docs/LINKEDIN_API.md`. Both mocks sit behind an interface in `packages/integrations/src/mock-engagement.ts`, so a real source could replace them.

**How the assistant answers**
1. The model gets the question and a list of ten tools. See `packages/ai/src/tools.ts`.
2. It asks for the tools it needs. Our server checks the request and runs it for the signed-in user.
3. The model answers from the results. The page shows what it looked at.

**Why it is built this way**
- **The assistant cannot do harm, even if someone tricks it.** No tool writes, sends or publishes. No tool takes a user ID, and none returns a token or a key.
- **Answers use the same approval as posts.** Sending checks the approval itself, so no other code can skip it.
- **Changing a text and changing it back still needs a new approval.**
- **Statistics are stored as running totals per day.** The database calculates what each day added, so a missed day never counts twice. A day starts at midnight in the user's time zone.
- **A problem with statistics never stops publishing.** The worker logs it and tries again.

**For the demo:** choose "Load sample activity" on the Engagement page. One sample message tries to trick the AI into sending a password. Show that the draft ignores it.

**How we know the tests work:** we broke ten rules one at a time. Nine were caught at once. The tenth, an approval that came back when the text was changed back, needed one more test, which we added.

## Milestone 7: demo account, end-to-end test and security review

**What was built:** a demo account with a reset command, one test for the whole path, a security review and the remaining documents.

**How the reset works**
1. It checks that the account has the demo flag. If not, it stops.
2. It deletes the demo user. The database removes everything that belongs to it, including sessions.
3. It creates the account again and fills it through the same rules that real users go through.

**Why it is built this way**
- **All of it is one transaction.** Visitors see the old state or the new one, and the worker never finds a half-made post.
- **The AI costs of the day are kept,** so a reset does not give new budget.
- **A demo visitor sees only their own session.** The login is shared, so the normal list would show other people's addresses.

**How we know the tests work:** we broke nine rules one at a time. A test failed each time.
