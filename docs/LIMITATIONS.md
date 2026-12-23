# Known limitations

Updated at each milestone.

- **Posts can go out up to about 30 seconds late,** because the worker checks the schedule every 30 seconds.
- **Publishing uses the mock.** Real publishing comes with milestone 5.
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
