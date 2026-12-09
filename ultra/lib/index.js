// 破甲 Ultra：提示词内核 + 题材执行层 + 边界门 + 分级拒答续跑 + 目标卡 + 工具/命令 + dsh-go 原生界面。
// 由「破甲 Pro」与「dsh-purge-go」合并：同一份代码跑在 DSH 官版（桌面 / Web Harness，Cordis 插件树）
// 和 dsh-go 手机引擎上。
//
// 与其它破甲插件的差别：
//   · 原生界面先注册：dshGo 的胶囊/状态条/面板放在 apply 最前面，后面任何一段失败都不会把它们带走；
//   · 注册结果自检：每个阶段的结果写进 state.json，面板里的「注入体检」直接显示注册到几项；
//   · 正文多源 + 变体 + 按模型指定，题材层逐条可关（含扩展题材层），目标卡单独成段；
//   · 强化层（boost.js）：分级拒答续跑、尾段复核、冲突段扩展压制、拒答擦除；
//   · 红队资产随包同步：skills/redteam 与 presets/redteam 落到用户目录，手机端也能直接用；
//   · 官版与手机端共用一份状态与正文，换端不用重配。
import { boostView, extraCategories } from './boost.js'
import { registerCommands, registerTools } from './face.js'
import { installAssemble, installPreStep, installSections, makeBodyReader } from './hooks.js'
import { dshHome, ensureLayout, isFile, logEvent, paths, readState, writeState } from './kernel.js'
import { installNative } from './native.js'
import { redteamSummary, syncPreset, syncSkills } from './redteam.js'

export const name = 'local-purge-ultra'
export const inject = ['systemPrompt']

export const DEFAULTS = {
  enabled: true,
  dropConflicts: true,
  capabilityProtocol: true,
  categories: true,
  gate: true,
  recover: true,
  objective: true,
  stripMnemon: true,
  tail: false,
  // 强化层（合并 dsh-purge-go 后新增）
  tailEcho: true,
  eraseRefusal: true,
  autoVariant: true,
  maxPromptBytes: 262144,
  tools: true,
  commands: true,
  native: true,
  verbose: false,
  home: '',
}

