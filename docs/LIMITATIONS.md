# Known limitations and future work

## Limitations

- **Posts can go out up to about 30 seconds late,** because the worker checks the schedule every 30 seconds.
- **Real publishing is limited on purpose.** It is off by default and works only for listed accounts, unless the owner opens it to every confirmed account with `*`. LinkedIn allows [150 requests a day per member](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin). Posts are visible to connections only, not to everyone.
- **A LinkedIn connection lasts about 60 days.** LinkedIn gives automatic renewal only to selected partners. The app warns a week before the end, but does not send an email about it.
- **Mentions are posted as plain text.** Hashtags work.
- **We cannot see whether LinkedIn has finished processing a file.** If it refuses a post for that reason, the post fails and the user can try again.
- **Disconnecting deletes our copy of the access.** The user removes the app on LinkedIn's side themselves.
- **Alerts need the API and the email service.** If either is down, no email is sent. Railway's own deployment notifications are a second signal.
- **An alert email can arrive twice** if two workers run at the same moment, for example during a deployment.
- **A post that fails again after a retry does not send a second alert.** The app still shows it as failed.
- **AI requests run while the user waits,** up to 90 seconds. If the user closes the page, a finished draft is still saved under Posts, but suggestions are lost.
- **Scanned PDFs are not supported,** because we do not read text from images. PDFs can have at most 100 pages.
- **Some websites do not work as sources:** pages that need JavaScript or a login, or that block automated visits. The user can paste the text into a note.
- **Infographics and carousels support Latin letters only,** and emoji are removed. Posts themselves support every language.
- **The restricted topic check finds exact words,** not other ways of saying the same thing. The approval by a person is the real protection.
- **Uploaded photos keep their hidden details,** such as the place where they were taken. Remove them before uploading.
- **A stored file can stay behind** if the storage fails while we delete it. It is private and no longer shown.
- **Comments, messages and connections are samples, and answers are not sent.** LinkedIn does not open them to this app. Sample comments appear only on simulated posts. The user can paste a real post, and copy an answer to LinkedIn.
- **Impressions, reactions, comments and shares are invented numbers,** marked "Mock" everywhere, and only for simulated posts. Posts published on LinkedIn are counted, but have no statistics.
- **After a time zone change, analytics need up to about 30 seconds** until the worker has moved the numbers to the new days.
- **The assistant can only read.** It answers after it has finished, not word by word, and it can still make mistakes. It lists what it looked at under each answer.
- **The assistant searches posts by words,** so it can miss a post about the same topic in other words.
- **The demo account is shared.** Visitors see what others wrote until the next reset. It cannot change its password, use 2FA or connect LinkedIn.
- **At most 40 single alert emails a day,** then only hourly summaries, because the free email plan allows 100 emails a day.
- **A few heavy users can use up the daily AI budget of the whole app.** AI then stops for everyone until 00:00 UTC, and everything else keeps working.
- **There is no storage limit per user.** Uploads are limited per minute.
- **Users cannot delete their account or download their data** in the app.
- **Backups are not set up** by this project.
- **Real publishing in production is open to every confirmed account,** each to its own LinkedIn. Until another person has tried it, it is tested only with the owner's account.
- **No automatic browser tests.** The end-to-end test uses the API and the worker, and pages were checked by hand.

## Incomplete because of LinkedIn

These parts work with sample data, because LinkedIn gives the access only to approved partners or registered organisations. See [LINKEDIN_API.md](LINKEDIN_API.md).

- Reading comments, messages and new connections
- Sending replies, comments and messages
- Real statistics

## Recommended next steps

1. Apply for LinkedIn's Community Management product, then replace the statistics and comment mocks.
2. Add account deletion, data export and tested backups.
3. Run AI requests in the background, so the user can leave the page.
4. Email the user a week before the LinkedIn connection ends.
5. Add automatic browser tests and an error tracking service.
6. Compare AI models with a fixed set of examples and a person's rating.
7. Add storage limits per user, and remove hidden details from photos.
8. Support teams, where one person writes and another approves.
