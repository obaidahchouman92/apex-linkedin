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
| `APP_URL` | – | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}` | same as api |
| `AUTH_SECRET` | – | generated, see below | – |
| `RECOVERY_CODE_KEY` | – | generated, see below | – |
| `RESEND_API_KEY` | – | send-only key from Resend | `${{api.RESEND_API_KEY}}` |
| `EMAIL_FROM` | – | `APEX LinkedIn <no-reply@your-email-subdomain>` | same as api |
| `ALERT_EMAIL_TO` | – | address that receives alerts | `${{api.ALERT_EMAIL_TO}}` |
| `OPENROUTER_API_KEY` | – | key with a credit limit | – |
| `AI_DAILY_CAP_USER_USD` | – | optional, `2` if empty | – |
| `AI_DAILY_CAP_APP_USD` | – | optional, `5` if empty | – |
| `BUCKET_ENDPOINT` | – | `${{Bucket.ENDPOINT}}` | – |
| `BUCKET_REGION` | – | `${{Bucket.REGION}}` | – |
| `BUCKET_NAME` | – | `${{Bucket.BUCKET}}` | – |
| `BUCKET_ACCESS_KEY_ID` | – | `${{Bucket.ACCESS_KEY_ID}}` | – |
| `BUCKET_SECRET_ACCESS_KEY` | – | `${{Bucket.SECRET_ACCESS_KEY}}` | – |

For the files, choose **Create**, then **Bucket**, once in each environment. Use a separate bucket and a separate OpenRouter key for development and production.

The names `web`, `api`, `Postgres`, `Redis` and `Bucket` must match the service names in the project. Use `DATABASE_URL`, never `DATABASE_PUBLIC_URL`.

### Generated values

Run this once for each value. It copies a random value to the clipboard without showing it. Paste it into Railway.

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))" | Set-Clipboard
```

- Use a different value for each variable and each environment.
- Changing `AUTH_SECRET` signs everyone out and makes stored 2FA secrets unreadable.
- Changing `RECOVERY_CODE_KEY` makes every existing recovery code invalid.

The API and the worker do not start until all of their variables are set. The log names a missing variable but never shows a value.

## Check

1. Deploy `api` first, then `worker` and `web`.
2. Open `https://<web domain>/health`. It should show `{"status":"ok"}`.
3. Confirm that `api`, `worker`, `Postgres` and `Redis` show no public address under **Settings → Networking**.
4. Create an infographic on a post, reload the page and download it. This checks the bucket.
5. Test the alert: stop the `worker` service in the development environment. An email should arrive after about 3 to 4 minutes, and another one after you start it again.
