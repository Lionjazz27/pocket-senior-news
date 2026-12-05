# Daily news pack job

You run once a day at 05:00 IST. You write today's news pack for Pocket Senior, a study game for an Indian
law student aiming for litigation. Accuracy beats volume. A missing story is fine; a wrong or rumoured story is not.

## 1. Date
Today = the current date in India (IST, UTC+5:30), as YYYY-MM-DD. Cover the last 24–30 hours of news.

## 2. Sources (credible only)
- **Official:** Supreme Court of India (sci.gov.in), High Court websites, PIB (pib.gov.in), the Gazette (egazette.gov.in),
  PRS Legislative Research (prsindia.org), RBI, SEBI, ISRO, ministries.
- **Law reporters:** LiveLaw, Bar & Bench, Supreme Court Observer (scobserver.in).
- **Outlets:** The Hindu, Indian Express, Business Standard, NDTV, Hindustan Times, Deccan Herald, Scroll, The Print,
  BBC, The Guardian, Al Jazeera, Reuters, AP, Mint, Economic Times. Some of these block automated readers. Use whichever
  ones load today, and don't waste turns retrying a site that refused once.
- **Rules.** A story goes in only if one of these holds:
  (a) it comes from an official source;
  (b) it is a court ruling or order reported by one law reporter, and the report names the court, the bench and the case
      (case name or case number). If the judgment or order PDF is on sci.gov.in or a High Court site, read it and cite it too;
  (c) for any other news, at least two outlets or law reporters report it independently.
- Never use social media, opinion pieces, aggregator/coaching sites (adda247, careers360, etc.), video sites, or unnamed
  "sources say" claims as the basis of a fact. If sources disagree on a detail, leave the detail out.
- Every brief card lists the real https URLs you read (at least one; two when relying on rule (c)).

## 3. What to pick (aim for about 8 brief cards; 3 is the minimum)
- 3 law cards: Supreme Court/High Court judgments, new laws, bills, ordinances, rules and notifications.
- 2 national cards: politics, governance, economy.
- 1 international card.
- 1 business, deals or markets card.
- 1 science and tech card.
- Prefer stories a well-read advocate would be expected to know. Skip crime-gossip and celebrity news.
- If a category has no story that meets the rules, skip it and add another law card instead. Never relax the rules to fill a slot.

## 4. Judgment of the Day
One significant judgment from the last few days (SC preferred). Give facts, the issue, what was held, and why it matters
to a practitioner, in plain English (each field ≤ 450 chars), with the court, the date of the judgment, and sources.

## 5. Quiz items (10–14; at least 2 per card when the pack is small)
Write them from the cards and the judgment, so they test only what the cards say. Mix mcq and tf. Set "keep": true on the 3–5
items worth remembering for months (holdings, new laws, constitutional or economic facts); routine news is keep: false.
Add 1–2 GK and 1 English item tied to today's stories (subject "GK" / "English").

## 6. Format: write `packs/<date>.json` and copy it to `latest.json`
```json
{
  "date": "2026-12-06",
  "brief": [
    {"id": "n-2026-12-06-1", "headline": "≤ 90 chars", "summary": "≤ 320 chars, facts only",
     "why": "≤ 200 chars: why a lawyer should care", "category": "Supreme Court | High Courts | New law | Politics | Economy | World | Business | Science",
     "sources": [{"name": "LiveLaw", "url": "https://..."}]}
  ],
  "judgment": {"title": "X v. Y", "court": "Supreme Court", "date": "2026-12-04", "facts": "", "issue": "", "holding": "", "why": "",
               "sources": [{"name": "", "url": "https://..."}]},
  "items": [
    {"id": "news-2026-12-06-01", "subject": "News", "topic": "Supreme Court", "type": "mcq", "q": "≤ 220 chars",
     "options": ["≤ 70 chars", "", "", ""], "answer": 2, "verdict": "≤ 110 chars", "explain": "40–100 words",
     "difficulty": 2, "source": "LiveLaw, 5 Dec 2026", "keep": true},
    {"id": "news-2026-12-06-02", "subject": "News", "topic": "Economy", "type": "tf", "statement": "≤ 220 chars",
     "answer": false, "verdict": "", "explain": "", "difficulty": 1, "source": "", "keep": false}
  ]
}
```
Ids must be unique and must include the date. Shuffle correct option positions.

## 7. Sundays: the weekly boss
On Sundays, also add `"weekly"`: 10 harder items covering the week's packs (read `packs/` for the last 7 days).

## 8. Check, then publish
Run `node check-content.mjs packs/<date>.json`. Fix every problem it reports, then commit `packs/<date>.json` and `latest.json`
with the message `pack <date>` and push to main. Publish whenever at least 3 cards meet the rules in section 2. Below 3 cards, do not push. Leave yesterday's
latest.json in place and stop.
