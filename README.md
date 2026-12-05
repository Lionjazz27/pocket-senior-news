# pocket-senior-news

News packs for the Pocket Senior study app. `packs/YYYY-MM-DD.json` is rebuilt 4 times a day from the last 24 hours and copied to
`latest.json`, which the app downloads. The editorial rules are in `JOB.md`. No personal data lives here.

## How packs are made (free)
`.github/workflows/daily-pack.yml` runs `build-pack.mjs` 4 times a day (07:00, 13:00, 18:00, 23:00 IST) on GitHub Actions (free for public repos).
It reads RSS feeds from LiveLaw, Bar & Bench, The Hindu, Indian Express and BBC and builds the pack by rules: no AI, no
keys, no Claude usage. Links always come from the feeds. JOB.md's rules are enforced in code: court stories need a law
reporter, other stories need two outlets, and fewer than 3 cards means no pack.

Optional: add a repo secret `AI_KEY` (a Gemini API key from Google AI Studio; models can be overridden with `AI_MODEL`). It then makes ONE call per run to rewrite the summaries and add a Judgment of the Day, and falls
back to rules if the call fails or hits the free limit. Use a key from a Google project with no billing set up, so it can never be charged.

Run it by hand from the Actions tab ("Run workflow").

The key is only ever stored as a GitHub Actions secret. The workflow redacts it from logs and refuses to publish if it appears in any output.
