# Decision 001: publish through LinkedIn directly, not Postiz

**Status:** accepted, 22 December 2026

## Context

The brief asks us to evaluate self-hosted Postiz or another authorized integration. We publish to one network, LinkedIn, and must control approval, duplicates and unknown outcomes ourselves.

## Comparison

| | Self-hosted Postiz | Direct integration |
|---|---|---|
| Extra services | Postiz and Temporal, plus their PostgreSQL and Redis. The official setup also runs Elasticsearch | None |
| Memory | [4 GB or more advised for real use](https://docs.postiz.com/self-host/installation/system-requirements). One [Railway template](https://github.com/two-workspaces/postiz) reports about 2 GB idle | Part of our worker |
| Cost on Railway | About $20 a month for 2 GB of memory, at [$10 per GB](https://docs.railway.com/reference/pricing/plans) | No extra service |
| Security | A second system holds LinkedIn tokens and needs its own updates and access control | Tokens stay in our database, encrypted |
| Approval and duplicates | Our checks end when Postiz takes the post; it has its own scheduler | Checked immediately before the API call |
| Delivery risk | More to deploy and debug before the deadline | We write the API client and follow version changes |
| Other networks | Many already supported | Each one must be built |

Both options need our own LinkedIn developer app and have the same LinkedIn permissions.

## Decision

Use the official LinkedIn API directly, behind a `LinkedInProvider` interface with official and mock implementations.

## Consequences

- We must update the pinned LinkedIn version before it is retired.
- If the product later needs several networks, Postiz can be added as another provider and this decision reviewed.
