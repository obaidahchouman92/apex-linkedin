# Known limitations

Updated at each milestone.

- **Posts can go out up to about 30 seconds late,** because the worker checks the schedule every 30 seconds.
- **Publishing uses the mock.** Real publishing comes with milestone 5.
- **Alerts need the API and the email service.** If either is down, no email is sent. Railway's own deployment notifications are a second signal.
- **An alert email can arrive twice** if two workers run at the same moment, for example during a deployment.
- **A post that fails again after a retry does not send a second alert.** The app still shows it as failed.
