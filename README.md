# APEX LinkedIn automation platform

A web app that helps a business owner create, approve, schedule, publish and analyse LinkedIn content. AI writes in the user's own style, and a person approves everything before it is sent.

**Status:** all required features work. Parts that LinkedIn does not open to an app like this one use sample data, always labelled "Mock". See [limitations](docs/LIMITATIONS.md).

## What it does

| Area | Features |
|---|---|
| Brand | Profile, tone, topics to avoid, searchable knowledge base |
| AI content | Drafts from ideas, voice, documents and links; images, infographics and carousels; variations and rewrites |
| Posts | Editor with preview and versions, approval, calendar, search |
| Publishing | Official LinkedIn API or a simulation, safe retries, no duplicates |
| Engagement | AI answers to comments, posts, connections and messages (Mock sending) |
| Analytics | Charts, best posts and AI recommendations (Mock numbers) |
| Assistant | Answers questions from the user's own data, on every page |
| Account | Email confirmation, 2FA with recovery codes, session list |

## Try it on a laptop

You need Node.js 26. No database, Docker or keys are needed.

```powershell
npm ci --ignore-scripts
```

```powershell
npm run dev
```

Open http://localhost:3000 and register with any made-up email address. Emails are not sent: open the newest file in `.local/outbox` to find the confirmation link. AI answers are fixed samples, and posts are simulated.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Whole app on the laptop with sample AI |
| `npm run dev:live-ai` | The same with real AI. Needs `OPENROUTER_API_KEY` in `.env`, and costs money |
| `npm run check` | Types, lint and all offline tests |
| `npm run test:integration` | Tests on real PostgreSQL and Redis. Runs in CI |
| `npm run build` | Production build |
| `npm run demo:reset` | Creates or resets the demo account. Runs inside Railway, see the deployment guide |

## Repository

| Folder | Content |
|---|---|
| `apps/web` | Pages (Next.js). The only public service |
| `apps/api` | API (Fastify): checks every request |
| `apps/worker` | Scheduler and publishing |
| `packages/core` | Business rules: approval, publishing, alerts, analytics |
| `packages/db` | Tables, migrations and the data layer that keeps users apart |
| `packages/auth` | Sign-in, 2FA, limits |
| `packages/ai` | Prompts, models, spending caps, assistant tools |
| `packages/integrations` | LinkedIn, email, files, safe downloads |
| `packages/config`, `packages/shared` | Settings, logs, shared types |

## Documents

- [Architecture, technology choices, workflows and integrations](docs/ARCHITECTURE.md)
- [Database](docs/DATABASE.md)
- [Deployment and environment variables](docs/DEPLOYMENT.md)
- [Tests and results](docs/TESTING.md)
- [Security review](docs/SECURITY_REVIEW.md)
- [AI models](docs/AI_MODELS.md) and [costs and third-party tools](docs/COSTS.md)
- [LinkedIn API: what is possible](docs/LINKEDIN_API.md) and [why not Postiz](docs/decisions/001-publishing.md)
- [Limitations and future work](docs/LIMITATIONS.md)
- [Requirements and their status](docs/REQUIREMENTS.md)
- [Notes for the video](docs/WALKTHROUGH.md)
