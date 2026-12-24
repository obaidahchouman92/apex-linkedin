# Architecture

## Overview

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| W[web: Next.js, public]
  subgraph Railway private network
    W -->|/api requests| A[api: Fastify]
    A --> P[(PostgreSQL)]
    A --> R[(Redis)]
    K[worker] --> P
    K --> R
  end
  A --> B[(Private bucket)]
  K --> B
  A --> O[OpenRouter]
  A --> L[LinkedIn]
  K --> L
  A --> E[Resend email]
  K --> E
```

- **web** shows pages and passes `/api` requests on. It holds no secrets and has the only public address.
- **api** checks who is asking, applies the rules and talks to the AI.
- **worker** finds due posts every 30 seconds, publishes them and sends alerts.
- **PostgreSQL** is the source of truth. **Redis** only carries post IDs and counts requests for the limits.
- **The bucket** holds images and PDFs. Railway reaches buckets over the internet with TLS and keys, so this is the one store outside the private network.

## Technology choices

| Choice | Why | Not chosen |
|---|---|---|
| TypeScript everywhere | One language and shared types between pages, API and worker | Two languages |
| Next.js | Mature, renders on the server, works with a strict content security policy | A page-only app with a public API |
| Fastify | Small and fast, with clear hooks for security checks | API routes inside Next.js, which would put rules in the public service |
| PostgreSQL with Drizzle | Real SQL, typed queries and migrations as files | Prisma, which hides more of the SQL |
| PostgreSQL search | Good enough for one person's knowledge base, with no extra service | A vector database |
| BullMQ on Redis | Known job queue with parallel workers | Timers in memory, which lose jobs on restart |
| Better Auth | Keeps accounts in our own database, as the brief requires | A hosted sign-in service |
| Argon2id | Recommended for password hashing by OWASP | The library's default, scrypt |
| OpenRouter | Required. One key for text, images and voice | – |
| Our own templates (Satori, resvg, pdf-lib) | Sharp, correct text in infographics and carousels | Text inside AI images |
| Direct LinkedIn API | See [decision 001](decisions/001-publishing.md) | Self-hosted Postiz |
| Resend | Email over HTTPS. Railway blocks SMTP on small plans | An SMTP server |
| PGlite in tests and on the laptop | PostgreSQL without Docker | SQLite, which behaves differently |

## Workflows

### From idea to post

```mermaid
sequenceDiagram
  actor User
  participant API
  participant AI as OpenRouter
  participant DB as PostgreSQL
  participant Worker
  participant LinkedIn
  User->>API: Idea and sources
  API->>DB: Read brand and matching knowledge, reserve the cost
  API->>AI: Prompt, with outside text marked as data
  AI-->>API: Draft, checked against a fixed shape
  API->>DB: Save as Pending Approval
  User->>API: Approve this exact text, file and account
  API->>DB: Save approval with a fingerprint, and the time
  Worker->>DB: Find due posts, lock, check the fingerprint again
  Worker->>DB: Save the attempt
  Worker->>LinkedIn: Publish, or simulate
  Worker->>DB: Save the result
```

### When publishing goes wrong

| Case | Result |
|---|---|
| LinkedIn asks us to wait, or a failure before anything was sent | Automatic retry, at most 5 times, with growing pauses |
| LinkedIn refuses the content or the connection ended | Failed, with the reason |
| No answer, or a crash during the call | Unknown. Sent again only after the user confirms that they checked LinkedIn |

A failed or unknown post causes one alert email. If the worker stops, the API sends an alert after 3 minutes.

### Other workflows

- **Engagement:** sample or pasted item, AI answer, approval, simulated sending. The same approval rules as for posts.
- **Statistics:** for simulated posts only, the worker saves one total per post and day, in the user's time zone. After a time zone change it saves them again. Charts show what each day added.
- **Assistant:** the model asks for data through ten read-only tools. The server runs them for the signed-in user only.

## Integrations

| Service | Used for | How it is protected |
|---|---|---|
| LinkedIn | Sign-in and posts | OAuth, encrypted tokens, off by default, only listed accounts |
| OpenRouter | All AI | Server only, daily caps, providers that do not collect data |
| Resend | Account emails and alerts | Send-only key |
| Railway bucket | Files | Private; every download checks the owner |

Each integration sits behind an interface in `packages/integrations` or `packages/ai`, so tests and the demo can replace it.

## Monitoring

- `/health` says only `ok` or `unavailable`. Visitors share one answer for 5 seconds, so it cannot be used to overload the database.
- Logs are structured, with secrets removed.
- The worker reports every 30 seconds. The API emails the operator when it goes silent.
