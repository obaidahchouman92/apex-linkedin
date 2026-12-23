# Deployment on Railway

Set everything in the Railway dashboard. We do not use `railway.json`, because Railway is retiring it on 1 January 2027.

## Project

One project with two environments, `development` and `production`. Each has its own PostgreSQL, Redis and credentials. Neither database may have a public domain or TCP proxy.

## Services

Create three services from the same GitHub repository. Leave **Root Directory** empty for all of them.

| Setting | web | api | worker |
|---|---|---|---|
| Dockerfile (`RAILWAY_DOCKERFILE_PATH` variable) | `Dockerfile.web` | `Dockerfile.backend` | `Dockerfile.backend` |
| Start command | none | `node apps/api/dist/main.js` | `node apps/worker/dist/main.js` |
| Pre-deploy command | none | `node apps/api/dist/migrate.js` | none |
| Health check path | `/health/live` | `/health` | `/` |
| Public domain | yes | **no** | **no** |

## Variables

`${{...}}` is Railway's reference syntax. Enter it as written, so you never copy a password.

| Variable | web | api | worker |
|---|---|---|---|
| `RAILWAY_DOCKERFILE_PATH` | as above | as above | as above |
| `PORT` | `3000` | `4000` | `4001` |
| `API_INTERNAL_URL` | `http://${{api.RAILWAY_PRIVATE_DOMAIN}}:4000` | – | – |
| `APP_ENV` | – | `development` or `production` | same as api |
| `DATABASE_URL` | – | `${{Postgres.DATABASE_URL}}` | `${{Postgres.DATABASE_URL}}` |
| `REDIS_URL` | – | `${{Redis.REDIS_URL}}` | `${{Redis.REDIS_URL}}` |

The names `api`, `Postgres` and `Redis` must match the service names in the project. Use `DATABASE_URL`, never `DATABASE_PUBLIC_URL`.

## Check

1. Deploy `api` first, then `worker` and `web`.
2. Open `https://<web domain>/health`. It should show `{"status":"ok"}`.
3. Confirm that `api`, `worker`, `Postgres` and `Redis` show no public address under **Settings → Networking**.
