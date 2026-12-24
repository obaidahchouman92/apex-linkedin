# LinkedIn API: capabilities and restrictions

Checked against official LinkedIn documentation on 22 December 2026. One live text post on the same day confirmed the points marked "Confirmed". On 23 December, sign-in and one text, one image and one document (carousel) post also worked from the deployed app. Everything else comes from the documentation only.

## Summary

| Capability | Access | In this app |
|---|---|---|
| Sign in and member identity | Open: `openid`, `profile`, `email` | Official |
| Publish text and image posts | Open: `w_member_social` | Official, off by default |
| Publish carousels | Document upload plus a post | Official, as a PDF |
| Comment as a member | Documentation conflicts, see below | Mock |
| Read a member's posts and comments | Restricted | Mock |
| Member post analytics | `r_member_postAnalytics`, through the reviewed Community Management product | Mock |
| Send messages | Approved partners only | Mock |
| Read the inbox or new connections | No open permission, and no inbox reading in the Messages API | Mock |

## Publishing

- Use `POST https://api.linkedin.com/rest/posts`. The [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11) says it replaces `ugcPosts`.
- Required headers: `Authorization`, `Linkedin-Version: YYYYMM`, `X-Restli-Protocol-Version: 2.0.0`, `Content-Type: application/json`.
- Success is `201`, with the post ID in the `x-restli-id` response header. We save it and link to `https://www.linkedin.com/feed/update/<post ID>/`. LinkedIn documents this address for `ugcPost` IDs only, but the link also opened the owner's real post on 23 December.
- [Visibility](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11) can be `CONNECTIONS`, `PUBLIC`, `LOGGED_IN` or `CONTAINER`.
- [Documents](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/documents-api?view=li-lms-2026-11): PDF, PPT, PPTX, DOC or DOCX, up to 100 MB and 300 pages.
- [Images](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11): JPG, PNG or GIF, under 36,152,320 pixels.
- Upload first, then post: `POST /rest/images?action=initializeUpload` or `/rest/documents?action=initializeUpload`, then send the file to the returned address, then use the returned ID in `content.media`.
- We cannot ask whether LinkedIn has finished processing a file. Reading images needs more than `w_member_social`, and the documentation does not say that we must wait.
- [Text format](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format?view=li-lms-2026-11): the characters `| { } @ [ ] ( ) < > # \ * _ ~` need a backslash. We keep the `#` that starts a hashtag after a space, an opening bracket or a quote, and escape the rest. This happens once, right before sending. Mentions are therefore plain text.
- Version `202601` is retired on 15 January 2027. We use `202611`, confirmed by the live post.

## Access tokens

- [Tokens last 60 days](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow). Programmatic refresh is limited to selected partners, so the app must ask the user to reconnect.
- The documentation names no way to revoke a token from our side. **Disconnect** deletes our copy, and the page tells the user how to remove the app on LinkedIn.
- LinkedIn's answer lists the granted permissions. Without `w_member_social`, we refuse the connection.

## How we read LinkedIn's answers

| Answer to the post request | Meaning for us |
|---|---|
| `201` | Published |
| `429` | Wait, at least as long as `Retry-After` says, then try again. The documentation does not promise that header |
| `401` | The user must connect again |
| `403`, `426` | The app is not allowed to post |
| Other `4xx` | Content refused |
| `408`, `409`, `5xx`, no answer | Unknown. Never sent again without the user's check |

An error during the file upload is safe to repeat, because no post exists yet.

## Where the documentation conflicts or is silent

| Question | What the documentation says | How we settle it |
|---|---|---|
| Which endpoint can a self-serve app use? | [Share on LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin) still shows `/v2/ugcPosts`; the Posts API says it replaces it | Confirmed: `/rest/posts` answered `201` for our self-serve app |
| Which permission allows comments? | Posts page: `w_member_social`. [Comments page](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/comments-api?view=li-lms-2026-11): `w_member_social_feed` | Stay on the mock unless LinkedIn grants the scope |
| Does `CONNECTIONS` work for a personal post? | Listed as a value, but not confirmed for members | Confirmed: LinkedIn accepted it for a member post |
| Is the OpenID `sub` the author ID? | Not stated | Confirmed: `urn:li:person:{sub}` was accepted as the author |
| Is there a duplicate-post error? | Not stated | Our own duplicate prevention does not rely on it |
| What are the posting limits? | Share on LinkedIn lists 150 requests per member and 100,000 per app each day, without naming endpoints | Handle `429` and `Retry-After` |

## Restricted access

- **Messages:** LinkedIn limits the [Messages API](https://learn.microsoft.com/en-us/linkedin/shared/integrations/communications/messages) to approved partners. The page describes sending only, not reading an inbox. The [open permissions](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access) are `profile`, `email` and `w_member_social`, so none covers messages or connections. Checked on 23 December 2026.
- **Reading member content:** LinkedIn describes `r_member_social` as closed and is [not accepting requests](https://learn.microsoft.com/en-us/linkedin/marketing/lms-faq?view=li-lms-2025-11).
- **Analytics:** [member post statistics](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/members/post-statistics?view=li-lms-2026-09) need Community Management access. LinkedIn limits that to registered legal organizations with a commercial use case, and [reviews each application](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access?view=li-lms-2026-06).

We do not scrape, automate a browser, use session cookies or call private endpoints. Mocked features are labelled "Mock" in the app.
