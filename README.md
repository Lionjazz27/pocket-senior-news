# pocket-senior-news

Daily news packs for the Pocket Senior study app. A scheduled job writes `packs/YYYY-MM-DD.json` every morning at 05:00 IST
and copies it to `latest.json`, which the app downloads. Instructions for the job are in `JOB.md`.
No personal data lives here.

## How packs are made (free)
`.github/workflows/daily-pack.yml` runs `build-pack.mjs` every day at 04:45 IST. It reads RSS feeds from LiveLaw,
Bar & Bench, The Hindu, Indian Express and BBC, and uses GitHub Models (free, through the repo's built-in token) to pick
stories and write the cards and quiz from the article text. Links always come from the feeds. Rules from JOB.md are
enforced in code: court stories need a law reporter, other stories need two outlets, and fewer than 3 cards means no pack.
Run it by hand from the Actions tab ("Run workflow").
