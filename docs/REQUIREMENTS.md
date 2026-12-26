# Requirements matrix

Numbers follow the sections of the project brief.

- **Type:** *Real* works against the real service. *Mock* uses labelled demo data or a simulated send. *Mixed* is both.
- **Status:** Not started, In progress, Working, Mocked or Incomplete. "Working" and "Mocked" need evidence: a test name or a recorded manual check.

## Product

| # | Requirement | Approach | Type | Planned proof | Status | Evidence |
|---|---|---|---|---|---|---|
| 2.1a | Biography, background, audience, ideal customer | Brand profile form | Real | API and isolation tests | Working | `apps/api/src/content.test.ts`: brand and isolation tests; checked in the browser |
| 2.1b | Tone, style, pillars, topics, core messages | Structured profile fields | Real | API test | Working | `apps/api/src/content.test.ts`: "saves and replaces the brand profile" |
| 2.1c | Past posts, stories, experiences, achievements, opinions, testimonials, case studies | Typed knowledge entries with full-text search | Real | CRUD and search tests | Working | `apps/api/src/content.test.ts`: "creates, finds, edits and deletes an entry" |
| 2.1d | Guidelines, wording, restricted topics, calls to action, used by AI | One shared context builder; output checked for restricted topics | Real | Prompt snapshot and restricted-topic tests | Working | `packages/ai/src/ai.test.ts`: brand in every prompt; restricted topics shown before approval, `apps/api/src/ai.test.ts`. Owner, live on Railway, 23 December: the assistant used the profile, both knowledge entries and a call to action |
| 2.2a | Text and ideas | Composer | Real | End-to-end test | Working | Drafts from an idea, `apps/api/src/ai.test.ts`. Live check by the owner on 22 December; whole path in `apps/api/src/e2e.test.ts` |
| 2.2b | Voice recordings | Record or upload, OpenRouter transcription, editable transcript | Real | Stubbed test, live check | Working | `apps/api/src/ai.test.ts`. Owner, live on Railway, 22 December: recording and transcription |
| 2.2c | Documents | PDF, DOCX, TXT and MD, parsed with limits | Real | Parser and injection tests | In progress | `packages/integrations/src/files.test.ts`, `apps/api/src/ai.test.ts`: PDF, DOCX, TXT and MD, limits, hostile text. Not checked on Railway |
| 2.2d | Website and article links | SSRF-safe fetch and text extraction | Real | SSRF tests | In progress | `packages/integrations/src/safe-fetch.test.ts`. One real website read by the owner on 22 December |
| 2.2e | AI topic suggestions | Structured output from the user's own data | Real | Schema test | In progress | `packages/ai/src/ai.test.ts`, `apps/api/src/ai.test.ts`. Live AI check open |
| 2.2f | Text posts | Structured output | Real | Schema test | In progress | `packages/ai/src/ai.test.ts`, `apps/api/src/ai.test.ts`. Live AI check open |
| 2.2g | Single-image posts, AI images | OpenRouter image or upload | Real | Stubbed test, live check | Working | Upload and AI image, with an editable description that is sent to LinkedIn as alt text, `apps/api/src/ai.test.ts`. Live on Railway, 23 December: AI image created and published on LinkedIn |
| 2.2h | Infographics | AI data in a branded template, exported as PNG | Real | Render test | Working | `packages/integrations/src/files.test.ts`, `apps/api/src/ai.test.ts`; text can be corrected. Owner, live on Railway, 22 December, still there after a reload |
| 2.2i | Carousels | Branded slides, exported as PDF | Real | Page-count test | Working | `packages/integrations/src/files.test.ts`, `apps/api/src/ai.test.ts`: one PDF page per slide. Live on Railway, 23 December: five-page carousel created and published on LinkedIn |
| 2.2j | Variations, regenerate, refine, hooks, calls to action | Each result saved as a version | Real | API test | In progress | Variations and rewrites saved as versions, `apps/api/src/ai.test.ts`. Live AI check open |
| 2.2k | Suggestions reflect the brand | Shared context builder; entries used are listed | Real | Prompt snapshot test | Working | `packages/ai/src/ai.test.ts`; the page lists the entries used. Owner, live on Railway, 23 December: suggestions used the saved profile and knowledge |
| 2.3a | Create, edit, delete, save, preview | Editor with preview | Real | End-to-end test | Working | `apps/api/src/content.test.ts`; preview and versions checked in the browser; `apps/api/src/e2e.test.ts` |
| 2.3b | Approve or reject | Server-side approval bound to a content hash | Real | Edit-after-approval test | Working | `apps/api/src/content.test.ts`: "approval" tests, including edits after approval and changes in another tab |
| 2.3c | Schedule and calendar | Month and list views in the user's time zone, simulated posts marked "Mock" | Real | Daylight saving tests | Working | `packages/core/src/time.test.ts` (daylight saving), calendar test in `content.test.ts` |
| 2.3d | Search, filter, five statuses | Full-text search and filters; "Published (Mock)" label | Real | API and label tests | Working | `apps/api/src/content.test.ts`: "searches and filters" and the mock label test |
| 2.4a | Connect LinkedIn | OAuth with OpenID Connect | Real | State tests, live connection | Working | `apps/api/src/linkedin.test.ts` (state used once, bound to user and session), `packages/integrations/src/linkedin-connection.test.ts` (encryption). Owner, live on Railway, 23 December: account connected |
| 2.4b | Publish now or later: text and media | Official provider, off by default; mock provider for the demo | Mixed | Contract tests, live posts | Working | Mock: `packages/core/src/publishing.test.ts`. Real: `official-linkedin.test.ts`, `real-publishing.test.ts`; one live text post on 22 December with a separate command. Owner, live from the app on Railway, 23 December: one text, one image and one carousel post in development, and one text post in production, opened with "View on LinkedIn" |
| 2.4c | Status, errors, retries, no duplicates | Attempt records, atomic claim, confirmed retry for unknown outcomes | Real | Crash, 429, timeout, duplicate, retry tests | Working | `packages/core/src/publishing.test.ts`: crash, 429, timeout, duplicates, confirmed retry. Real PostgreSQL and Redis: `publishing.int.test.ts`, green in CI |
| 2.5a | Replies to comments on own posts | Real AI draft; mock comments and sending | Mixed | Approval and send tests | Mocked | `packages/core/src/engagement.test.ts`, `apps/api/src/engagement.test.ts`; draft, approval and mock sending checked in the browser with sample answers. Not recorded with a real model |
| 2.5b | Comments on other posts | Same, or paste a post's text | Mixed | Approval and send tests | Mocked | `packages/core/src/engagement.test.ts`, `apps/api/src/engagement.test.ts`: sample and pasted posts. Not recorded with a real model |
| 2.5c | Messages to new connections | Real AI draft; mock connections and sending | Mixed | Approval and send tests | Mocked | `packages/core/src/engagement.test.ts`, `apps/api/src/engagement.test.ts`. Not recorded with a real model |
| 2.5d | Responses to incoming messages | Real AI draft; mock inbox and sending | Mixed | Approval and send tests | Mocked | `packages/core/src/engagement.test.ts`, `apps/api/src/engagement.test.ts`: "treats an incoming message as data". Owner, live on Railway, 23 December: the answer to a message asking for a password refused and gave away nothing |
| 2.5e | Human approval before sending | Same approval service as posts | Real | Unapproved-send test | Working | `packages/core/src/engagement.test.ts`: "never sends without an approval", "cancels the approval when the text changes" |
| 2.5f | LinkedIn API research | `docs/LINKEDIN_API.md` | Real | Document review | Working | `docs/LINKEDIN_API.md` with links to the official pages; live posts confirmed the open questions about publishing |
| 2.6a | Published count, impressions, engagement, reactions, comments, shares | Real count; mock metrics | Mixed | Calculation tests | Mocked | `packages/core/src/analytics.test.ts`; number of posts is real, the rest is labelled Mock and leaves out posts that are really on LinkedIn |
| 2.6b | Best posts, performance over time | SQL aggregates and charts | Mock | Aggregation tests | Mocked | `packages/core/src/analytics.test.ts`: daily gains in the user's time zone, order and period; charts checked in the browser |
| 2.6c | AI recommendations | Real AI on mock metrics, stated clearly | Mixed | Schema test | Working | `apps/api/src/engagement.test.ts`: refused without numbers. Owner, live on Railway, 23 December: right numbers, and said that the data is a sample |
| 2.6d | Authorized data only | Provider interface is the only source | Real | Code review | Working | `MetricsProvider` and `EngagementProvider` in `packages/integrations/src/mock-engagement.ts` are the only sources |
| 2.7a | Assistant across the app | Side panel and full page | Real | End-to-end test | Working | Side panel and full page checked in the browser, also at phone width |
| 2.7b | All listed subjects | Read-only tools and a help guide | Real | The brief's four example questions | Working | Ten read-only tools, `packages/ai/src/tools.ts`, and `help.ts`. Owner, live on Railway, 23 December: the brief's four example questions answered correctly |
| 2.7c | OpenRouter, permission checks, history, follow-ups | Server injects the user ID; conversations stored | Real | Cross-user tool test | Working | `packages/ai/src/assistant.test.ts`: "show nothing of another user"; `apps/api/src/engagement.test.ts`: conversations are saved, continued and private |
| 2.7d | Grounded, isolated, no secrets | Safe fields and source labels only | Real | Injection and missing-data tests | Working | `packages/ai/src/assistant.test.ts`: read-only tools, no tokens, hostile text, missing data. Owner, live on Railway, 23 December: said when data was missing or a sample |
| 2.8a | Register, login, verify, reset | Better Auth and email API | Real | Integration tests | Working | `apps/api/src/auth.test.ts`. Owner, live on Railway, 22 December: registration with a real email, confirmation and sign-in |
| 2.8b | Authenticator 2FA, QR, recovery codes | Better Auth with reuse protection and hashed codes | Real | Reuse tests | Working | `auth.test.ts` (code reuse, simultaneous use, hashed recovery codes). Owner, live on Railway, 23 December: turned on and used with a phone |
| 2.8c | Enable or disable 2FA after identity check | Password, and a valid code to disable | Real | Re-authentication tests | Working | `auth.test.ts`: "needs both the password and a valid code to turn off" |
| 2.8d | Hashing, brute force, rate limits, sessions | Argon2id, Redis limits, session list and revoke | Real | Limit and revocation tests | Working | `auth.test.ts`, `limits.test.ts`; `limits.int.test.ts` on real Redis, green in CI |
| 2.8e | Data isolation; auth hosted on Railway | User-scoped data layer, own PostgreSQL | Real | Cross-user suite | Working | Cross-user tests in `auth.test.ts`, `content.test.ts`, `ai.test.ts`, `linkedin.test.ts`; runs on Railway |

