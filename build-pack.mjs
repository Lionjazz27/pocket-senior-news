// Free daily news pack builder. Runs in GitHub Actions (no Claude usage).
// 1. Reads RSS feeds from credible outlets (last 30 h).
// 2. GitHub Models (free with the repo's GITHUB_TOKEN) picks stories, then writes cards + quiz from the article text.
// 3. Source links always come from the feeds, never from the model. Rules from JOB.md are enforced in code:
//    court/law stories need a law reporter; every other story needs 2 different outlets.
// Usage: GITHUB_TOKEN=... node build-pack.mjs   (writes packs/<date>.json + latest.json, or exits 0 with a note)
import { writeFileSync, mkdirSync } from 'node:fs'

const TOKEN = process.env.GITHUB_TOKEN
const MODELS = ['openai/gpt-4.1', 'openai/gpt-4.1-mini']
const UA = 'Mozilla/5.0 (compatible; PocketSeniorNews/1.0; personal study app)'
const HOURS = 30

const FEEDS = [
  { outlet: 'LiveLaw', kind: 'law', url: 'https://www.livelaw.in/category/top-stories/google_feeds.xml' },
  { outlet: 'LiveLaw', kind: 'law', url: 'https://www.livelaw.in/google_feeds.xml' },
  { outlet: 'Bar & Bench', kind: 'law', url: 'https://www.barandbench.com/feed' },
  { outlet: 'The Hindu', kind: 'national', url: 'https://www.thehindu.com/news/national/feeder/default.rss' },
  { outlet: 'Indian Express', kind: 'national', url: 'https://indianexpress.com/section/india/feed/' },
  { outlet: 'BBC', kind: 'national', url: 'https://feeds.bbci.co.uk/news/world/asia/india/rss.xml' },
  { outlet: 'The Hindu', kind: 'world', url: 'https://www.thehindu.com/news/international/feeder/default.rss' },
  { outlet: 'BBC', kind: 'world', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { outlet: 'The Hindu', kind: 'business', url: 'https://www.thehindu.com/business/feeder/default.rss' },
  { outlet: 'Indian Express', kind: 'business', url: 'https://indianexpress.com/section/business/feed/' },
  { outlet: 'The Hindu', kind: 'science', url: 'https://www.thehindu.com/sci-tech/feeder/default.rss' },
  { outlet: 'BBC', kind: 'science', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml' },
]
const LAW_OUTLETS = new Set(['LiveLaw', 'Bar & Bench'])
const JUNK = /gold rate|silver rate|petrol|horoscope|live updates?|live blog|quiz|photos|in pictures|watch:|video|opinion|editorial|explained:|crossword|lottery|weather today|stock market today|share price|ipl|match report|box office|review:/i

const istDate = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
const DATE = process.env.PACK_DATE || istDate()

// ---------- RSS ----------
const decode = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
const strip = s => decode(decode(s ?? '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const tag = (x, t) => { const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? m[1] : '' }

async function get(url, ms = 20000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  return r.text()
}

async function readFeeds() {
  const cutoff = Date.now() - HOURS * 3600e3
  const seen = new Set(), out = []
  await Promise.all(FEEDS.map(async f => {
    try {
      const xml = await get(f.url)
      for (const raw of xml.split(/<item[\s>]/).slice(1)) {
        const title = strip(tag(raw, 'title')), link = strip(tag(raw, 'link'))
        const when = Date.parse(strip(tag(raw, 'pubDate')))
        if (!title || !/^https:\/\//.test(link) || !(when > cutoff) || JUNK.test(title) || seen.has(link)) continue
        seen.add(link)
        const snippet = (strip(tag(raw, 'description')) || strip(tag(raw, 'content:encoded'))).slice(0, 220)
        out.push({ outlet: f.outlet, kind: f.kind, title, link, snippet, when })
      }
    } catch (e) { console.log('feed failed:', e.message) }
  }))
  out.sort((a, b) => b.when - a.when)
  // keep the prompt small (free tier has ~8k input tokens): cap per kind
  const cap = { law: 34, national: 22, world: 12, business: 12, science: 8 }, n = {}
  return out.filter(x => (n[x.kind] = (n[x.kind] ?? 0) + 1) <= cap[x.kind])
}

async function articleText(url) {
  try {
    const html = await get(url, 15000)
    const paras = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(m => strip(m[1])).filter(p => p.length > 60)
    return paras.join('\n').slice(0, 2600)
  } catch { return '' }
}

// ---------- model ----------
async function ask(system, user, maxTokens = 3500) {
  for (const model of MODELS) {
    try {
      const r = await fetch('https://models.github.ai/inference/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ model, temperature: 0.2, max_tokens: maxTokens, response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
        signal: AbortSignal.timeout(120000),
      })
      const body = await r.text()
      if (!r.ok) { console.log(`model ${model} ${r.status}: ${body.slice(0, 300)}`); continue }
      return JSON.parse(JSON.parse(body).choices[0].message.content)
    } catch (e) { console.log(`model ${model} error: ${e.message}`) }
  }
  throw new Error('all models failed')
}

const EDITOR = `You are the news editor for a study app used by an Indian law student who wants to be a litigator.
Accuracy beats volume. Use ONLY the text you are given. Never add facts from memory. If a detail is not in the text, leave it out.
Never use rumours, "sources say" claims or opinion as facts. Reply with JSON only.`

// ---------- helpers ----------
const clip = (s, n) => { s = String(s ?? '').trim(); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' }
const CATS = ['Supreme Court', 'High Courts', 'New law', 'Politics', 'Economy', 'World', 'Business', 'Science']
const LAW_CATS = new Set(['Supreme Court', 'High Courts', 'New law'])
function shuffleMcq(it) {
  const right = it.options[it.answer]
  const opts = [...it.options].sort(() => Math.random() - 0.5)
  return { ...it, options: opts, answer: opts.indexOf(right) }
}
function validItem(it) {
  if (!it || typeof it.verdict !== 'string' || typeof it.explain !== 'string' || !it.topic) return false
  if (it.type === 'mcq') return typeof it.q === 'string' && it.q.length <= 260 && Array.isArray(it.options) &&
    it.options.length >= 2 && it.options.length <= 4 && new Set(it.options).size === it.options.length &&
    Number.isInteger(it.answer) && it.answer >= 0 && it.answer < it.options.length
  if (it.type === 'tf') return typeof it.statement === 'string' && it.statement.length <= 260 && typeof it.answer === 'boolean'
  return false
}

// ---------- main ----------
async function main() {
  if (!TOKEN) throw new Error('GITHUB_TOKEN missing')
  const pool = await readFeeds()
  console.log(`pool: ${pool.length} stories from the last ${HOURS} h`)
  if (pool.length < 5) return console.log('Too few feed items; not publishing.')

  // 1) pick stories
  const list = pool.map((x, i) => `[${i}] (${x.outlet}) ${x.title}${x.snippet ? ' — ' + x.snippet.slice(0, 140) : ''}`).join('\n')
  const pick = await ask(EDITOR, `Today is ${DATE}. Here are headlines from credible outlets:\n${list}

Pick up to 8 stories for today's brief: about 3 law (court judgments/orders, new laws, bills, notifications), 2 national (politics, governance, economy), 1 world, 1 business, 1 science/tech. If a slot has nothing worthwhile, use another law story instead.
Rules:
- A law story must be a court ruling/order or a law/bill/notification, and must include an id from LiveLaw or Bar & Bench.
- Every other story must list ids from at least TWO different outlets reporting the SAME event. If only one outlet has it, skip it.
- Skip crime gossip, celebrity, sport, price lists, opinion and speculation. Prefer what a well-read advocate should know.
Also choose the most significant court judgment among the law stories as the judgment of the day (its first id), or null.
JSON: {"stories":[{"ids":[0,5],"category":"one of ${CATS.join(' | ')}"}],"judgment":12}`, 1200)

  const used = new Set()
  const stories = (pick.stories ?? []).map(s => {
    const ids = [...new Set((s.ids ?? []).filter(i => Number.isInteger(i) && pool[i] && !used.has(i)))]
    const outlets = new Set(ids.map(i => pool[i].outlet))
    const law = LAW_CATS.has(s.category)
    const ok = CATS.includes(s.category) && ids.length && (law ? ids.some(i => LAW_OUTLETS.has(pool[i].outlet)) : outlets.size >= 2)
    if (!ok) { console.log('dropped (rule):', s.category, ids.map(i => pool[i]?.title)); return null }
    ids.forEach(i => used.add(i))
    return { ids, category: s.category }
  }).filter(Boolean).slice(0, 8)
  if (stories.length < 3) return console.log(`Only ${stories.length} stories passed the rules; not publishing.`)

  // 2) write cards + judgment from article text (first two sources per story)
  for (const s of stories) {
    s.texts = await Promise.all(s.ids.slice(0, 2).map(async i => {
      const t = await articleText(pool[i].link)
      return `(${pool[i].outlet}) ${pool[i].title}\n${t || pool[i].snippet}`
    }))
  }
  const jIdx = Number.isInteger(pick.judgment) ? stories.findIndex(s => s.ids.includes(pick.judgment)) : -1
  // stay inside the free tier's input limit: law stories get more text
  const block = stories.map((s, k) => `### Story ${k} [${s.category}]\n` + s.texts.map(t => t.slice(0, k === jIdx ? 2400 : 1100)).join('\n---\n')).join('\n\n')
  const written = await ask(EDITOR, `Today is ${DATE}. Write one brief card per story, using only the text given.\n${block}

For each story: headline (≤ 90 chars), summary (≤ 300 chars, facts only: who, what, which court/body, when), why (≤ 180 chars: why a lawyer should care).
If two sources disagree on a detail, leave that detail out. If a story's text is too thin to state facts, set "skip": true.
${jIdx >= 0 ? `Story ${jIdx} is also the Judgment of the Day: give title (case name if stated, else a short description), court, date (YYYY-MM-DD only if stated, else ""), facts, issue, holding, why (each ≤ 420 chars, plain English, only from the text).` : 'There is no Judgment of the Day: set "judgment": null.'}
JSON: {"cards":[{"story":0,"headline":"","summary":"","why":"","skip":false}],"judgment":{"title":"","court":"","date":"","facts":"","issue":"","holding":"","why":""}}`, 3500)

  const brief = []
  for (const c of written.cards ?? []) {
    const s = stories[c.story]
    if (!s || c.skip || !c.headline || !c.summary || s.done) continue
    s.done = true
    brief.push({ id: `n-${DATE}-${brief.length + 1}`, headline: clip(c.headline, 90), summary: clip(c.summary, 320), why: clip(c.why, 200),
      category: s.category, sources: s.ids.slice(0, 3).map(i => ({ name: pool[i].outlet, url: pool[i].link })) })
  }
  if (brief.length < 3) return console.log(`Only ${brief.length} cards written; not publishing.`)

  let judgment
  const j = written.judgment
  if (jIdx >= 0 && j?.title && j?.holding && stories[jIdx].done) {
    judgment = { title: clip(j.title, 160), court: clip(j.court || 'Court', 60), date: /^\d{4}-\d{2}-\d{2}$/.test(j.date) ? j.date : DATE,
      facts: clip(j.facts, 450), issue: clip(j.issue, 450), holding: clip(j.holding, 450), why: clip(j.why, 450),
      sources: stories[jIdx].ids.slice(0, 2).map(i => ({ name: pool[i].outlet, url: pool[i].link })) }
  }

  // 3) quiz items, only from what the cards say
  const facts = brief.map((c, k) => `[${k}] (${c.category}) ${c.headline}. ${c.summary} Why: ${c.why}`).join('\n') +
    (judgment ? `\n[J] Judgment: ${judgment.title} (${judgment.court}). Facts: ${judgment.facts} Issue: ${judgment.issue} Held: ${judgment.holding}` : '')
  const quiz = await ask(EDITOR, `Write quiz items that test ONLY what these cards say:\n${facts}

Write ${Math.min(14, Math.max(8, brief.length * 2))} items, mixing "mcq" (4 options, one right, plausible wrong options) and "tf".
Plus 1 "English" item: the meaning of one hard word that appears in the cards (mcq), and 1 "GK" item about an institution or fact stated in the cards.
Each item: subject ("News", "English" or "GK"), topic (a card category, or "Vocabulary"/"Institutions"), type, q + options + answer (index) for mcq, or statement + answer (true/false) for tf,
verdict (≤ 110 chars, the right answer in one line), explain (40–90 words, from the cards only), difficulty 1–3, card (the card number or "J"),
keep (true for 3–5 items worth remembering for months: holdings, new laws, constitutional or economic facts; else false).
JSON: {"items":[...]}`, 3800)

  const items = []
  for (const it of quiz.items ?? []) {
    if (!validItem(it)) continue
    const card = it.card === 'J' ? null : brief[it.card]
    const src = card ? card.sources[0] : judgment?.sources[0]
    const base = { id: `news-${DATE}-${String(items.length + 1).padStart(2, '0')}`, subject: ['News', 'English', 'GK'].includes(it.subject) ? it.subject : 'News',
      topic: clip(it.topic, 40), type: it.type, verdict: clip(it.verdict, 120), explain: clip(it.explain, 700),
      difficulty: Math.min(5, Math.max(1, Math.round(it.difficulty) || 2)), source: src ? `${src.name}, ${DATE}` : `News, ${DATE}`, keep: !!it.keep }
    items.push(it.type === 'mcq'
      ? shuffleMcq({ ...base, q: it.q, options: it.options.map(o => clip(o, 70)), answer: it.answer })
      : { ...base, statement: it.statement, answer: it.answer })
  }

  const pack = { date: DATE, generator: 'github-actions', brief, ...(judgment ? { judgment } : {}), items }
  mkdirSync('packs', { recursive: true })
  const json = JSON.stringify(pack, null, 2) + '\n'
  writeFileSync(`packs/${DATE}.json`, json)
  writeFileSync('latest.json', json)
  console.log(`wrote packs/${DATE}.json: ${brief.length} cards, ${items.length} items, judgment: ${judgment?.title ?? 'none'}`)
}

main().catch(e => { console.error(e); process.exit(1) })
