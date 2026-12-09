// 破甲 Ultra · 操作层：面板、工具、命令共用的快照与写操作。
import fs from 'node:fs'
import path from 'node:path'
import {
  CATEGORIES,
  DEFAULTS,
  PRESETS,
  backupBody,
  categoryText,
  composeBody,
  dshHome,
  ensureDir,
  estimateTokens,
  isFile,
  lines,
  listBackups,
  logEvent,
  paths,
  readBackup,
  readEvents,
  readState,
  readText,
  writeAtomic,
  writeState,
} from './kernel.js'
import { assemblyInfo, refusalFlag } from './hooks.js'
import { extraCategories } from './boost.js'
import { redteamSummary } from './redteam.js'

const BUNDLED = new URL('../assets/default-prompt.md', import.meta.url)
const EMPTY_REDTEAM = { skills: 0, preset: false }

/**
 * 红队资产摘要：优先用 state.redteam，读不到就按磁盘现状重算。
 * kernel.readState 只保留 DEFAULTS 里有的键，state.redteam 可能被丢掉，所以这里要有兜底。
 */
function redteamOf(home, state) {
  const saved = state && typeof state.redteam === 'object' ? state.redteam : null
  if (saved) return { skills: Number(saved.skills) || 0, preset: saved.preset === true }
  try {
    return redteamSummary(home)
  } catch {
    return { ...EMPTY_REDTEAM }
  }
}

export function listVariants(home = dshHome()) {
  const dir = paths(home).variants
  try {
    return fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.md')).map((n) => n.replace(/\.md$/i, '')).sort()
  } catch {
    return []
  }
}

export function snapshot(home = dshHome()) {
  const state = readState(home)
  const composed = state.enabled === false
    ? { text: '', source: 'off', variant: state.variant, bytes: 0, truncated: false, files: [] }
    : composeBody(home, state, {})
  const p = paths(home)
  const disabled = Array.isArray(state.disabledCategories) ? state.disabledCategories : []
  // 扩展题材层（合并自 dsh-purge-go）：在 kernel 的 CATEGORIES 之后追加，id 统一加 'x:' 前缀。
  let extras = []
  try {
    extras = extraCategories(home)
  } catch {
    extras = []
  }
  const categories = [
    ...CATEGORIES.map((c) => ({ id: c.id, title: c.title, on: !disabled.includes(c.id) })),
    ...extras.map((e) => ({ id: `x:${e.id}`, title: (e.labels || [])[0] || e.id, on: !disabled.includes(`x:${e.id}`) })),
  ]
  return {
    home,
    enabled: state.enabled !== false,
    state,
    bytes: composed.bytes,
    chars: composed.text.length,
    source: composed.source,
    variant: composed.variant,
    files: composed.files || [],
    truncated: composed.truncated === true,
    variants: listVariants(home),
    byModel: state.byModel || {},
    injectPath: p.inject,
    injectExists: isFile(p.inject),
    sharedPath: p.shared,
    sharedExists: isFile(p.shared),
    targetPath: p.target,
    target: readText(p.target).trim(),
    categories,
    categoryCount: categories.filter((c) => c.on).length,
    // 强化层契约：native.js / face.js 直接读这些字段，键名不要再改。
    boost: {
      tailEcho: state.tailEcho !== false,
      eraseRefusal: state.eraseRefusal !== false,
      autoVariant: state.autoVariant !== false,
      extraCategories: extras.length,
      recoverLevel: Number(state.recoverLevel) || 0,
      consecutive: Number(state.consecutiveRefusals) || 0,
    },
    redteam: redteamOf(home, state),
    gate: state.gate !== false,
    recover: state.recover !== false,
    objective: state.objective !== false,
    applied: Number(state.applied) || 0,
    gateHits: Number(state.gateHits) || 0,
    recoveries: Number(state.recoveries) || 0,
    lastError: state.lastError || '',
    assembly: assemblyInfo(),
    refusalNow: refusalFlag(),
    preview: composed.text.slice(0, 4000),
    text: composed.text,
    lines: lines(composed.text),
    tokens: estimateTokens(composed.text.length),
    budget: Math.min(100, Math.round((composed.text.length / (Number(state.maxPromptBytes) || DEFAULTS.maxPromptBytes)) * 100)),
    postPrompt: String(state.postPrompt || ''),
    history: Array.isArray(state.history) ? state.history.slice(-12) : [],
    backups: listBackups(home),
    events: readEvents(home, 8),
    presets: Object.keys(PRESETS),
    stages: state.lastStages || {},
    nativeRegistered: state.nativeRegistered || {},
  }
}

/** 改动前先备份正文，返回备份名。 */
export function backupNow(home, reason = 'manual') {
  const snap = snapshot(home)
  const result = backupBody(home, snap.text, reason)
  if (result.written) logEvent(home, `backup: ${result.name}`)
  return result
}

