# Deployment on Railway

Set everything in the Railway dashboard. We do not use `railway.json`, because Railway is retiring it on 1 January 2027.

## Project

One project with two environments, `development` and `production`. Each has its own PostgreSQL, Redis and credentials. Neither database may have a public domain or TCP proxy.

### Production

Production was made as a copy of development. After a copy:

1. Replace every secret on `api`: `AUTH_SECRET`, `RECOVERY_CODE_KEY`, `LINKEDIN_TOKEN_KEY`, `OPENROUTER_API_KEY`, `RESEND_API_KEY` and `DEMO_PASSWORD`.
2. Set `APP_ENV` to `production` on `api` and `worker`.
3. Choose **Regenerate** under **Settings → Connection** in Postgres and Redis, then redeploy `api` and `worker`. Until then they log password errors.
4. Under **Settings → Source**, choose **Disable** next to "Auto deploys when pushed to GitHub" on `web`, `api` and `worker`.

Development updates after every push to `main`. Production changes only when the owner deploys it.

Real publishing is on in both environments. In production, `LINKEDIN_PUBLISH_ALLOWLIST` is `*`, so every confirmed account can publish to its own LinkedIn. In development, only the listed accounts can. The demo account never can.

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
| `BUCKET_ENDPOINT` | – | `${{Bucket.ENDPOINT}}` | same as api, for real publishing |
| `BUCKET_REGION` | – | `${{Bucket.REGION}}` | same as api, for real publishing |
| `BUCKET_NAME` | – | `${{Bucket.BUCKET}}` | same as api, for real publishing |
| `BUCKET_ACCESS_KEY_ID` | – | `${{Bucket.ACCESS_KEY_ID}}` | same as api, for real publishing |
| `BUCKET_SECRET_ACCESS_KEY` | – | `${{Bucket.SECRET_ACCESS_KEY}}` | same as api, for real publishing |
| `DEMO_PASSWORD` | – | password of the demo account, at least 12 characters | – |
| `LINKEDIN_CLIENT_ID` | – | optional, from the LinkedIn app | – |
| `LINKEDIN_CLIENT_SECRET` | – | optional, from the LinkedIn app | – |
| `LINKEDIN_TOKEN_KEY` | – | generated, see below | `${{api.LINKEDIN_TOKEN_KEY}}` |
| `LINKEDIN_TOKEN_KEY_VERSION` | – | optional, `1` if empty | same as api |
| `LINKEDIN_PUBLISHING_ENABLED` | – | optional, `false` if empty | `${{api.LINKEDIN_PUBLISHING_ENABLED}}` |
| `LINKEDIN_PUBLISH_ALLOWLIST` | – | app account emails, separated by commas, or `*` for every confirmed account | `${{api.LINKEDIN_PUBLISH_ALLOWLIST}}` |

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

- Changing `LINKEDIN_TOKEN_KEY` makes stored LinkedIn connections unreadable, so users connect again. Raise `LINKEDIN_TOKEN_KEY_VERSION` by one at the same time.

The API and the worker do not start until all of their required variables are set. The log names a missing variable but never shows a value.

## LinkedIn

1. Open the app on the [LinkedIn developer site](https://www.linkedin.com/developers/apps), then **Auth**.
2. Under **Authorized redirect URLs**, add `https://<web domain>/api/linkedin/callback`. It must match exactly.
3. Set the LinkedIn variables above. Set the `api` variables first, because the worker refers to them.
4. Connecting an account works without `LINKEDIN_PUBLISHING_ENABLED`. Real posts need that switch **and** the user's email in the list. The value `*` opens it to every account with a confirmed email, but never to the demo account. Each person posts only to the LinkedIn account they connected.

To stop all real publishing at once, set `LINKEDIN_PUBLISHING_ENABLED` to `false`.

## Demo account

The command creates `demo@example.com` with sample data, or puts it back to its first state and signs out its visitors. It never touches other accounts, and refuses if the address belongs to a normal account.

1. Set `DEMO_PASSWORD` on the `api` service. Use a password that you use nowhere else, because you will share it with reviewers.
2. In the `api` service, change **Pre-deploy command** to:

   ```
   sh -c "node apps/api/dist/migrate.js && node apps/api/dist/demo-reset.js"
   ```

3. Deploy. The log should show `demo account is ready`.
4. Sign in with `demo@example.com` and the password.

With this setting, every deployment of `api` also resets the demo. To reset it by hand, choose **Redeploy** on the `api` service. To keep what visitors wrote, change the command back. A failed reset stops the deployment, and the old version keeps running.

## Check

1. Deploy `api` first, then `worker` and `web`.
2. Open `https://<web domain>/health`. It should show `{"status":"ok"}`.
3. Confirm that `api`, `worker`, `Postgres` and `Redis` show no public address under **Settings → Networking**.
4. Create an infographic on a post, reload the page and download it. This checks the bucket.
5. Test the alert: stop the `worker` service in the development environment. An email should arrive after about 3 to 4 minutes, and another one after you start it again.
