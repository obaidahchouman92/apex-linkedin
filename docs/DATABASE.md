# Database

PostgreSQL. The tables are defined in `packages/db/src/schema.ts`. Changes are SQL files in `packages/db/migrations`, applied before a new API version starts.

## Main relationships

```mermaid
erDiagram
  user ||--o{ session : has
  user ||--o| two_factor : has
  user ||--o| brand_profile : has
  user ||--o{ knowledge_entry : has
  user ||--o{ source : has
  user ||--o| linkedin_connection : has
  user ||--o{ post : owns
  user ||--o{ conversation : has
  post ||--o{ post_version : "earlier texts"
  post ||--o| post_media : shows
  post_media ||--|| media_asset : uses
  post ||--o{ approval : "approved by"
  approval ||--o| publication : allows
  post ||--o{ publication : "sent as"
  publication ||--o{ publication_attempt : tries
  post ||--o{ post_metric_snapshot : "daily totals"
  engagement_item ||--o| engagement_draft : "answered by"
  engagement_draft ||--o{ approval : "approved by"
  conversation ||--o{ message : contains
```

## Tables

| Area | Tables |
|---|---|
| Accounts | `user`, `account` (password hash), `session`, `verification`, `two_factor`, `totp_used_step` |
| Brand | `brand_profile`, `knowledge_entry` |
| Content | `source`, `media_asset`, `post`, `post_version`, `post_media`, `approval` |
| Publishing | `linkedin_connection`, `oauth_state`, `publication`, `publication_attempt` |
| Engagement and analytics | `engagement_item`, `engagement_draft`, `post_metric_snapshot` |
| Assistant | `conversation`, `message` |
| Operation | `ai_usage`, `audit_event`; without user content: `alert_log`, `worker_heartbeat` |

## Rules that the database itself enforces

- **Every user-owned table has `user_id`.** Deleting a user deletes everything that belongs to them.
- **Child rows belong to the same user as their parent.** The foreign keys include `user_id`, so a version cannot point to another user's post. `approval.item_id` can point to a post or an answer, so there the code checks the owner.
- **One approval leads to at most one publication** (`publication.approval_id` is unique).
- **One valid approval per item** (a partial unique index).
- **An authenticator code works once** (`totp_used_step` has a unique key).
- **The demo account can have no LinkedIn connection and no real post** (triggers in migration `0005`).
- **Only known statuses are allowed,** and a scheduled post must have a time.

## Good to know

- Times are stored as exact moments. The user's time zone is only for display and input.
- Search columns are updated by PostgreSQL itself and use a GIN index.
- Costs are whole numbers in millionths of a dollar, so sums are exact.
- Passwords, recovery codes and reset links are stored only as hashes. LinkedIn tokens and 2FA secrets are encrypted.

## Backups

Not set up by this project. On Railway, turn on scheduled backups for the PostgreSQL volume before real use, and test a restore. Without the matching `LINKEDIN_TOKEN_KEY` and `AUTH_SECRET`, restored tokens and 2FA secrets cannot be read.
