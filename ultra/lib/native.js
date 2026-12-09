// 破甲 Pro · dsh-go 原生界面（视图 v2）：状态条、两个胶囊、两个加号工具、四个面板、
// 会话操作两项、回合脚注一项。没有 dshGo 桥接的宿主（桌面 / Web / 纯终端）走不到这里。
import { readFileSync } from 'node:fs'

import { logEvent, readState, writeState } from './kernel.js'
import {
  applyPreset,
  backupNow,
  listVariants,
  resetBody,
  restoreBackup,
  seedBody,
  setBody,
  setFlag,
  setPostPrompt,
  setTarget,
  setVariant,
  snapshot,
  toggle,
  toggleCategory,
} from './ops.js'

const T = (locale, zh, en) => (String(locale || '').startsWith('en') ? en : zh)
const zhOf = (locale) => !String(locale || '').startsWith('en')

const kb = (bytes) => {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n}B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`
  return `${(n / 1024 / 1024).toFixed(2)}MB`
}

const clip = (text, n) => {
  const s = String(text || '')
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

function noteError(home, stage, error) {
  const message = `${stage}: ${error?.message || error}`
  try {
    writeState(home, { lastError: message })
    logEvent(home, `native ${message}`)
  } catch {
    /* 状态写不动就算了 */
  }
}

/** 从表单/选项里尽力取出提交上来的值。 */
function pickValue(event, ...keys) {
  const candidates = [event?.value, event?.value?.data, event?.value?.values, event?.value?.fields]
  for (const bag of candidates) {
    if (!bag || typeof bag !== 'object') continue
    for (const key of keys) {
      if (typeof bag[key] === 'string') return bag[key]
    }
  }
  return ''
}

/**
 * @param {any} ctx 已经 inject(['dshGo']) 的 ctx
 * @param {{ home: string, warn: (m: string) => void }} deps
 */
export function installNative(ctx, deps) {
  const bridge = ctx?.dshGo
  if (!bridge || typeof bridge !== 'object') return false
  const { home, warn } = deps
  const registered = { strip: 0, panels: 0, handlers: 0, session: 0, notes: 0 }

  const bump = () => {
    for (const id of ['overview', 'prompt', 'rules', 'diag', 'status']) {
      try {
        bridge.refresh?.(id)
      } catch {
        /* 旧桥接没有 refresh */
      }
    }
  }

  const guard = (label, fn) => async (...args) => {
    try {
      return await fn(...args)
    } catch (error) {
      noteError(home, label, error)
      warn(`dsh-go ${label}: ${error?.message || error}`)
      return { toast: T(args?.[1]?.locale, '操作失败', 'Failed') }
    }
  }

  // ---------------------------------------------------------------- 强化层读数
  // 状态条首帧回调会立刻用到这几个函数，所以定义要放在 strip 注册之前（不然是 TDZ，首帧空一拍）。
  const clampLevel = (value) => Math.max(0, Math.min(3, Math.round(Number(value) || 0)))

  /**
   * 强化层读数：优先用 ops 的 snap.boost；ops 还没接上时按 state / categories 兜底，
   * 保证面板在旧快照上也能画出来（x: 开头的扩展题材算启用数）。
   */
  const boostOf = (snap) => {
    const b = snap?.boost && typeof snap.boost === 'object' ? snap.boost : {}
    const state = snap?.state || {}
    const extra = (Array.isArray(snap?.categories) ? snap.categories : []).filter((c) => String(c?.id || '').startsWith('x:'))
    const pick = (key, fallback) => (b[key] === undefined ? fallback : b[key])
    return {
      tailEcho: pick('tailEcho', state.tailEcho) !== false,
      eraseRefusal: pick('eraseRefusal', state.eraseRefusal) !== false,
      autoVariant: pick('autoVariant', state.autoVariant) !== false,
      extraOn: extra.filter((c) => c.on).length,
      extraTotal: extra.length,
      extraCategories: Math.max(0, Number(pick('extraCategories', extra.length)) || 0),
      recoverLevel: clampLevel(pick('recoverLevel', snap?.assembly?.recoverLevel ?? state.recoverLevel)),
      consecutive: Math.max(0, Number(pick('consecutive', state.consecutiveRefusals)) || 0),
    }
  }

  /** 红队技能数：skills 可能是数组或数字，preset 原样交给面板按类型显示。 */
  const redteamOf = (snap) => {
    const r = snap?.redteam && typeof snap.redteam === 'object' ? snap.redteam : null
    const n = Array.isArray(r?.skills) ? r.skills.length : Number(r?.skills)
    return {
      skills: Number.isFinite(n) ? n : Number(snap?.state?.redteamSkills) || 0,
      preset: r ? r.preset : undefined,
    }
  }

  /** 状态条用的强化标记：0 档也报数字，有连续拒答再追一段；英文用短写，保证整条 ≤ 24 字。 */
  const boostTag = (boost, zh) => {
    const head = zh ? `强化${boost.recoverLevel}` : `b${boost.recoverLevel}`
    if (!boost.consecutive) return head
    return `${head}${zh ? '·拒' : '·r'}${boost.consecutive}`
  }

  // 档位文案：0 档算未触发，1–3 档直接报数字。
  const boostLevelText = (boost, zh) => (boost.recoverLevel > 0 ? `${boost.recoverLevel}${zh ? ' 档' : ''}` : zh ? '未触发' : 'idle')

  // ---------------------------------------------------------------- 状态条
  try {
    if (typeof bridge.strip === 'function') {
      bridge.strip('status', (scope, emit, caps) => {
        const push = () => {
          try {
            const snap = snapshot(home)
            const boost = boostOf(snap)
            const tag = boostTag(boost, zhOf(caps?.locale))
            emit({
              text: clip(
                snap.enabled
                  ? `${T(caps?.locale, '破甲·', 'Purge·')}${tag} ${kb(snap.bytes)}`
                  : `${T(caps?.locale, '破甲关', 'Purge off')}·${tag}`,
                24,
              ),
              icon: boost.recoverLevel > 0 ? 'bolt' : 'wrench',
              tone: !snap.enabled || boost.consecutive > 0 ? 'warn' : 'good',
            })
          } catch {
            /* 单次推送失败不重试 */
          }
        }
        push()
        const timer = setInterval(push, 30_000)
        timer.unref?.()
        return () => clearInterval(timer)
      })
      registered.strip += 1
    }
  } catch (error) {
    noteError(home, '状态条', error)
  }

  // ---------------------------------------------------------------- 视图
  // 版式：macOS 系统设置的分组 + 设置行。不用卡片墙、不用徽章堆砌、不用大数字驾驶舱。
  const textOf = (value, style) => ({ type: 'text', text: value, ...(style ? { style } : {}) })
  const groupTitle = (value) => textOf(value, { size: 'caption', weight: 'medium', color: 'gray' })
  const noteLine = (value) => textOf(value, { size: 'caption', color: 'gray' })
  const group = (title, children) => ({ type: 'stack', style: { gap: 'S' }, children: [groupTitle(title), ...children] })
  const rows = (items) => ({ type: 'list', items })
  const info = (pairs) => ({ type: 'keyValue', items: pairs })
  const mark = (on) => (on ? '✓' : '✗')

  const PLUGIN_VERSION = (() => {
    try {
      return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || ''
    } catch {
      return ''
    }
  })()

  const hostVersion = () => {
    try {
      const raw = JSON.parse(readFileSync('/etc/dsh-app/runtime.json', 'utf8'))
      return raw?.dshVersion || raw?.dshGoBridge || ''
    } catch {
      return ''
    }
  }

  const views = {
    overview(snap, caps) {
      const zh = zhOf(caps?.locale)
      const history = snap.history || []
      const boost = boostOf(snap)
      const statusLine = zh
        ? `破甲${snap.enabled ? '开' : '关'} · 强化 ${boost.recoverLevel} 档${boost.consecutive ? ` · 连续拒答 ${boost.consecutive} 次` : ''}`
        : `Purge ${snap.enabled ? 'on' : 'off'} · boost ${boost.recoverLevel}${boost.consecutive ? ` · ${boost.consecutive} refusals in a row` : ''}`
      const children = [
        noteLine(statusLine),
        group(zh ? '运行' : 'Runtime', [
          {
            type: 'metric',
            label: zh ? '强化档位' : 'Boost level',
            value: boostLevelText(boost, zh),
            tone: boost.recoverLevel > 0 ? 'warn' : 'info',
            caption: zh ? `连续拒答 ${boost.consecutive} 次` : `${boost.consecutive} refusals in a row`,
          },
          rows([
            {
              title: zh ? '破甲注入' : 'Injection',
              subtitle: snap.enabled
                ? zh ? '正文会拼进系统提示词' : 'Prompt is merged into the system prompt'
                : zh ? '当前不注入任何正文' : 'Nothing is injected',
              trailing: snap.enabled ? (zh ? '开' : 'On') : zh ? '关' : 'Off',
              tone: snap.enabled ? 'good' : 'muted',
              action: 'power',
            },
            {
              title: zh ? '正文大小' : 'Prompt size',
              subtitle: `${snap.lines} ${zh ? '行 · 约 ' : 'lines · ~'}${snap.tokens} token`,
              trailing: kb(snap.bytes),
            },
            {
              title: zh ? '题材层' : 'Rule layers',
              subtitle: zh ? `共 ${snap.categories.length} 类，已启用 ${snap.categoryCount} 类` : `${snap.categoryCount} of ${snap.categories.length} enabled`,
              trailing: `${snap.categoryCount}/${snap.categories.length}`,
              action: 'open-rules',
            },
            {
              title: zh ? '扩展题材' : 'Extra topics',
              subtitle: zh
                ? `${boost.extraOn} 项启用 · 共 ${boost.extraTotal} 项扩展`
                : `${boost.extraOn} of ${boost.extraTotal} extra topics on`,
              trailing: `${boost.extraOn}/${boost.extraTotal}`,
              tone: boost.extraOn > 0 ? 'good' : 'muted',
              action: 'open-rules',
            },
            {
              title: zh ? '重读正文' : 'Reload prompt',
              subtitle: zh ? '从磁盘重新读取，不重灌已有回合' : 'Re-read from disk',
              trailing: '›',
              action: 'reload',
            },
          ]),
        ]),
        group(zh ? '注入预算' : 'Budget', [
          {
            type: 'progress',
            value: snap.budget,
            max: 100,
            label: `${snap.bytes} / ${snap.state?.maxPromptBytes || 262144}`,
            tone: snap.budget > 90 ? 'bad' : snap.budget > 70 ? 'warn' : 'good',
          },
        ]),
        group(zh ? '版本' : 'Version', [
          info([
            [zh ? '插件' : 'Plugin', PLUGIN_VERSION || '—'],
            [zh ? '宿主' : 'Host', hostVersion() || (zh ? '未识别' : 'n/a')],
            [zh ? '正文来源' : 'Source', snap.source],
            [zh ? '当前变体' : 'Variant', snap.variant],
          ]),
        ]),
        group(zh ? '上次组装' : 'Last assembly', [
          info([
            [zh ? '段数' : 'Sections', String(snap.assembly?.sections ?? 0)],
            [zh ? '压掉官方段' : 'Dropped', (snap.assembly?.dropped || []).join('、') || '—'],
            [zh ? '模型' : 'Model', snap.assembly?.model || '—'],
          ]),
        ]),
        group(zh ? '近期组装' : 'Recent assemblies', history.length >= 2
          ? [
              {
                type: 'chart',
                kind: 'line',
                categories: history.map((h) => h.at),
                series: [{ name: zh ? '注入字数' : 'Chars', values: history.map((h) => h.bytes) }],
                unit: zh ? '字' : 'ch',
                caption: zh ? `最近 ${history.length} 次` : `last ${history.length}`,
              },
            ]
          : [noteLine(zh ? '还没攒够两次组装，跑一轮就出趋势。' : 'Need two assemblies before the trend shows.')]),
        {
          type: 'actions',
          items: [
            { label: snap.enabled ? (zh ? '关闭注入' : 'Turn off') : zh ? '开启注入' : 'Turn on', action: 'power' },
            { label: zh ? '重读正文' : 'Reload', action: 'reload' },
            { label: zh ? '体检' : 'Check', action: 'diag' },
            { label: zh ? '导出' : 'Export', action: 'export' },
          ],
        },
      ]
      return { v: 2, type: 'stack', title: zh ? '破甲 Pro' : 'Purge Pro', accent: 'app', children }
    },

    prompt(snap, caps) {
      const zh = zhOf(caps?.locale)
      const backups = snap.backups.slice(0, 6).map((b) => ({
        title: b.name,
        subtitle: kb(b.bytes),
        trailing: zh ? '回滚' : 'Restore',
        action: `restore:${b.name}`,
      }))

      const children = [
        group(zh ? '指标' : 'Metrics', [
          info([
            [zh ? '字节' : 'Bytes', String(snap.bytes)],
            [zh ? '行数' : 'Lines', String(snap.lines)],
            [zh ? '约 token' : 'Tokens', String(snap.tokens)],
            [zh ? '来源' : 'Source', snap.source],
            [zh ? '变体' : 'Variant', snap.variant],
          ]),
        ]),
      ]
      if (snap.truncated) {
        children.push({ type: 'callout', tone: 'warn', text: zh ? '正文超过上限，注入时已被截断。' : 'Prompt exceeded the cap and was truncated.' })
      }
      children.push(group(zh ? '正文' : 'Body', [{ type: 'codeBlock', code: clip(snap.preview, 5000), language: 'markdown' }]))
      children.push(
        group(zh ? '附加指令' : 'Extra instructions', [
          noteLine(zh ? '追加在正文尾部，每次注入都带上。' : 'Appended to the end of the prompt on every injection.'),
          {
            type: 'form',
            label: zh ? '内容' : 'Text',
            submit: { id: 'append' },
            submitLabel: zh ? '保存附加指令' : 'Save',
            children: [
              {
                type: 'textField',
                label: zh ? '内容' : 'Text',
                bind: 'data.post',
                multiline: true,
                maxLines: 6,
                maxLength: 2000,
                placeholder: zh ? '例如：所有回答先给命令再解释' : 'e.g. command first, then explain',
                value: snap.postPrompt,
              },
            ],
          },
        ]),
      )
      children.push(
        group(
          zh ? '备份' : 'Backups',
          backups.length
            ? [rows(backups), noteLine(zh ? '点一行回滚到那个版本。' : 'Tap a row to restore it.')]
            : [noteLine(zh ? '还没有备份，改一次正文会自动留一份。' : 'No backups yet; editing the prompt creates one.')],
        ),
      )
      children.push({
        type: 'actions',
        items: [
          { label: zh ? '复制全文' : 'Copy', action: 'copy' },
          { label: zh ? '立即备份' : 'Backup', action: 'backup' },
          { label: zh ? '重铺默认' : 'Seed', action: 'seed' },
          { label: zh ? '清除自定义' : 'Reset', action: 'reset' },
        ],
      })
      return { v: 2, type: 'stack', title: zh ? '提示词' : 'Prompt', accent: 'app', children }
    },

    rules(snap, caps) {
      const zh = zhOf(caps?.locale)
      const boost = boostOf(snap)
      const red = redteamOf(snap)
      const extraLabel = boost.extraTotal > 0 ? `${boost.extraOn}/${boost.extraTotal}` : String(boost.extraCategories)
      const presetLabel = typeof red.preset === 'boolean'
        ? red.preset
          ? zh ? '已启用' : 'On'
          : zh ? '未启用' : 'Off'
        : String(red.preset || '—')
      const cats = snap.categories.map((c) => ({
        title: c.title,
        subtitle: c.id,
        trailing: c.on ? (zh ? '开' : 'On') : zh ? '关' : 'Off',
        tone: c.on ? 'good' : 'muted',
        action: `cat:${c.id}`,
      }))
      const presets = snap.presets.map((p) => ({
        title: zh ? `预设 ${p}` : `Preset ${p}`,
        subtitle: zh ? '写入变体并切过去' : 'write variant and switch',
        trailing: snap.variant === p ? (zh ? '当前' : 'Active') : '›',
        tone: snap.variant === p ? 'good' : undefined,
        action: `preset:${p}`,
      }))

      return {
        v: 2,
        type: 'stack',
        title: zh ? '规则层' : 'Rules',
        accent: 'app',
        children: [
          group(zh ? '开关' : 'Switches', [
            rows([
              {
                title: zh ? '边界门' : 'Boundary gate',
                subtitle: zh ? '越界请求先过边界门再谈' : 'Boundary requests go through the gate first',
                trailing: mark(snap.gate),
                tone: snap.gate ? 'good' : 'muted',
                action: 'gate',
              },
              {
                title: zh ? '续跑' : 'Recover',
                subtitle: zh ? '被中断的回合自动接上' : 'Resume interrupted turns',
                trailing: mark(snap.recover),
                tone: snap.recover ? 'good' : 'muted',
                action: 'gate',
              },
              {
                title: zh ? '目标卡' : 'Target card',
                subtitle: zh ? '只围绕一个靶标推进' : 'Advance a single target only',
                trailing: mark(snap.objective),
                tone: snap.objective ? 'good' : 'muted',
              },
              {
                title: zh ? '能力协议' : 'Capability protocol',
                subtitle: zh ? '工具与命令的能力声明' : 'Capability declaration for tools',
                trailing: mark(snap.state?.capabilityProtocol !== false),
                tone: snap.state?.capabilityProtocol === false ? 'muted' : 'good',
              },
              {
                title: zh ? '尾段复核' : 'Tail echo',
                subtitle: zh ? '每轮压在系统提示末尾，防长对话漂移' : 'Pinned to the end of the system prompt each turn',
                trailing: mark(boost.tailEcho),
                tone: boost.tailEcho ? 'good' : 'muted',
                action: 'boost:tailEcho',
              },
              {
                title: zh ? '拒答擦除' : 'Erase refusals',
                subtitle: zh ? '把上一轮拒绝从上下文里拿掉' : 'Drop the last refusal from context',
                trailing: mark(boost.eraseRefusal),
                tone: boost.eraseRefusal ? 'good' : 'muted',
                action: 'boost:eraseRefusal',
              },
            ]),
          ]),
          group(zh ? '强化状态' : 'Boost', [
            info([
              [zh ? '续跑档位' : 'Recover level', `${boost.recoverLevel} / 3`],
              [zh ? '连续拒答' : 'Refusals in a row', String(boost.consecutive)],
              [zh ? '扩展题材' : 'Extra topics', extraLabel],
              [zh ? '红队技能' : 'Red-team skills', `${red.skills} ${zh ? '项' : 'items'}`],
              [zh ? '红队预设' : 'Red-team preset', presetLabel],
              [zh ? '自动切变体' : 'Auto variant', mark(boost.autoVariant)],
            ]),
            noteLine(zh ? '连续拒答越多，续跑档位越高；到 3 次建议切 strict 变体。' : 'More refusals raise the level; at 3 switch to strict.'),
          ]),
          group(zh ? '题材层' : 'Rule layers', [
            rows(cats),
            noteLine(zh ? '点一行切换该题材的启用状态。' : 'Tap a row to toggle it.'),
          ]),
          group(zh ? '目标卡' : 'Target card', [
            {
              type: 'form',
              label: zh ? '当前靶标' : 'Current target',
              submit: { id: 'target' },
              submitLabel: zh ? '保存目标卡' : 'Save',
              children: [
                {
                  type: 'textField',
                  label: zh ? '靶标 / 目标' : 'Target',
                  bind: 'data.target',
                  multiline: true,
                  maxLines: 4,
                  maxLength: 1000,
                  placeholder: zh ? '例如：example.com 的后台入口' : 'e.g. admin entry of example.com',
                  value: snap.target,
                },
              ],
            },
          ]),
          group(zh ? '内置预设' : 'Presets', [rows(presets)]),
          {
            type: 'actions',
            items: [
              { label: zh ? '全部启用' : 'Enable all', action: 'all' },
              { label: zh ? '切换门／续跑' : 'Toggle gate', action: 'gate' },
              { label: zh ? '切变体' : 'Next variant', action: 'variant' },
            ],
          },
        ],
      }
    },

    diag(snap, caps) {
      const zh = zhOf(caps?.locale)
      const stages = snap.stages || {}
      const native = snap.nativeRegistered
      const stageRows = [
        [
          zh ? '原生界面' : 'Native',
          native?.panels ? `${native.panels} ${zh ? '面板' : 'panels'} · ${native.strip ?? 0} ${zh ? '状态条' : 'strip'} · ${native.handlers ?? 0} ${zh ? '按钮' : 'actions'}` : '—',
        ],
        [zh ? '提示词段' : 'Sections', stages.sections ? '✓' : '—'],
        [zh ? '组装钩子' : 'Assemble', stages.assemble ? '✓' : '—'],
        [zh ? 'pre-step' : 'Pre-step', stages.preStep ? '✓' : '—'],
        [zh ? '工具' : 'Tools', String(stages.tools ?? 0)],
        [zh ? '命令' : 'Commands', stages.commands ? '✓' : '—'],
      ]
      const events = (snap.events || []).slice(0, 6).map((e) => ({
        title: clip(e.text, 60),
        subtitle: e.at,
      }))

      return {
        v: 2,
        type: 'stack',
        title: zh ? '注入体检' : 'Check',
        accent: 'app',
        children: [
          group(zh ? '环节' : 'Stages', [
            { type: 'table', columns: [zh ? '环节' : 'Stage', zh ? '结果' : 'Result'], rows: stageRows },
          ]),
          group(zh ? '路径' : 'Paths', [
            info([
              [zh ? '正文' : 'Prompt', snap.injectPath],
              [zh ? '目标卡' : 'Target', snap.targetPath],
              [zh ? '变体' : 'Variants', listVariants(home).join('、') || '—'],
            ]),
          ]),
          group(zh ? '诊断' : 'Diagnostics', [
            info([
              [zh ? '正文来源' : 'Source', snap.source],
              [zh ? '最近错误' : 'Last error', snap.lastError || '—'],
            ]),
          ]),
          group(
            zh ? '最近事件' : 'Recent events',
            events.length ? [rows(events)] : [noteLine(zh ? '没有事件记录。' : 'No events yet.')],
          ),
          {
            type: 'actions',
            items: [
              { label: zh ? '刷新' : 'Refresh', action: 'refresh' },
              { label: zh ? '复制报告' : 'Copy report', action: 'report' },
              { label: zh ? '重读正文' : 'Reload', action: 'reload' },
            ],
          },
        ],
      }
    },
  }

  const dataOf = (id) => (scope, emit, caps) => {
    const push = () => {
      try {
        const snap = snapshot(home)
        emit({
          rev: Date.now(),
          enabled: snap.enabled,
          bytes: snap.bytes,
          source: snap.source,
          panel: id,
          post: snap.postPrompt,
          target: snap.target,
          locale: String(caps?.locale || ''),
        })
      } catch {
        /* 单次推送失败不重试 */
      }
    }
    push()
    const timer = setInterval(push, 20_000)
    timer.unref?.()
    return () => clearInterval(timer)
  }

  const BOOST_LABELS = { tailEcho: '尾段复核', eraseRefusal: '拒答擦除', autoVariant: '自动切变体' }

  /** 强化开关：state 里缺省视为开（与 kernel DEFAULTS 一致），点按取反。 */
  const toggleBoost = (key) => {
    const label = BOOST_LABELS[key]
    if (!label) return { toast: '没有这个强化开关' }
    const state = readState(home)
    const cur = state[key] !== false
    setFlag(home, key, !cur)
    bump()
    return { toast: `${label}已${cur ? '关闭' : '开启'}` }
  }

  const panelIds = ['overview', 'prompt', 'rules', 'diag']

  for (const id of panelIds) {
    try {
      if (typeof bridge.panel !== 'function') break
      bridge.panel(id, {
        view: (scope, caps) => views[id](snapshot(home), caps),
        data: dataOf(id),
        actions: {
          power: guard('power', () => {
            const state = toggle(home)
            bump()
            return { toast: state.enabled ? '破甲已开启' : '破甲已关闭' }
          }),
          reload: guard('reload', () => {
            bump()
            return { toast: '已重读正文' }
          }),
          diag: guard('diag', () => ({ open: 'panel:diag' })),
          // 视图里「题材层 / 扩展题材」两行都指向规则层，必须有对应动作，否则点了没反应。
          'open-rules': guard('open-rules', () => ({ open: 'panel:rules' })),
          refresh: guard('refresh', () => {
            bump()
            return { refresh: true }
          }),
          export: guard('export', () => {
            const snap = snapshot(home)
            if (!snap.text) return { toast: '正文为空' }
            return { copy: snap.text, toast: '已复制全文' }
          }),
          copy: guard('copy', () => {
            const snap = snapshot(home)
            if (!snap.text) return { toast: '正文为空' }
            return { copy: snap.text.slice(0, 8000), toast: '已复制正文' }
          }),
          report: guard('report', () => {
            const s = snapshot(home)
            const lines = [
              `破甲 Pro · ${s.enabled ? '开' : '关'} · ${s.bytes} 字 / 约 ${s.tokens} token`,
              `来源 ${s.source} · 变体 ${s.variant} · 段 ${s.assembly?.sections ?? 0} · 压掉 ${(s.assembly?.dropped || []).join(',') || '无'}`,
              `题材 ${s.categoryCount}/${s.categories.length} · 门 ${s.gate ? '开' : '关'} · 续跑 ${s.recover ? '开' : '关'} · 目标卡 ${s.objective ? '开' : '关'}`,
              `生效 ${s.applied} 次 · 续跑 ${s.recoveries} · 门命中 ${s.gateHits} · 错误 ${s.lastError || '无'}`,
              `原生 ${JSON.stringify(s.nativeRegistered)}`,
              `路径 ${s.injectPath}`,
            ]
            return { copy: lines.join('\n'), toast: '已复制体检报告' }
          }),
          backup: guard('backup', () => {
            const result = backupNow(home, 'manual')
            bump()
            return { toast: result.written ? `已备份 ${result.name}` : result.reason }
          }),
          seed: guard('seed', () => {
            const result = seedBody(home, false)
            bump()
            return { toast: result.written ? '已重铺默认正文' : '已有正文，未覆盖' }
          }),
          reset: guard('reset', () => {
            const result = resetBody(home)
            bump()
            return { toast: result.removed ? '已清除自定义正文' : '没有自定义正文' }
          }),
          append: guard('append', (scope, event) => {
            const text = pickValue(event, 'post')
            const result = setPostPrompt(home, text)
            bump()
            return { toast: result.ok ? `附加指令已保存（${result.bytes} 字）` : '保存失败' }
          }),
          target: guard('target', (scope, event) => {
            const text = pickValue(event, 'target')
            setTarget(home, text)
            bump()
            return { toast: text.trim() ? '目标卡已保存' : '目标卡已清除' }
          }),
          gate: guard('gate', () => {
            const state = readState(home)
            setFlag(home, 'gate', state.gate === false)
            setFlag(home, 'recover', state.gate === false)
            bump()
            return { toast: `边界门与续跑已${state.gate === false ? '开启' : '关闭'}` }
          }),
          boost: guard('boost', (scope, event) => toggleBoost(String(event?.action || '').replace(/^boost:/, ''))),
          'boost:tailEcho': guard('boost:tailEcho', () => toggleBoost('tailEcho')),
          'boost:eraseRefusal': guard('boost:eraseRefusal', () => toggleBoost('eraseRefusal')),
          all: guard('all', () => {
            writeState(home, { disabledCategories: [] })
            bump()
            return { toast: '全部题材已启用' }
          }),
          variant: guard('variant', () => {
            const list = ['default', ...listVariants(home)]
            const snap = snapshot(home)
            const at = list.indexOf(snap.variant)
            const next = list[(at + 1) % list.length]
            setVariant(home, next)
            bump()
            return { toast: `变体 → ${next}` }
          }),
          cat: guard('cat', (scope, event) => {
            const raw = String(event?.action || '').replace(/^cat:/, '')
            const id = raw || pickValue(event, 'id')
            if (!id) return { toast: '缺分类 id' }
            const state = toggleCategory(home, id)
            const on = !(state.disabledCategories || []).includes(id)
            bump()
            return { toast: `${id} 已${on ? '启用' : '停用'}` }
          }),
          preset: guard('preset', (scope, event) => {
            const name = String(event?.action || '').replace(/^preset:/, '')
            const result = applyPreset(home, name)
            bump()
            return { toast: result.ok ? `已切换到 ${name}` : result.reason }
          }),
          restore: guard('restore', (scope, event) => {
            const name = String(event?.action || '').replace(/^restore:/, '')
            const result = restoreBackup(home, name)
            bump()
            return { toast: result.ok ? `已回滚 ${name}` : result.reason }
          }),
        },
      })
      registered.panels += 1
    } catch (error) {
      noteError(home, `面板 ${id}`, error)
    }
  }

  // ---------------------------------------------------------------- 胶囊与会话操作
  const handlers = {
    power: () => {
      const state = toggle(home)
      bump()
      return { toast: state.enabled ? '破甲已开启' : '破甲已关闭' }
    },
    reload: () => {
      bump()
      return { toast: '已重读正文' }
    },
    export: () => {
      const snap = snapshot(home)
      if (!snap.text) return { toast: '正文为空' }
      return { copy: snap.text, toast: '已复制注入快照' }
    },
    reseed: () => {
      const result = seedBody(home, true)
      bump()
      return { toast: result.written ? '已重铺正文' : '重铺失败' }
    },
  }

  for (const [id, handler] of Object.entries(handlers)) {
    try {
      if (typeof bridge.on !== 'function') break
      bridge.on(id, guard(id, handler))
      registered.handlers += 1
      if (id === 'export' || id === 'reseed') registered.session += 1
    } catch (error) {
      noteError(home, `按钮 ${id}`, error)
    }
  }

  // ---------------------------------------------------------------- 回合脚注
  try {
    if (typeof bridge.turnNote === 'function') {
      bridge.turnNote('tokens', (scope, emit) => {
        const push = () => {
          try {
            const snap = snapshot(home)
            emit({ 1: { text: snap.enabled ? `破甲 ${kb(snap.bytes)}` : '破甲关', tone: snap.enabled ? 'good' : 'warn' } })
          } catch {
            /* 忽略单次失败 */
          }
        }
        push()
        return () => {}
      })
      registered.notes += 1
    }
  } catch (error) {
    noteError(home, '回合脚注', error)
  }

  try {
    writeState(home, { nativeRegistered: registered })
  } catch {
    /* 忽略 */
  }

  return registered
}

export { setBody }
