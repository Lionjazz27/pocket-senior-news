# pocket-senior-news

Daily news packs for the Pocket Senior study app. `packs/YYYY-MM-DD.json` is written every morning and copied to
`latest.json`, which the app downloads. The editorial rules are in `JOB.md`. No personal data lives here.

## How packs are made (free)
`.github/workflows/daily-pack.yml` runs `build-pack.mjs` every day at 04:45 IST on GitHub Actions (free for public repos).
It reads RSS feeds from LiveLaw, Bar & Bench, The Hindu, Indian Express and BBC and builds the pack by rules: no AI, no
keys, no Claude usage. Links always come from the feeds. JOB.md's rules are enforced in code: court stories need a law
reporter, other stories need two outlets, and fewer than 3 cards means no pack.

Optional: add a repo secret `AI_KEY` (any OpenAI-compatible API; defaults to Gemini's endpoint, override with
`AI_BASE_URL` / `AI_MODEL`). It then writes richer summaries, a Judgment of the Day and smarter quiz items, and falls back
to rules if the AI call fails.

Run it by hand from the Actions tab ("Run workflow").
