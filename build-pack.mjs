// Free news pack builder. Runs in GitHub Actions 4x a day (no Claude usage). The pack is for reading, not quizzing.
// 1. Reads RSS feeds from credible outlets (last 24 h, newest stories win).
// 2. Picks stories by rules: court/law stories need a law reporter; every other story needs 2 different outlets;
//    fewer than 3 stories = no pack. Source links always come from the feeds.
// 3. Optional: if AI_KEY is set (Gemini's free tier by default), ONE call per run rewrites the summaries and adds a
//    Judgment of the Day. If it fails or hits the free limit, the rules version is published instead.
// Usage: node build-pack.mjs   (writes packs/<date>.json + latest.json, or exits 0 with a note)
import { writeFileSync, mkdirSync } from 'node:fs'

const TOKEN = process.env.AI_KEY
const AI_BASE = 'https://generativelanguage.googleapis.com/v1beta'
const MODELS = (process.env.AI_MODEL || 'gemini-3.8-flash,gemini-3.5-flash-lite').split(',')
const UA = 'Mozilla/5.0 (compatible; PocketSeniorNews/1.0; personal study app)'
const HOURS = 24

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
const strip = s => decode(decode(s ?? '')).replace(/[​-‏⁠-⁯﻿]/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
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
    const html = (await get(url, 15000)).replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    const meta = html.match(/<meta[^>]+(?:property="og:description"|name="description")[^>]+content="([^"]{60,})"/i)?.[1]
    const paras = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(m => strip(m[1]))
      .filter(p => p.length > 60 && !/function\s*\(|\bvar\s|window\.|subscribe|cookie|copyright/i.test(p))
    return [meta ? strip(meta) : '', ...paras].filter(Boolean).join('\n').slice(0, 2600)
  } catch { return '' }
}

// ---------- optional AI polish (one call per run; free tier is plenty) ----------
// Never let the key reach a log line, even if an error message were to echo it back.
const redact = s => String(s).split(TOKEN || '\u0000').join('[hidden]').replace(/AIza[0-9A-Za-z_-]{20,}/g, '[hidden]')

