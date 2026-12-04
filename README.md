# pocket-senior-news

Daily news packs for the Pocket Senior study app. A scheduled job writes `packs/YYYY-MM-DD.json` every morning at 05:00 IST
and copies it to `latest.json`, which the app downloads. Instructions for the job are in `JOB.md`.
No personal data lives here.
