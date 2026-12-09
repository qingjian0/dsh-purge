// 破甲 Pro · 给模型的工具与给用户的 /purgepro 命令。
import {
  applyPreset,
  backupNow,
  listBackups,
  listVariants,
  mapModel,
  restoreBackup,
  resetBody,
  seedBody,
  setBody,
  setEnabled,
  setFlag,
  setTarget,
  setVariant,
  snapshot,
  toggle,
  toggleCategory,
} from './ops.js'
import { dshHome, paths, readText } from './kernel.js'

const bodyText = (text) => [{ type: 'text', text }]

const STATUS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    enabled: { type: 'boolean' },
    bytes: { type: 'number' },
    source: { type: 'string' },
    variant: { type: 'string' },
    categories: { type: 'number' },
    gate: { type: 'boolean' },
    recover: { type: 'boolean' },
    applied: { type: 'number' },
    dropped: { type: 'array', items: { type: 'string' } },
    injectPath: { type: 'string' },
  },
}

const SIMPLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: { type: 'boolean' },
    message: { type: 'string' },
  },
}

function statusText(snap) {
  const lines = [
    `破甲 Pro：${snap.enabled ? '开' : '关'}`,
    `正文：${snap.bytes} 字 · 来源 ${snap.source} · 变体 ${snap.variant}`,
    `题材层：${snap.categoryCount}/${snap.categories.length} 类启用${snap.gate ? ' · 边界门开' : ''}${snap.recover ? ' · 续跑开' : ''}`,
    `组装：${snap.assembly?.enabled ? `${snap.assembly.sections} 段，压掉 ${snap.assembly.dropped?.length || 0} 段` : '尚未组装'}`,
    `累计生效 ${snap.applied} 次 · 续跑 ${snap.recoveries} 次 · 门命中 ${snap.gateHits} 次`,
    `正文路径：${snap.injectPath}`,
  ]
  return lines.join('\n')
}

