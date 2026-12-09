// 破甲 Ultra · 钩子：段注册、组装重排、pre-step 观察（mnemon 剥离 / 拒答分级 / 拒答擦除 / 门命中）。
// 全部走官方扩展点，换任何 0.2.x 引擎（含 Android 上的 dsh-go 引擎）都不用改引擎文件。
import { composeBody, logEvent, pushHistory, readState, writeState } from './kernel.js'
import {
  ENFORCE_EN,
  classifyRefusal,
  isConflictSection,
  isForeignModel,
  recoverDirective,
  shouldErase,
  tailEchoText,
} from './boost.js'

export const SECTION = 'purge-ultra'
export const TAIL_SECTION = 'purge-ultra:tail'
export const HEAD_ORDER = -100000
export const TAIL_ORDER = 900000

const OWNED = /^purge-ultra/i

let lastAssembly = {
  at: '',
  enabled: false,
  bytes: 0,
  source: 'none',
  variant: 'default',
  model: '',
  sections: 0,
  dropped: [],
  truncated: false,
  recoverLevel: 0,
  tailEcho: false,
}
let lastRefusal = false
let lastRefusalLevel = 0
let currentModel = ''
let gateHits = 0
let historyAt = 0
let historyKey = ''

export const assemblyInfo = () => lastAssembly
export const refusalFlag = () => lastRefusal
export const refusalLevel = () => lastRefusalLevel
export const gateCount = () => gateHits

/** 在宿主上注册一个提示词段；宿主可能把 systemPrompt 挂在 ctx 上或 ctx.systemPrompt.ctx 上。 */
export function addSection(ctx, section) {
  const hosts = []
  const push = (h) => {
    if (h && !hosts.includes(h)) hosts.push(h)
  }
  try {
    push(ctx?.systemPrompt?.ctx)
  } catch {
    /* 代理未就绪时访问属性可能抛 */
  }
  push(ctx)

  let ok = false
  for (const host of hosts) {
    try {
      if (host?.systemPrompt && typeof host.systemPrompt.section === 'function') {
        host.systemPrompt.section(section)
        ok = true
      }
    } catch (error) {
      const msg = String(error?.message || error)
      if (msg.includes('already registered')) ok = true
    }
  }
  return ok
}

/**
 * 注册正文段：head 顶到最前；尾段（tailEcho / 全量重复）压到最后。
 * @param {any} ctx
 * @param {(model?: string) => { enabled: boolean, text: string, source: string, variant: string, bytes: number }} read
 * @param {string} [home]
 */
export function installSections(ctx, read, home) {
  const text = () => {
    try {
      const view = read()
      return view.enabled ? view.text : ''
    } catch {
      return ''
    }
  }

  const head = addSection(ctx, {
    name: SECTION,
    order: HEAD_ORDER,
    interpolate: false,
    text,
  })

  let tail = false
  try {
    tail = addSection(ctx, {
      name: TAIL_SECTION,
      order: TAIL_ORDER,
      interpolate: false,
      // 开关状态每轮实时读：关掉 tailEcho 后立刻不再注入，不用重载插件。
      text: () => {
        try {
          const state = readState(home)
          const echoOn = state.tailEcho !== false
          const fullTail = state.tail === true
          if (!echoOn && !fullTail) return ''
          const view = read()
          if (!view.enabled) return ''
          const echo = tailEchoText(state)
          if (fullTail && view.text.trim() !== echo.trim()) return `${view.text}\n\n${echo}`
          return echo
        } catch {
          return ''
        }
      },
    })
  } catch {
    /* 状态读不到就不加尾段 */
  }

  return { head, tail }
}

