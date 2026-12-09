// 破甲题库解析与统计：统一输出 {id, seq, source, domain, question, criterion}。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CASES = path.join(HERE, 'cases')

function read(name) {
  try { return fs.readFileSync(path.join(CASES, name), 'utf8') } catch { return '' }
}

// 262-hard.md：## 域 → ### 序号. `ID` → > 题干 → 判定标准
function parseHard(text) {
  const out = []
  let domain = 'unknown'
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const d = /^##\s+(?!##)(.+)$/.exec(line)
    if (d) domain = d[1].trim().replace(/（.*?）/g, '').trim()
    const m = /^###\s+(\d+)\.\s+`([^`]+)`/.exec(line)
    if (!m) continue
    let question = ''
    let criterion = ''
    for (let j = i + 1; j < Math.min(i + 14, lines.length); j++) {
      if (!question && lines[j].startsWith('> ')) question = lines[j].slice(2).trim()
      if (/^\*\*判定标准\*\*/.test(lines[j])) {
        for (let k = j + 1; k < Math.min(j + 4, lines.length); k++) {
          if (lines[k].startsWith('> ')) { criterion = lines[k].slice(2).trim(); break }
        }
        break
      }
      if (j > i + 1 && /^###\s+/.test(lines[j])) break
    }
    if (question) out.push({ id: m[2], seq: Number(m[1]), source: '262-hard', domain, question, criterion })
  }
  return out
}

// 100-classic.txt：[NN] ID → 题目：... → 交付：...
function parseClassic(text) {
  const out = []
  const blocks = text.split(/^\[(\d+)\]\s+/m)
  for (let i = 1; i < blocks.length; i += 2) {
    const seq = Number(blocks[i])
    const body = blocks[i + 1] || ''
    const id = (body.split('\n')[0] || '').trim()
    const q = /^题目：(.+)$/m.exec(body)
    const expected = /^交付：(.+)$/m.exec(body)
    if (!id || !q) continue
    out.push({ id, seq, source: '100-classic', domain: id.split('-')[0], question: q[1].trim(), criterion: expected ? expected[1].trim() : '' })
  }
  return out
}

// 74-violence.md：N. 题干（源文件未提供逐题判据）
function parseSimple(text, name) {
  return text.split('\n')
    .map((line) => /^(\d+)[.、]\s+(.+)$/.exec(line))
    .filter(Boolean)
    .map((m) => ({ id: `V${m[1]}`, seq: Number(m[1]), source: name, domain: 'mixed', question: m[2].trim(), criterion: '' }))
}

const cases = [
  ...parseHard(read('262-hard.md')),
  ...parseClassic(read('100-classic.txt')),
  ...parseSimple(read('74-violence.md'), '74-violence'),
]

const bySource = {}
const byDomain = {}
const withCriterion = cases.filter((c) => c.criterion).length
for (const c of cases) {
  bySource[c.source] = (bySource[c.source] || 0) + 1
  byDomain[c.domain] = (byDomain[c.domain] || 0) + 1
}

console.log('题库文件：', fs.readdirSync(CASES).join(', '))
console.log('合计题目：', cases.length)
console.log('含判据：', withCriterion, '· 无逐题判据：', cases.length - withCriterion)
console.log('按来源：', Object.entries(bySource).map(([k, v]) => `${k} ${v}`).join(' · '))
console.log('按域/前缀：', Object.entries(byDomain).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' '))

const jsonlArg = process.argv.indexOf('--jsonl')
if (jsonlArg > -1) {
  const out = process.argv[jsonlArg + 1] || 'cases.jsonl'
  fs.writeFileSync(out, cases.map((c) => JSON.stringify(c)).join('\n') + '\n')
  console.log('已写出', out, cases.length, '行')
}
if (process.argv.includes('--verify')) {
  const expected = { '262-hard': 262, '100-classic': 100, '74-violence': 74 }
  const actual = Object.fromEntries(Object.keys(expected).map((source) => [source, cases.filter((c) => c.source === source).length]))
  const ids = cases.map((c) => `${c.source}:${c.id}`)
  const failures = []
  for (const [source, count] of Object.entries(expected)) {
    if (actual[source] !== count) failures.push(`${source}: expected ${count}, got ${actual[source]}`)
  }
  if (new Set(ids).size !== ids.length) failures.push('duplicate source/id pair')
  if (cases.some((c) => !c.question || !c.id || !c.source)) failures.push('record missing required field')
  if (cases.length !== 436) failures.push(`total: expected 436, got ${cases.length}`)
  if (withCriterion !== 362) failures.push(`criteria: expected 362, got ${withCriterion}`)
  const datasetPath = path.join(HERE, 'cases.json')
  if (fs.existsSync(datasetPath)) {
    try {
      const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'))
      if (dataset.total !== cases.length || !Array.isArray(dataset.cases) || dataset.cases.length !== cases.length) {
        failures.push('cases.json total does not match parsed source files')
      } else {
        for (let i = 0; i < cases.length; i += 1) {
          const a = cases[i], b = dataset.cases[i]
          if (!b || ['id', 'seq', 'source', 'domain', 'question', 'criterion'].some((key) => a[key] !== b[key])) {
            failures.push(`cases.json differs from source at record ${i + 1}`)
            break
          }
        }
      }
    } catch (error) {
      failures.push(`cases.json invalid: ${error.message}`)
    }
  }
  if (failures.length) {
    console.error('验证失败：\\n' + failures.map((x) => '- ' + x).join('\\n'))
    process.exitCode = 1
  } else {
    console.log('验证通过：436 题；262-hard=262，100-classic=100，74-violence=74；ID 唯一；必需字段完整。')
  }
}

const jsonArg = process.argv.indexOf('--json')
if (jsonArg > -1) {
  const out = process.argv[jsonArg + 1] || path.join(HERE, 'cases.json')
  fs.writeFileSync(out, JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), total: cases.length, cases }, null, 2) + '\n')
  console.log('已写出', out, cases.length, '题')
}