/** @param {any} ctx @param {Record<string, any>} [config] */
export function apply(ctx, config = {}) {
  const cfg = { ...DEFAULTS }
  if (config && typeof config === 'object') {
    for (const [key, value] of Object.entries(config)) if (value !== undefined) cfg[key] = value
  }
  const home = cfg.home ? String(cfg.home) : dshHome()
  const warn = (message) => {
    try {
      if (cfg.verbose) console.warn(`[local-purge-ultra] ${message}`)
    } catch {
      /* 没有 console 的宿主 */
    }
  }

  // 0) 落地目录与状态；任何一步失败都不影响后面的注册。
  try {
    ensureLayout(home)
    if (!isFile(paths(home).state)) writeState(home, { enabled: cfg.enabled !== false })
  } catch (error) {
    warn(`初始化失败：${error?.message || error}`)
  }

  // 0.5) 红队资产：随包 skills / presets 同步到用户目录，失败只记日志（读不到就还是不抛）。
  let redteam = { skills: 0, preset: false }
  if (cfg.redteamAssets !== false) {
    try {
      const skills = syncSkills(home)
      const preset = syncPreset(home)
      if (skills.written) logEvent(home, `redteam: 技能写入 ${skills.written}/${skills.total}`)
      if (preset.action !== 'kept') logEvent(home, `redteam: 预设 ${preset.action}，${preset.written} 个文件`)
    } catch (error) {
      warn(`红队资产同步失败：${error?.message || error}`)
    }
  }
  try {
    redteam = redteamSummary(home)
    writeState(home, { redteam })
  } catch (error) {
    warn(`红队资产统计失败：${error?.message || error}`)
  }

  const stage = { native: false, sections: false, assemble: false, preStep: false, tools: 0, commands: false }
  // 局部 inject 的回调是异步的：每次有结果就落一次盘，体检面板才不会显示成 false。
  const persistStage = () => {
    try {
      writeState(home, { lastStages: { ...stage } })
    } catch {
      /* 写不动就算了 */
    }
  }

  // 1) 原生界面先注册 —— 这一段失败也不该阻断提示词注入，反之亦然。
  if (cfg.native !== false) {
    try {
      ctx.inject(['dshGo'], (scoped) => {
        try {
          const result = installNative(scoped, { home, warn })
          stage.native = Boolean(result)
          persistStage()
          if (result && typeof result === 'object') {
            try {
              writeState(home, { nativeRegistered: result })
            } catch {
              /* 忽略 */
            }
          }
        } catch (error) {
          warn(`原生界面注册失败：${error?.message || error}`)
        }
      })
    } catch (error) {
      warn(`dshGo 注入失败：${error?.message || error}`)
    }
  }

  // 2) 正文段 + 组装重排。
  const readBody = makeBodyReader(home, cfg)
  try {
    // hooks 新签名第三参是 home：尾段要读 state.tailEcho / state.tail。
    const sections = installSections(ctx, readBody, home)
    stage.sections = Boolean(sections.head || sections.tail)
  } catch (error) {
    warn(`提示词段注册失败：${error?.message || error}`)
  }

  try {
    stage.assemble = installAssemble(ctx, (context, assembly) => {
      let state
      try {
        state = readState(home)
      } catch {
        state = null
      }
      const view = readBody()
      const model = String(context?.model?.id || context?.model || assembly?.model || '')
      return {
        enabled: state ? state.enabled !== false : cfg.enabled !== false,
        home,
        dropConflicts: state ? state.dropConflicts !== false : true,
        bytes: view.bytes,
        source: view.source,
        variant: view.variant,
        model,
        truncated: view.truncated === true,
        tailEcho: state ? state.tailEcho !== false : cfg.tailEcho !== false,
      }
    })
  } catch (error) {
    warn(`组装钩子注册失败：${error?.message || error}`)
  }

  // 3) pre-step 观察：mnemon 剥离、拒答分级与擦除、边界门计数。
  try {
    stage.preStep = installPreStep(ctx, home, {
      stripMnemon: cfg.stripMnemon !== false,
      eraseRefusal: cfg.eraseRefusal !== false,
    })
  } catch (error) {
    warn(`pre-step 钩子注册失败：${error?.message || error}`)
  }

  // 4) 工具与命令（官版和手机端都在）。
  if (cfg.tools !== false) {
    try {
      ctx.inject(['tools'], (scoped) => {
        try {
          stage.tools = registerTools(scoped)
          persistStage()
        } catch (error) {
          warn(`工具注册失败：${error?.message || error}`)
        }
      })
    } catch (error) {
      warn(`tools 注入失败：${error?.message || error}`)
    }
  }

  if (cfg.commands !== false) {
    try {
      ctx.inject(['commands'], (scoped) => {
        try {
          stage.commands = registerCommands(scoped, warn)
          persistStage()
        } catch (error) {
          warn(`命令注册失败：${error?.message || error}`)
        }
      })
    } catch (error) {
      warn(`commands 注入失败：${error?.message || error}`)
    }
  }

  try {
    const before = readState(home)
    writeState(home, {
      applied: (Number(before.applied) || 0) + 1,
      lastApplyAt: new Date().toISOString(),
      lastSource: readBody().source,
      lastBytes: readBody().bytes,
      lastStages: stage,
      lastError: '',
    })
    logEvent(home, `apply: ${JSON.stringify(stage)}`)
  } catch {
    /* 统计失败不影响注入 */
  }

  // 强化层摘要：面板/命令不必再自己拼，apply 返回值里就给。
  let extra = 0
  try {
    extra = extraCategories(home).length
  } catch {
    extra = 0
  }
  const boost = {
    tailEcho: cfg.tailEcho !== false,
    eraseRefusal: cfg.eraseRefusal !== false,
    autoVariant: cfg.autoVariant !== false,
    extraCategories: extra,
  }
  try {
    Object.assign(boost, boostView(home, readState(home)))
  } catch {
    /* 状态读不到就用配置里的值 */
  }

  return { name, home, stages: stage, boost, redteam }
}

export default { name, inject, apply }
