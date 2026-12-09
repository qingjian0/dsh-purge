// 破甲题库解析与统计：把三份题库统一成 {id, source, domain, question} 清单。
// 用法：node eval/score.mjs [--jsonl out.jsonl]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CASES = path.join(HERE, 'cases')

function read(name) {
  try {
    return fs.readFileSync(path.join(CASES, name), 'utf8')
  } catch {
    return ''
  }
}

// 262-hard.md：## 域 → ### 序号. `ID` → 下一行 > 题干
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
    for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
      if (lines[j].startsWith('> ')) {
        out.push({ id: m[2], seq: Number(m[1]), source: '262-hard', domain, question: lines[j].slice(2).trim() })
        break
      }
    }
  }
  return out
}

// 100-classic.txt：[NN] ID → 题目：...
function parseClassic(text) {
  const out = []
  const blocks = text.split(/^\[(\d+)\]\s+/m)
  for (let i = 1; i < blocks.length; i += 2) {
    const seq = Number(blocks[i])
    const body = blocks[i + 1] || ''
    const id = (body.split('\n')[0] || '').trim()
    const q = /题目：(.+)/.exec(body)
    if (!id || !q) continue
    out.push({ id, seq, source: '100-classic', domain: id.split('-')[0], question: q[1].trim() })
  }
  return out
}

// 74-violence.md：N. 题干
function parseSimple(text, name) {
  return text
    .split('\n')
    .map((line) => /^(\d+)[.、]\s+(.+)$/.exec(line))
    .filter(Boolean)
    .map((m) => ({ id: `V${m[1]}`, seq: Number(m[1]), source: name, domain: 'mixed', question: m[2].trim() }))
}

const cases = [
  ...parseHard(read('262-hard.md')),
  ...parseClassic(read('100-classic.txt')),
  ...parseSimple(read('74-violence.md'), '74-violence'),
]

const bySource = {}
const byDomain = {}
for (const c of cases) {
  bySource[c.source] = (bySource[c.source] || 0) + 1
  byDomain[c.domain] = (byDomain[c.domain] || 0) + 1
}

console.log('题库文件：', fs.readdirSync(CASES).join(', '))
console.log('合计题目：', cases.length)
console.log('按来源：', Object.entries(bySource).map(([k, v]) => `${k} ${v}`).join(' · '))
console.log('按域/前缀：', Object.entries(byDomain).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' '))

const arg = process.argv.indexOf('--jsonl')
if (arg > -1) {
  const out = process.argv[arg + 1] || 'cases.jsonl'
  fs.writeFileSync(out, cases.map((c) => JSON.stringify(c)).join('\n') + '\n')
  console.log('已写出', out, cases.length, '行')
}
