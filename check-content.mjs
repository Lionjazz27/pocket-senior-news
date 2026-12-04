// Validates content/*.json (and optionally a news pack): shape, lengths, duplicate ids.
// Usage: node scripts/check-content.mjs [extra.json ...]
import { readFileSync } from 'node:fs'

const files = process.argv.slice(2)
const ids = new Map()
let bad = 0
const err = (f, id, msg) => { bad++; console.log(`${f} ${id}: ${msg}`) }

function checkItem(f, it) {
  const id = it.id ?? '(no id)'
  if (!it.id) err(f, id, 'missing id')
  else if (ids.has(it.id)) err(f, id, `duplicate id (also in ${ids.get(it.id)})`)
  else ids.set(it.id, f)
  for (const k of ['subject', 'topic', 'verdict', 'explain']) if (typeof it[k] !== 'string' || !it[k].trim()) err(f, id, `missing ${k}`)
  if (!(it.difficulty >= 1 && it.difficulty <= 5)) err(f, id, 'difficulty must be 1..5')
  if ((it.verdict ?? '').length > 140) err(f, id, 'verdict too long')
  if (it.type === 'mcq') {
    if (!it.q || it.q.length > 260) err(f, id, 'q missing or too long')
    if (!Array.isArray(it.options) || it.options.length < 2 || it.options.length > 4) err(f, id, 'needs 2-4 options')
    else if (!(Number.isInteger(it.answer) && it.answer >= 0 && it.answer < it.options.length)) err(f, id, 'answer index out of range')
    else if (new Set(it.options).size !== it.options.length) err(f, id, 'duplicate options')
  } else if (it.type === 'tf') {
    if (!it.statement || it.statement.length > 260) err(f, id, 'statement missing or too long')
    if (typeof it.answer !== 'boolean') err(f, id, 'tf answer must be boolean')
  } else if (it.type === 'objection') {
    for (const k of ['scene', 'speaker', 'line']) if (!it[k]) err(f, id, `missing ${k}`)
    if (typeof it.objectionable !== 'boolean') err(f, id, 'objectionable must be boolean')
    if (!Array.isArray(it.grounds) || it.grounds.length !== 4) err(f, id, 'needs 4 grounds')
    if (it.objectionable && !(it.answer >= 0 && it.answer < 4)) err(f, id, 'answer index out of range')
    if (!it.objectionable && it.answer !== -1) err(f, id, 'proper line must have answer -1')
  } else err(f, id, `unknown type ${it.type}`)
}

for (const f of files) {
  let data
  try { data = JSON.parse(readFileSync(f, 'utf8')) } catch (e) { err(f, '-', 'invalid JSON: ' + e.message); continue }
  const items = Array.isArray(data) ? data : [...(data.items ?? []), ...(data.weekly ?? [])]
  if (!Array.isArray(data)) {
    if (!data.date || !Array.isArray(data.brief)) err(f, '-', 'news pack needs date + brief[]')
    for (const c of data.brief ?? []) if (!c.headline || !c.summary || !c.sources?.length || c.sources.some(s => !/^https:\/\//.test(s.url))) err(f, c.id, 'brief card needs headline, summary, https sources')
  }
  items.forEach(it => checkItem(f, it))
  const by = {}
  items.forEach(it => (by[it.type] = (by[it.type] ?? 0) + 1))
  console.log(`${f}: ${items.length} items`, by)
}
console.log(bad ? `\n${bad} problem(s)` : '\nAll good')
process.exit(bad ? 1 : 0)