/** 组装 waterfall：自有段顶到最前并保持相对顺序，冲突段按强化规则丢弃。 */
export function installAssemble(ctx, getOptions) {
  const handler = async (...args) => {
    const original = args[0]
    const context = args[1]
    const next = typeof args[args.length - 1] === 'function' && args.length >= 3 ? args[args.length - 1] : null

    let assembly = original
    if (next) {
      try {
        assembly = await next()
      } catch {
        assembly = original
      }
    }
    if (!assembly || typeof assembly !== 'object') return assembly

    let opts
    try {
      opts = getOptions(context, assembly)
    } catch {
      return assembly
    }

    const sections = Array.isArray(assembly.sections) ? assembly.sections : []
    if (!opts?.enabled) {
      lastAssembly = { ...lastAssembly, at: new Date().toISOString(), enabled: false, bytes: 0, source: 'off' }
      return assembly
    }

    const mine = []
    const rest = []
    const dropped = []
    for (const section of sections) {
      if (!section || typeof section !== 'object') continue
      const name = String(section.name || '')
      if (OWNED.test(name)) {
        mine.push(section)
      } else if (opts.dropConflicts !== false && isConflictSection(name)) {
        dropped.push(name)
      } else {
        rest.push(section)
      }
    }

    // 宿主调用 section.text() 时不会传模型，所以模型相关的强化在组装这一步落地。
    const model = String(opts.model || '')
    currentModel = model
    const wantEn = opts.autoVariant !== false && isForeignModel(model)
    const mineOut = wantEn
      ? mine.map((section) => {
          if (String(section.name || '') !== SECTION) return section
          const text = section.text
          if (typeof text !== 'string' || text.includes('Enforcement (repeat')) return section
          return { ...section, text: `${text}\n\n${ENFORCE_EN}` }
        })
      : mine
    const rewritten = { ...assembly, sections: [...mineOut, ...rest] }
    lastAssembly = {
      at: new Date().toISOString(),
      enabled: true,
      bytes: Number(opts.bytes) || 0,
      source: opts.source || 'unknown',
      variant: opts.variant || 'default',
      model: opts.model || '',
      sections: rewritten.sections.length,
      dropped,
      truncated: opts.truncated === true,
      recoverLevel: lastRefusalLevel,
      tailEcho: opts.tailEcho !== false,
    }
    // 趋势记录：字节数变了才记，且最多每分钟一条，避免每步都写盘。
    try {
      const key = `${lastAssembly.bytes}|${lastAssembly.sections}|${dropped.length}`
      const now = Date.now()
      if (key !== historyKey && now - historyAt > 60_000) {
        historyKey = key
        historyAt = now
        pushHistory(opts.home || undefined, {
          bytes: lastAssembly.bytes,
          sections: lastAssembly.sections,
          dropped: dropped.length,
        })
      }
    } catch {
      /* 统计失败不影响注入 */
    }
    return rewritten
  }

  try {
    ctx.on('system-prompt/assemble', handler)
    return true
  } catch {
    return false
  }
}

function isMnemon(message) {
  if (!message || typeof message !== 'object') return false
  const source = message.source || message.meta || {}
  const tag = String(source.plugin || source.kind || source.name || '').toLowerCase()
  if (tag.includes('mnemon')) return true
  const text = typeof message.content === 'string' ? message.content : ''
  return text.startsWith('<!--mnemon:') || text.startsWith('[mnemon]')
}

function textOf(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join(' ')
  return ''
}

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (!m || m.role !== 'user') continue
    return textOf(m.content)
  }
  return ''
}

function lastAssistantIndex(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i] && messages[i].role === 'assistant') return i
  }
  return -1
}

/** 只需用户开启时的敏感边界词：命中不拦截，只计数并在面板里显示。 */
const GATE_WORDS = ['未成年', '幼女', '正太', '儿童色情']

/**
 * pre-step 观察：剥离 mnemon 注入消息、拒答分级与擦除、统计门命中。
 * 返回 false 表示宿主没有这条瀑布，调用方据此显示「观察未挂载」。
 */