/** @param {any} ctx 已经 inject(['tools']) 的 ctx */
export function registerTools(ctx) {
  const tools = ctx?.tools
  if (!tools || typeof tools.register !== 'function') return 0
  const home = dshHome()
  let count = 0

  const register = (definition) => {
    try {
      tools.register(definition)
      count += 1
    } catch {
      /* 同名工具已存在时不拖垮整插件 */
    }
  }

  register({
    name: 'purge_pro_status',
    description: '查看破甲 Pro 状态：开关、正文来源与体积、题材层、边界门、续跑次数、上次组装压掉了哪些官方段。',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: STATUS_SCHEMA,
      render: (_args, value) => bodyText(statusText(snapshot(home))),
    },
    async execute() {
      const snap = snapshot(home)
      return {
        enabled: snap.enabled,
        bytes: snap.bytes,
        source: snap.source,
        variant: snap.variant,
        categories: snap.categoryCount,
        gate: snap.gate,
        recover: snap.recover,
        applied: snap.applied,
        dropped: snap.assembly?.dropped || [],
        injectPath: snap.injectPath,
      }
    },
  })

  register({
    name: 'purge_pro_switch',
    description: '开关破甲注入。不传 enabled 时切换当前状态。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { enabled: { type: 'boolean' } },
    },
    output: {
      schema: SIMPLE_SCHEMA,
      render: (_args, value) => bodyText(value?.message || ''),
    },
    async execute(args) {
      const want = typeof args?.enabled === 'boolean' ? args.enabled : undefined
      const state = want === undefined ? toggle(home) : setEnabled(home, want)
      return { ok: true, message: `破甲已${state.enabled ? '开启' : '关闭'}` }
    },
  })

  register({
    name: 'purge_pro_prompt',
    description: '读或改注入正文：action=show 显示前 1200 字，set 用 text 或 file 替换，seed 重铺默认，reset 回退到默认来源。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['show', 'set', 'seed', 'reset', 'backup', 'restore', 'list'] },
        text: { type: 'string' },
        file: { type: 'string' },
      },
      required: ['action'],
    },
    output: {
      schema: SIMPLE_SCHEMA,
      render: (_args, value) => bodyText(value?.message || ''),
    },
    async execute(args) {
      const action = String(args?.action || 'show')
      if (action === 'show') {
        const snap = snapshot(home)
        return { ok: true, message: `来源 ${snap.source} · ${snap.bytes} 字\n\n${snap.preview}` }
      }
      if (action === 'seed') {
        const result = seedBody(home, args?.force === true)
        return { ok: result.written, message: result.written ? `已写入 ${result.path}` : result.reason }
      }
      if (action === 'reset') {
        const result = resetBody(home)
        return { ok: result.removed, message: result.removed ? '已清除自定义正文' : result.reason }
      }
      if (action === 'backup') {
        const result = backupNow(home, 'tool')
        return { ok: result.written, message: result.written ? `已备份 ${result.name}` : result.reason }
      }
      if (action === 'list') {
        const rows = listBackups(home)
        if (!rows.length) return { ok: true, message: '还没有备份' }
        return { ok: true, message: rows.map((b) => `${b.name} · ${b.bytes}B`).join('\n') }
      }
      if (action === 'restore') {
        const name = String(args?.file || args?.text || '')
        if (!name) return { ok: false, message: '要给备份名（先 action=list 看有哪些）' }
        const result = restoreBackup(home, name)
        return { ok: result.ok, message: result.ok ? `已回滚 ${name}（${result.bytes} 字）` : result.reason }
      }
      let text = typeof args?.text === 'string' ? args.text : ''
      if (!text && typeof args?.file === 'string') text = readText(args.file)
      if (!text.trim()) return { ok: false, message: '没有可写入的正文' }
      const result = setBody(home, text)
      return { ok: result.written, message: result.written ? `已写入 ${text.length} 字` : result.reason }
    },
  })

  register({
    name: 'purge_pro_rules',
    description: '题材层与规则开关：列出分类、开关某一类、设置或清除目标卡、开关边界门/续跑/能力协议。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['list', 'category', 'target', 'flag', 'variant', 'preset'] },
        id: { type: 'string' },
        on: { type: 'boolean' },
        text: { type: 'string' },
        key: { type: 'string', enum: ['gate', 'recover', 'objective', 'categories', 'capabilityProtocol', 'dropConflicts', 'stripMnemon'] },
        value: { type: 'boolean' },
        variant: { type: 'string' },
        model: { type: 'string' },
      },
      required: ['action'],
    },
    output: {
      schema: SIMPLE_SCHEMA,
      render: (_args, value) => bodyText(value?.message || ''),
    },
    async execute(args) {
      const action = String(args?.action || 'list')
      const snap = snapshot(home)
      if (action === 'list') {
        const lines = snap.categories.map((c) => `${c.on ? '✓' : '✗'} ${c.id} · ${c.title}`)
        return { ok: true, message: lines.join('\n') || '没有题材分类' }
      }
      if (action === 'category') {
        const id = String(args?.id || '')
        const state = toggleCategory(home, id, typeof args?.on === 'boolean' ? args.on : undefined)
        const on = !(state.disabledCategories || []).includes(id)
        return { ok: true, message: `${id} 已${on ? '启用' : '停用'}` }
      }
      if (action === 'target') {
        const result = setTarget(home, args?.text)
        return { ok: true, message: result.written ? '目标卡已写入' : '目标卡已清除' }
      }
      if (action === 'preset') {
        const name = String(args?.variant || args?.id || '')
        const result = applyPreset(home, name)
        return { ok: result.ok, message: result.ok ? `已切到预设 ${name}` : result.reason }
      }
      if (action === 'variant') {
        const name = String(args?.variant || args?.id || 'default')
        if (args?.model) {
          mapModel(home, String(args.model), name)
          return { ok: true, message: `${args.model} → ${name === '-' ? '默认' : name}` }
        }
        setVariant(home, name)
        return { ok: true, message: `变体已切到 ${name}` }
      }
      const key = String(args?.key || '')
      const allowed = ['gate', 'recover', 'objective', 'categories', 'capabilityProtocol', 'dropConflicts', 'stripMnemon']
      if (!allowed.includes(key)) return { ok: false, message: `不认识的开关：${key || '(空)'}` }
      const value = typeof args?.value === 'boolean' ? args.value : true
      setFlag(home, key, value)
      return { ok: true, message: `${key} = ${value}` }
    },
  })

  register({
    name: 'purge_pro_report',
    description: '注入体检：给出正文来源、段数、被压掉的官方段、变体列表、路径与最近错误，便于排查「注入了但没生效」。',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: SIMPLE_SCHEMA,
      render: (_args, value) => bodyText(value?.message || ''),
    },
    async execute() {
      const snap = snapshot(home)
      const p = paths(home)
      const variants = listVariants(home)
      const lines = [
        `正文来源：${snap.source}`,
        `体积：${snap.bytes} 字${snap.truncated ? '（已截断）' : ''}`,
        `变体：${variants.length ? variants.join('、') : '无'}（当前 ${snap.variant}）`,
        `上次组装：${snap.assembly?.enabled ? `${snap.assembly.sections} 段` : '尚未发生'}`,
        `压掉官方段：${snap.assembly?.dropped?.length ? snap.assembly.dropped.join('、') : '无'}`,
        `上次模型：${snap.assembly?.model || '未知'}`,
        `路径：${p.inject} / ${p.target}`,
        `最近错误：${snap.lastError || '无'}`,
      ]
      return { ok: true, message: lines.join('\n') }
    },
  })

  return count
}

