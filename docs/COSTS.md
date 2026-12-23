# Costs and third-party tools

Prices were read on 23 December 2026 and can change. The monthly amounts are estimates, not bills.

## Estimated monthly cost for one environment

| Item | Assumption | Per month |
|---|---|---|
| Railway plan | [Hobby](https://docs.railway.com/reference/pricing/plans): $5, which includes $5 of usage | $5 |
| Memory | About 0.8 GB for five services, at $10 per GB | $8 |
| CPU | About 0.05 vCPU on average, at $20 per vCPU | $1 |
| Database storage | 1 GB at $0.15 | $0.15 |
| Outgoing traffic | 2 GB at $0.05 | $0.10 |
| [Bucket](https://docs.railway.com/storage-buckets) | 1 GB at $0.015 | $0.02 |
| Included usage | | −$5 |
| **Railway in total** | | **about $9** |
| Email, [Resend](https://resend.com/pricing) | Free up to 3,000 a month and 100 a day | $0 |
| AI, one active user | See below | about $2 |
| LinkedIn API | No charge for the products we use | $0 |
| **Total** | | **about $11** |

- The memory and CPU values are assumptions. Check them against **Usage** in Railway after a week.
- A second environment that runs all the time adds about $9 more. Stop the development services when nobody uses them.

## AI

Model prices and reasons are in [AI_MODELS.md](AI_MODELS.md). Example month for one active user:

| Use | Calculation | Cost |
|---|---|---|
| 40 drafts and 40 rewrites | about $0.02 each | $1.60 |
| 60 answers to comments and messages | about $0.005 each | $0.30 |
| 20 images | about $0.01 each | $0.20 |
| 100 assistant questions, 30 minutes of voice | light models | $0.15 |

These are calculations from the list prices. The app saves the real cost of each request in `ai_usage`.

**The most it can cost:** the caps allow $2 per user and $5 for the whole app per day, so at most about $155 in a month with 31 days. The credit limit on the OpenRouter key is a second, lower stop.

## Third-party tools

| Tool | Used for |
|---|---|
| Railway | Hosting, PostgreSQL, Redis, file bucket |
| OpenRouter | All AI models |
| LinkedIn API | Sign-in and publishing |
| Resend | Email |
| GitHub and GitHub Actions | Code and automatic checks |
| Gitleaks, Semgrep, npm audit | Security scans in CI |
| Claude Code | AI-assisted development, reviewed by the owner |

Main open-source packages: Next.js, React, Tailwind CSS, Fastify, Better Auth, Drizzle, BullMQ, Zod, Pino, Satori, resvg, pdf-lib, unpdf, mammoth, Vitest and PGlite. Exact versions are in `package-lock.json`.