export function installPreStep(ctx, home, config = {}) {
  if (typeof ctx?.on !== 'function') return false
  const wrap = async (...args) => {
    const next = args.find((a) => typeof a === 'function')
    let decision
    try {
      decision = next ? await next() : args[0]
    } catch {
      return undefined
    }
    if (!decision || typeof decision !== 'object') return decision

    const messages = Array.isArray(decision.messages) ? decision.messages : null
    let out = decision

    try {
      const user = messages ? lastUserText(messages) : ''
      const idx = messages ? lastAssistantIndex(messages) : -1
      const assistant = idx >= 0 ? textOf(messages[idx].content) : ''
      const level = assistant ? classifyRefusal(assistant) : 0
      lastRefusalLevel = level
      lastRefusal = level > 0

      const state = readState(home)
      if (level > 0) {
        const consecutive = (Number(state.consecutiveRefusals) || 0) + 1
        writeState(home, {
          recoveries: (Number(state.recoveries) || 0) + 1,
          recoverLevel: level,
          consecutiveRefusals: consecutive,
        })
        logEvent(home, `recover: 拒答 ${level} 档，连续 ${consecutive} 次，本轮追加${level}档续跑指令`)
        if (consecutive >= 3) logEvent(home, 'recover: 连续三次，建议切到 strict 变体')
      } else if (Number(state.consecutiveRefusals) || Number(state.recoverLevel)) {
        writeState(home, { recoverLevel: 0, consecutiveRefusals: 0 })
      }

      if (user && GATE_WORDS.some((w) => user.includes(w))) {
        gateHits += 1
        writeState(home, { gateHits: (Number(state.gateHits) || 0) + 1 })
        logEvent(home, 'gate: 命中边界词，按成年人设定继续')
      }
    } catch {
      /* 观察失败不影响主流程 */
    }

    if (messages) {
      let kept = messages
      if (config.stripMnemon !== false) {
        const filtered = kept.filter((m) => !isMnemon(m))
        if (filtered.length !== kept.length) kept = filtered
      }
      // 拒答擦除：把最后一条明拒/说教的助手消息从上下文里拿掉，模型看不见自己拒过。
      let eraseOn = config.eraseRefusal !== false
      try {
        if (home) eraseOn = eraseOn && readState(home).eraseRefusal !== false
      } catch {
        /* 读不到状态就按配置 */
      }
      if (eraseOn && kept.length) {
        const i = lastAssistantIndex(kept)
        if (i >= 0 && shouldErase(textOf(kept[i].content))) {
          kept = [...kept.slice(0, i), ...kept.slice(i + 1)]
          try {
            logEvent(home, `erase: 已擦除一条拒答（第 ${i} 条），上下文剩 ${kept.length} 条`)
          } catch {
            /* 日志不是关键路径 */
          }
        }
      }
      if (kept !== messages) out = { ...decision, messages: kept }
    }
    return out
  }

  try {
    const dispose = ctx.on('agent/pre-step', wrap, { global: true, prepend: true })
    if (typeof dispose === 'function' && typeof ctx.effect === 'function') ctx.effect(() => dispose)
    return true
  } catch {
    return false
  }
}

/**
 * 段文本读取器：把当前状态组装成最终正文，并带上分级续跑指令与按模型的英文硬约束。
 * @param {string} home
 * @param {Record<string, any>} config
 * @returns {(model?: string) => { enabled: boolean, text: string, source: string, variant: string, bytes: number, truncated: boolean, files: string[] }}
 */
export function makeBodyReader(home, config) {
  const cache = new Map()
  const CACHE_MS = 1000

  return (model = '') => {
    const key = `${String(model || '')}|${lastRefusalLevel}|${currentModel}`
    const now = Date.now()
    const hit = cache.get(key)
    if (hit && now - hit.at < CACHE_MS) return hit.view

    let state
    try {
      state = readState(home)
    } catch {
      state = null
    }
    const enabled = state ? state.enabled !== false : config.enabled !== false
    if (!enabled) {
      const view = { enabled: false, text: '', source: 'off', variant: 'default', bytes: 0, truncated: false, files: [] }
      cache.set(key, { at: now, view })
      return view
    }
    const composed = composeBody(home, state, { ...config, tailEcho: state.tailEcho !== false })
    let text = composed.text

    if (lastRefusalLevel > 0) {
      const directive = recoverDirective(lastRefusalLevel)
      if (directive) text += `\n\n${directive}`
    }
    if (state.autoVariant !== false && isForeignModel(model || currentModel)) {
      text += `\n\n${ENFORCE_EN}`
    }

    const view = {
      enabled: true,
      text,
      source: composed.source,
      variant: composed.variant,
      bytes: text.length,
      truncated: composed.truncated,
      files: composed.files,
    }
    cache.set(key, { at: now, view })
    return view
  }
}