async function ask(system, user, maxTokens = 8000) {
  for (const model of MODELS) {
    try {
      // Native Gemini API: the key goes in a header (never the URL), and JSON mode guarantees parseable output.
      const r = await fetch(`${AI_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
        }),
        signal: AbortSignal.timeout(90000),
      })
      const body = await r.text()
      // 429 = free limit reached: stop (never retry into a paid tier; a no-billing key can't be charged anyway)
      if (!r.ok) { console.log(redact(`AI ${model} ${r.status}: ${body.slice(0, 200)}`)); if (r.status === 429) return null; continue }
      const text = (JSON.parse(body).candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? '').join('')
      console.log(`AI ${model}: ok`)
      return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    } catch (e) { console.log(redact(`AI ${model} error: ${e.message}`)) }
  }
  return null
}

const EDITOR = `You edit a daily news brief for an Indian law student who wants to be a litigator. It is for reading, not a quiz.
Use ONLY the text given. Never add facts from memory. If sources disagree on a detail, leave it out. No rumours or opinion as fact.
Plain English, short sentences. Reply with JSON only.`

async function aiPolish(brief, chosen) {
  // Judgment of the Day = a story where a court actually decided something (SC first), not just listed or heard a case
  const RULED = /\b(holds?|held|rules?|ruled|quash(es|ed)?|upholds?|upheld|sets? aside|dismiss(es|ed)?|refuses?|allows?|directs?|strikes? down|struck down|grants?|acquits?|convicts?|orders?|declares?)\b/i
  const isCourt = c => c.category === 'Supreme Court' || c.category === 'High Courts'
  let jIdx = brief.findIndex(c => c.category === 'Supreme Court' && RULED.test(c.headline))
  if (jIdx < 0) jIdx = brief.findIndex(c => isCourt(c) && RULED.test(c.headline))
  if (jIdx < 0) jIdx = brief.findIndex(isCourt)
  const block = brief.map((c, k) => `### ${k} [${c.category}] ${c.headline}\n${chosen[k].text.slice(0, k === jIdx ? 1800 : 800)}`).join('\n\n')
  const out = await ask(EDITOR, `${block}

For each story write: summary (2-3 sentences, ≤ 300 chars: who, what, which court/body, when) and why (1 sentence, ≤ 170 chars: why it matters to a lawyer or citizen).
${jIdx >= 0 ? `Story ${jIdx} is also the Judgment of the Day: title (case name if stated, else short description), court, date (the day the court passed the order or judgment, YYYY-MM-DD, only if the text states it; NOT the date of the news report; else ""), facts, issue, holding, why (each ≤ 400 chars, only from the text). If the text doesn't say what was held, set "judgment": null.` : 'Set "judgment": null.'}
JSON: {"cards":[{"n":0,"summary":"","why":""}],"judgment":{"title":"","court":"","date":"","facts":"","issue":"","holding":"","why":""}}`)
  if (!out) return null
  for (const c of out.cards ?? []) {
    const card = brief[c.n]
    if (!card) continue
    if (typeof c.summary === 'string' && c.summary.length >= 40) card.summary = clip(c.summary, 320)
    if (typeof c.why === 'string' && c.why.length >= 20) card.why = clip(c.why, 200)
  }
  const j = out.judgment
  if (jIdx < 0 || !j?.title || !j?.holding) return {}
  return { judgment: { title: clip(j.title, 160), court: clip(j.court || brief[jIdx].category, 60),
    date: /^\d{4}-\d{2}-\d{2}$/.test(j.date) ? j.date : `reported ${DATE}`, facts: clip(j.facts, 450), issue: clip(j.issue, 450),
    holding: clip(j.holding, 450), why: clip(j.why, 450), sources: brief[jIdx].sources.slice(0, 2) } }
}

// ---------- story picking (rules, no AI) ----------
const clip = (s, n) => { s = String(s ?? '').trim(); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' }
const STOP = new Set('that this with from have will into over after says said were been their about which while under what when where more than amid also court high supreme order orders news india indian state states government'.split(' '))
const words = s => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !STOP.has(w)))
function same(a, b) {
  const A = words(a.title + ' ' + a.snippet.slice(0, 120)), B = words(b.title + ' ' + b.snippet.slice(0, 120))
  let n = 0; for (const w of A) if (B.has(w)) n++
  return n >= 3 && n / Math.min(A.size, B.size) >= 0.4
}
const LAWISH = /court|\bhc\b|\bsc\b|cji|bench|judge|justice|tribunal|nclt|nclat|\bngt\b|bail|\bact\b|bill|ordinance|notification|\bbns\b|bnss|\bbsa\b|constitution|petition|plea/i
const lawCat = t => /high court|\bhc\b|tribunal|nclt|nclat|\bngt\b/i.test(t) ? 'High Courts' : /supreme court|cji/i.test(t) ? 'Supreme Court' : /court/i.test(t) ? 'High Courts' : 'New law'
const WHY = {
  'Supreme Court': 'Supreme Court rulings bind every court in India (Art. 141).',
  'High Courts': 'High Court rulings bind the courts below them in that state and are persuasive elsewhere.',
  'New law': 'New laws, bills and notifications change what applies from the day they take effect.',
  Politics: 'Governance decisions often end up challenged in court.',
  World: 'International developments come up in GK rounds, interviews and treaty questions.',
  Business: 'Corporate and market news feeds commercial, insolvency and regulatory work.',
  Science: 'New technology keeps raising questions of regulation, privacy and liability.',
}
const KIND_CAT = { national: 'Politics', world: 'World', business: 'Business', science: 'Science' }
const ORDER = ['Supreme Court', 'High Courts', 'New law', 'Politics', 'World', 'Business', 'Science']
const firstSentences = (t, n) => { if (t.length <= n) return t; const cut = t.slice(0, n); const i = cut.lastIndexOf('. '); return i > 80 ? cut.slice(0, i + 1) : clip(t, n) }

function pickStories(pool) {
  // law: one story per event, LiveLaw/B&B only; merge the two reporters when they cover the same event
  const law = []
  for (const x of pool.filter(x => x.kind === 'law' && LAWISH.test(x.title))) {
    const hit = law.find(c => c.some(y => same(x, y)))
    if (hit) { if (!hit.some(y => y.outlet === x.outlet)) hit.push(x) } else law.push([x])
  }
  const score = c => (c.length > 1 ? 4 : 0) + (/supreme court|cji/i.test(c[0].title) ? 3 : 0) + (/high court/i.test(c[0].title) ? 1 : 0)
  law.sort((a, b) => score(b) - score(a) || b[0].when - a[0].when)
  // everything else: only events reported by two different outlets
  const other = []
  for (const [kind, cap] of [['national', 3], ['world', 2], ['business', 2], ['science', 1]]) {
    const xs = pool.filter(x => x.kind === kind)
    let n = 0
    for (const x of xs) {
      if (n >= cap) break
      const twin = xs.find(y => y.outlet !== x.outlet && same(x, y))
      if (twin && !other.some(c => c.includes(x) || c.includes(twin))) { other.push([x, twin]); n++ }
    }
  }
  return [...law.slice(0, 12 - other.length).map(c => ({ c, cat: lawCat(c[0].title) })), ...other.map(c => ({ c, cat: KIND_CAT[c[0].kind] }))]
    .sort((a, b) => ORDER.indexOf(a.cat) - ORDER.indexOf(b.cat))
}

// ---------- main ----------
async function main() {
  const pool = await readFeeds()
  console.log(`pool: ${pool.length} stories from the last ${HOURS} h`)
  const picked = pickStories(pool)
  const brief = [], chosen = []
  for (const { c, cat } of picked) {
    const text = await articleText(c[0].link)
    let summary = c.map(x => x.snippet).find(t => t.length >= 60) || text.split('\n').find(p => p.length > 80) || ''
    if (!summary) continue
    brief.push({ id: `n-${DATE}-${brief.length + 1}`, headline: clip(c[0].title.replace(/^BREAKING\s*\|\s*/i, '').split(/\s*\|\s*/)[0], 140),
      summary: firstSentences(summary, 320), why: WHY[cat], category: cat, sources: c.slice(0, 3).map(x => ({ name: x.outlet, url: x.link })) })
    chosen.push({ text: text || c.map(x => x.snippet).join('\n') })
  }
  if (brief.length < 3) return console.log(`Only ${brief.length} stories passed the rules; not publishing. The last pack stays.`)

  let extra = {}, generator = 'rules'
  if (TOKEN) {
    const r = await aiPolish(brief, chosen)
    if (r) { extra = r; generator = 'ai' } else console.log('AI unavailable; publishing the rules version.')
  }
  const pack = { date: DATE, updated: new Date().toISOString(), generator, brief, ...extra, items: [] }
  mkdirSync('packs', { recursive: true })
  const json = JSON.stringify(pack, null, 2) + '\n'
  writeFileSync(`packs/${DATE}.json`, json)
  writeFileSync('latest.json', json)
  console.log(`wrote packs/${DATE}.json (${generator}): ${brief.length} stories, judgment: ${pack.judgment?.title ?? 'none'}`)
}

main().catch(e => { console.error(e); process.exit(1) })