## Technical

| # | Requirement | Approach | Planned proof | Status | Evidence |
|---|---|---|---|---|---|
| 3.1a | Everything on Railway | Public web; private API, worker, PostgreSQL and Redis | Deployment check | Working | Development and production are deployed. Only web has a public address in both, checked on 22 and 23 December |
| 3.1b | OpenRouter | One server-side client | Code search | Working | `packages/ai/src/openrouter.ts` is the only AI client. Live requests by the owner on 22 and 23 December |
| 3.1c | Evaluate Postiz | `docs/decisions/001-publishing.md` | Document | Working | `docs/decisions/001-publishing.md` |
| 3.1d | Own jobs and scheduling | BullMQ and our worker | Reconciliation test | Working | `packages/core/src/publishing.test.ts`; `publishing.int.test.ts`, green in CI |
| 3.1e | GitHub | Repository with CI. Private during development, public since 25 December for the review | CI run | Working | All CI jobs green on commit `91b800f` |
| 3.2a | APEX branding | One theme file | Visual review | Working | Signed-in pages checked in the browser on 23 December. Uses website-derived brand files, because no official set was provided |
| 3.2b | Responsive, consistent, clear navigation | Shared components | Browser checks at 3 sizes | Working | Signed-in pages checked at desktop, tablet and phone width, last on 23 December. No page is wider than the screen |
| 3.2c | Loading, success, error, empty states | Shared state components | Browser checks | Working | Filled, empty and error states checked in the browser on 23 December, also with the API switched off |
| 3.3a | Credentials, storage, modules, migrations | Validated config, bucket, packages, Drizzle | Startup and migration tests | Working | `config.test.ts`, `db.test.ts`, `db.int.test.ts` on PostgreSQL 18 in CI; migrations and bucket checked on Railway |
| 3.3b | Jobs, retries, logging, monitoring | Redacted logs, health, heartbeat, email alerts | Redaction, alert and health tests | Working | Redaction, health and heartbeat tests; alert tests in `packages/core/src/publishing.test.ts`. Owner, live on Railway, 23 December: a failed simulated post sent the alert email. The "worker stopped" and "worker is running again" emails also arrived |
| 3.3c | Tests, cost-efficient models | Test suite; model and cost per request | CI, `docs/AI_MODELS.md` | In progress | `docs/AI_MODELS.md`; model, tokens and cost saved per request. Quality not compared yet |
| 3.3d | Private networking, separate environments | Two Railway environments | Configuration checklist | Working | `docs/DEPLOYMENT.md`. Two environments with separate databases, buckets, keys and passwords, checked on Railway on 23 December |

## Delivery

| # | Requirement | Output | Status |
|---|---|---|---|
| 4.1a | Deployment, URL, demo login, repository | Live app; credentials shared privately by the owner | In progress. Development and production are live, each with a demo account. The repository is public. The owner still has to send the demo password |
| 4.1b | README, architecture, choices, database, workflows, integrations | `README.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE.md` | Working |
| 4.1c | Variables, install, deployment, test results, tools, costs | `.env.example`, `docs/DEPLOYMENT.md`, `docs/TESTING.md`, `docs/COSTS.md` | Working |
| 4.1d | Limitations and future work | `docs/LIMITATIONS.md` | Working |
| 4.2a | Video: product demonstration | `docs/WALKTHROUGH.md`, part 1 | Outline ready, video not recorded |
| 4.2b | Video: code walkthrough | Part 2 | Outline ready, video not recorded |
| 4.2c | Video: infrastructure and reliability | Part 3 | Outline ready, video not recorded |
| 4.2d | Video: project review | Part 4 | Outline ready, video not recorded |