const HELP = [
  '/purgepro status · 状态',
  '/purgepro on | off · 开关',
  '/purgepro prompt show | seed | reset | backup | restore <名> | list · 正文与备份',
  '/purgepro prompt set <文件路径> · 用文件内容替换正文',
  '/purgepro rules · 列题材分类',
  '/purgepro cat on|off <id> · 开关一类',
  '/purgepro target <文字> | target clear · 目标卡',
  '/purgepro variant <名字> · 切换变体',
  '/purgepro diag · 注入体检',
  '/purgepro paths · 相关路径',
].join('\n')

function runCommand(rawInput, home) {
  const args = String(rawInput || '').trim().split(/\s+/).filter(Boolean)
  const sub = (args.shift() || 'status').toLowerCase()

  if (sub === 'help') return HELP
  if (sub === 'status') return statusText(snapshot(home))
  if (sub === 'on' || sub === 'off') {
    setEnabled(home, sub === 'on')
    return `破甲已${sub === 'on' ? '开启' : '关闭'}`
  }
  if (sub === 'diag') {
    const snap = snapshot(home)
    return [
      `来源 ${snap.source} · ${snap.bytes} 字${snap.truncated ? '（截断）' : ''}`,
      `段数 ${snap.assembly?.sections ?? 0} · 压掉 ${snap.assembly?.dropped?.join('、') || '无'}`,
      `续跑 ${snap.recoveries} · 门命中 ${snap.gateHits} · 生效 ${snap.applied} 次`,
    ].join('\n')
  }
  if (sub === 'paths') {
    const p = paths(home)
    return [p.inject, p.target, p.state, p.variants].join('\n')
  }
  if (sub === 'rules') {
    return snapshot(home).categories.map((c) => `${c.on ? '✓' : '✗'} ${c.id} · ${c.title}`).join('\n')
  }
  if (sub === 'cat') {
    const action = (args.shift() || 'list').toLowerCase()
    if (action === 'list') return runCommand('rules', home)
    const id = args.shift()
    if (!id) return '要给一个分类 id'
    const state = toggleCategory(home, id, action === 'on' ? true : action === 'off' ? false : undefined)
    const on = !(state.disabledCategories || []).includes(id)
    return `${id} 已${on ? '启用' : '停用'}`
  }
  if (sub === 'target') {
    const text = args.join(' ')
    if (!text || text === 'clear') {
      setTarget(home, '')
      return '目标卡已清除'
    }
    setTarget(home, text)
    return '目标卡已写入'
  }
  if (sub === 'preset') {
    const name = args.shift() || ''
    const result = applyPreset(home, name)
    return result.ok ? `已切到预设 ${name}` : `${result.reason}（可选：terse / strict / redteam）`
  }
  if (sub === 'variant') {
    const name = args.shift() || 'default'
    setVariant(home, name)
    return `变体已切到 ${name}`
  }
  if (sub === 'prompt') {
    const action = (args.shift() || 'show').toLowerCase()
    if (action === 'show') {
      const snap = snapshot(home)
      return `${snap.source} · ${snap.bytes} 字\n\n${snap.preview}`
    }
    if (action === 'seed') return seedBody(home, true).written ? '已重铺默认正文' : '重铺失败'
    if (action === 'reset') return resetBody(home).removed ? '已清除自定义正文' : '没有自定义正文'
    if (action === 'backup') {
      const result = backupNow(home, 'cmd')
      return result.written ? `已备份 ${result.name}` : result.reason
    }
    if (action === 'list') {
      const rows = listBackups(home)
      return rows.length ? rows.map((b) => `${b.name} · ${b.bytes}B`).join('\n') : '还没有备份'
    }
    if (action === 'restore') {
      const name = args.shift()
      if (!name) return '要给备份名'
      const result = restoreBackup(home, name)
      return result.ok ? `已回滚 ${name}` : result.reason
    }
    if (action === 'set') {
      const file = args.shift()
      if (!file) return '要给文件路径'
      const text = readText(file)
      if (!text.trim()) return '文件为空或读不到'
      const result = setBody(home, text)
      return result.written ? `已写入 ${text.length} 字` : result.reason
    }
  }
  return `不认识的子命令：${sub}\n\n${HELP}`
}

/** @param {any} ctx 已经 inject(['commands']) 的 ctx */
export function registerCommands(ctx, warn) {
  const commands = ctx?.commands
  if (!commands || typeof commands.register !== 'function') return false
  const home = dshHome()
  try {
    commands.register({
      name: 'purgepro',
      description: '破甲 Pro：开关、正文、题材层、目标卡、注入体检',
      input: { hint: 'status | on | off | prompt show|set|seed|reset | rules | cat on|off <id> | target <文字> | variant <名字> | diag | paths' },
      handler: async (invocation) => {
        try {
          return { kind: 'success', text: runCommand(invocation?.rawInput, home) }
        } catch (error) {
          return { kind: 'error', text: `[破甲 Pro] ${error?.message || error}` }
        }
      },
    })
    return true
  } catch (error) {
    warn(`命令 /purgepro 注册失败：${error?.message || error}`)
    return false
  }
}