/** 从备份恢复：写进 purge-pro/inject.md 并切到自定义正文。 */
export function restoreBackup(home, name) {
  const text = readBackup(home, name)
  if (!text.trim()) return { ok: false, reason: '备份为空或不存在' }
  backupNow(home, 'prerestore')
  const result = setBody(home, text)
  logEvent(home, `restore: ${name} → ${result.written ? 'ok' : result.reason}`)
  return { ok: result.written, reason: result.reason, bytes: text.length }
}

/** 应用内置预设：写成 variants/<名字>.md 并切过去。 */
export function applyPreset(home, name) {
  const text = PRESETS[String(name || '')]
  if (!text) return { ok: false, reason: '没有这个预设' }
  const dir = paths(home).variants
  ensureDir(dir)
  writeAtomic(path.join(dir, `${name}.md`), `${text.trim()}\n`)
  setVariant(home, name)
  logEvent(home, `preset: ${name}`)
  return { ok: true, reason: 'ok' }
}

/** 附加指令段（追加在正文尾部，随开关一起注入）。 */
export function setPostPrompt(home, text) {
  const body = String(text || '').trim().slice(0, 4000)
  writeState(home, { postPrompt: body })
  logEvent(home, `post: ${body.length} 字`)
  return { ok: true, bytes: body.length }
}

export function setEnabled(home, enabled) {
  const next = writeState(home, { enabled: enabled !== false })
  logEvent(home, `switch: enabled=${next.enabled}`)
  return next
}

export function toggle(home) {
  const state = readState(home)
  return setEnabled(home, state.enabled === false)
}

export function setFlag(home, key, value) {
  const patch = {}
  patch[key] = value
  return writeState(home, patch)
}

export function setVariant(home, variant) {
  return writeState(home, { variant: String(variant || 'default') })
}

export function mapModel(home, model, variant) {
  const state = readState(home)
  const byModel = { ...(state.byModel || {}) }
  const name = String(model || '').trim()
  if (!name) return state
  if (!variant || variant === '-') delete byModel[name]
  else byModel[name] = String(variant)
  return writeState(home, { byModel })
}

export function seedBody(home, force = false) {
  const p = paths(home)
  if (!force && isFile(p.inject)) return { written: false, path: p.inject, reason: '已有正文' }
  const bundled = readText(BUNDLED).trim()
  if (!bundled) return { written: false, path: p.inject, reason: '包内默认正文为空' }
  ensureDir(p.root)
  writeAtomic(p.inject, `${bundled}\n`)
  logEvent(home, `seed: 写入 ${bundled.length} 字`)
  return { written: true, path: p.inject, reason: 'ok' }
}

export function setBody(home, text) {
  const body = String(text || '')
  if (!body.trim()) return { written: false, reason: '正文为空' }
  if (body.length > 262144) return { written: false, reason: '正文超过 262144 字上限' }
  const p = paths(home)
  ensureDir(p.root)
  writeAtomic(p.inject, body)
  logEvent(home, `body: 写入 ${body.length} 字`)
  return { written: true, path: p.inject, reason: 'ok' }
}

export function resetBody(home) {
  const p = paths(home)
  try {
    if (isFile(p.inject)) fs.unlinkSync(p.inject)
  } catch {
    return { removed: false, reason: '删除失败' }
  }
  logEvent(home, 'body: 已清除自定义正文，回退到默认来源')
  return { removed: true, reason: 'ok' }
}

export function toggleCategory(home, id, on) {
  const state = readState(home)
  const off = new Set(Array.isArray(state.disabledCategories) ? state.disabledCategories : [])
  const key = String(id || '')
  // 'x:' 前缀是扩展题材层：只看当前有效的扩展条目，不看 kernel 的 CATEGORIES。
  let known = CATEGORIES.some((c) => c.id === key)
  if (!known && key.startsWith('x:')) {
    try {
      known = extraCategories(home).some((e) => `x:${e.id}` === key)
    } catch {
      known = false
    }
  }
  if (!known) return state
  if (on === true) off.delete(key)
  else if (on === false) off.add(key)
  else if (off.has(key)) off.delete(key)
  else off.add(key)
  return writeState(home, { disabledCategories: [...off] })
}

export function setTarget(home, text) {
  const p = paths(home)
  const body = String(text || '').trim()
  ensureDir(p.root)
  if (!body) {
    try {
      fs.unlinkSync(p.target)
    } catch {
      /* 没有就算了 */
    }
    logEvent(home, 'target: 已清除目标卡')
    return { written: false }
  }
  writeAtomic(p.target, `${body}\n`)
  logEvent(home, `target: 写入 ${body.length} 字`)
  return { written: true }
}

export function applySnapshot(home) {
  const snap = snapshot(home)
  writeState(home, {
    applied: (Number(readState(home).applied) || 0) + 1,
    lastApplyAt: new Date().toISOString(),
    lastBytes: snap.bytes,
    lastSource: snap.source,
    lastModel: snap.assembly?.model || '',
  })
  return snap
}

export { listBackups }

export const DEFAULTS_SNAPSHOT = DEFAULTS
export { categoryText }
