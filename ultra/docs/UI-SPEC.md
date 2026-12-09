# dsh-purge · Apple Native UI 设计系统

> 版本 v1.0 · 状态：**设计基准（冻结）**
> 适用：`local-purge-pro`（主）、`dsh-purge-go`
> 载体：dsh-go 原生面板 · 视图协议 NA v1 / v2
> 基准：macOS System Settings（布局）+ Xcode（编辑区）+ Activity Monitor（诊断）

---

## 0. 三条硬约束

1. **不新增功能**。本文档只重新组织已有能力，不引入项目里不存在的机制。
2. **不改核心逻辑**。所有页面都是 `lib/ops.js` / `lib/kernel.js` 已有函数的一层视图，不新增写盘、网络或 hook 行为。
3. **做不到的写清楚**。载体不支持的东西列在 §1，给替代方案，不假装有。

---

## 1. 载体现实 → 设计映射

| 规格要求 | 载体能力 | 落地方式 |
| --- | --- | --- |
| 主窗口 | 无窗口概念，面板即页面 | 面板 = 窗口，`title` 即窗口标题 |
| 左侧 Sidebar | 无侧栏容器 | **顶部页签** `tabs`（≤8 页），窄屏等价形态 |
| Toolbar | 无工具栏 | 页面底部 `actions`（≤4 项） |
| Detail View | 页签内容区 | 原生 |
| Hover 悬停 | **手机无指针，不存在** | 映射为 **Press 按压**；桌面端由宿主自行提供 |
| Selected 选中 | 页签选中态、列表当前项 | `tabs` 选中 + 行 `tone: good` + `subtitle: 当前` |
| Disabled 禁用 | 无独立禁用态 | **不渲染该行**，或渲染但去掉 `action`（只读行） |
| 模态弹窗栈 | 无多级 modal | `confirm` 组件做二次确认；短面板用 `presentation: "sheet"` |
| 独立窗口 / 分栏 | 无 | 用分组 + 页签表达层级 |
| SF Pro | 系统字体，App 决定 | 符合预期，不指定字体 |
| SF Symbols | `icon` 白名单枚举 | 仅用于面板声明与胶囊，页面内不用（§3.6） |
| 圆角 / 阴影 / 渐变 / 透明度 | 被 App 保留，写入无效 | 明确不做 |
| 动效参数 | 不暴露 | 只用 App 自身按压与转场 |
| 8pt 间距 | `S=8 / M=12 / L=16` | 原生支持 |
| Light / Dark | 自动跟随 | 同一套 token，App 负责映射 |

**结论**：能复刻 System Settings 的信息秩序，不能复刻它的窗口外壳。秩序来自分组、留白、层级与克制的颜色。

---

## 2. 设计令牌

### 2.1 颜色角色（只用这五种）

| 角色 | 取值 | 用途 |
| --- | --- | --- |
| 主色 | `accent: "app"` | 跟随用户主题色，全项目唯一强调色 |
| 正文 | App 默认 ink | 设置行标题 |
| 次要 | `style.color: "gray"` | 分组标题、说明、副标题 |
| 正常 | `tone: "good"` | 开启、通过、当前项 |
| 注意 | `tone: "warn"` | 接近上限、可清理项 |
| 危险 | `tone: "bad"` | 失败、超限、破坏性 |
| 中性 | `tone: "muted"` | 关闭、未设置、不适用 |

规则：一屏内语义色 ≤2 处；正常项不上色；禁止具名色（red/violet/pink）做装饰。

### 2.2 字号（只用三档）

| 档位 | 值 | 用途 |
| --- | --- | --- |
| body | 16 | 设置行标题、正文 |
| caption | 13 | 分组标题、说明、时间戳 |
| mono | 14 | `codeBlock`（App 自带） |

`display / title / subtitle` 禁用——多档位是大数字仪表盘的起点。`semibold / bold` 禁用。

### 2.3 间距与禁用键

- 分组内 `style.gap: "S"`；分组间交给 App。
- 禁用：`padding` `gap(除 S/M/L)` `gradient` `shadow` `radius` `opacity` `fontFamily` `fontSize` `width` `height` `position` `transform`。

---

## 3. 版式原语（八件套）

| # | 原语 | DSL | 约束 |
| --- | --- | --- | --- |
| 1 | Page | `stack(v2, title, accent:"app")` | 每面板一个，`title` ≤80 字 |
| 2 | Group | `stack(style.gap:"S")` + caption 灰标题 | 每页 3–6 组，标题 2–5 字名词 |
| 3 | SettingRow | `list` | title/subtitle/trailing/tone/action |
| 4 | InfoGroup | `keyValue` | ≤12 对 |
| 5 | DataTable | `table` | 2–3 列，只用于状态/记录 |
| 6 | Editor | `codeBlock` / `form+textField` | 预览 ≤5000 字，编辑 ≤2000 字 |
| 7 | ActionBar | `actions` | ≤4 项，不写 `style` |
| 8 | Notice | `text(caption)` / `callout` | info/warn/bad 三档 |

补充：`progress` 仅用于预算条（bar，非 ring）；`chart` 仅用于组装趋势（≥2 点）；`emptyState` 仅整页无内容时用。

---

## 4. 真实功能盘点（先有功能，再有界面）

### 4.1 状态模型（`purge-pro/state.json`，全部字段）

| 字段 | 类型 | 含义 | 出现在哪页 |
| --- | --- | --- | --- |
| `enabled` | bool | 总开关 | 概览 / 配置 |
| `variant` | str | 当前正文变体 | 概览 / 变体 |
| `byModel` | map | 模型 → 变体 | 变体 |
| `categories` | bool | 题材层总开关 | 规则层 / 偏好 |
| `disabledCategories` | array | 已停用的题材 id（8 类） | 规则层 |
| `gate` | bool | 边界门 | 规则层 / 偏好 |
| `recover` | bool | 续跑 | 规则层 / 偏好 |
| `objective` | bool | 目标卡 | 规则层 / 偏好 |
| `dropConflicts` | bool | 压掉宿主自带段落 | **装配** |
| `capabilityProtocol` | bool | 能力协议段 | **装配** |
| `stripMnemon` | bool | 去掉记忆指令段 | **装配** |
| `tail` | bool | 正文追加到末尾而非开头 | **装配** |
| `postPrompt` | str | 附加指令（≤2000 字） | Prompt |
| `history` | array | 最近 12 次组装 | 概览 / 记录 |
| `maxPromptBytes` | num | 正文上限（默认 262144） | 偏好 |
| `lastApplyAt` / `lastBytes` / `lastSource` / `lastModel` | — | 上次生效现场 | 记录 |
| `applied` / `gateHits` / `recoveries` | num | 计数器 | 记录 / 状态 |
| `lastError` | str | 最近错误 | 状态 |
| `lastStages` | map | 各环节是否挂上 | 状态 |
| `nativeRegistered` | map | 原生部件注册数 | 状态 |

### 4.2 操作清单（全部对应 `lib/ops.js` 已有函数）

`toggle` `setEnabled` `setVariant` `mapModel` `toggleCategory` `setFlag` `seedBody` `setBody` `resetBody` `backupNow` `restoreBackup` `applyPreset` `setPostPrompt` `setTarget` `applySnapshot`

**项目中没有的功能**（不设计、不实现、不画按钮）：

- 自动检查更新 / 下载安装包（`package.json` 无此能力，无网络请求）
- 补丁应用 / 撤销（`cordis.patch.yml` 是宿主挂载配置，不是可管理补丁）
- 用户账号 / 云同步 / 多设备
- 导出为文件（只有复制到剪贴板）

### 4.3 十二个模块 ↔ 真实功能映射

| # | 模块 | 真实承载 | 状态 |
| --- | --- | --- | --- |
| 1 | 主窗口与 Sidebar | 面板入口 + 页签 + 状态条 | 部分新增（编排层） |
| 2 | 概览 Dashboard | enabled/bytes/budget/categoryCount/assembly/history | 已有 |
| 3 | 状态与诊断 | stages/nativeRegistered/paths/lastError/events | 已有 |
| 4 | 配置管理 | enabled/variant/injectPath/seededAt | 已有 |
| 5 | Prompt 编辑器 | preview/postPrompt/backups | 已有 |
| 6 | Patch 管理 | **实为装配**：dropConflicts/capabilityProtocol/stripMnemon/tail | 已有字段，需新页 |
| 7 | Rule Sets 管理 | categories/presets/gate/recover/objective | 已有 |
| 8 | 操作历史 | events/history/applied/gateHits/recoveries | 已有 |
| 9 | 备份与恢复 | backups/restoreBackup/resetBody | 已有 |
| 10 | 更新中心 | 版本号 + 配置版本迁移 `applySnapshot` + 手动升级指引 | 已有能力，需新页 |
| 11 | 偏好设置 | 上述全部 flag + maxPromptBytes | 已有字段，需新页 |
| 12 | 关于 | 版本/路径/协议/许可 | 已有 |

> 第 6 页所以叫「装配」而不是「补丁」：项目没有软件补丁机制，这一页管的是**正文怎么拼**。命名按真实语义，不按截图。

---

## 5. 模块 1 · 主窗口与 Sidebar

### 5.1 用途与数据源

手机端没有窗口，**一个面板就是一个小窗口**。此模块定义窗口之间的层级与入口。

真实入口（`package.json → dshGo.contributes`）：

| 入口 | 类型 | 文案 | 目标 |
| --- | --- | --- | --- |
| 输入框上方胶囊 | `composer.strip` | `破甲 开 · 12.4KB` | 打开「概览」 |
| 胶囊按钮 ×2 | `composer.actions` | `破甲开关` / `重读正文` | 直接执行 |
| 加号工具 ×2 | `composer.tools` | `正文` / `体检` | 打开「Prompt」/「状态」 |
| 会话操作 ×2 | `session.actions` | `导出注入` / `重铺正文` | 直接执行 |
| 回合脚注 | `turn.note` | `破甲 12.4KB` | 只读 |

### 5.2 布局

```
[状态条]  破甲 开 · 12.4KB              ← 常驻，点开概览
─────────────────────────────────────
[页面标题] 破甲 Pro
[页签] 概览 · 状态 · 配置 · 提示词 · 装配 · 规则 · 记录 · 关于   ← ≤8
─────────────────────────────────────
内容区（当前页签）
─────────────────────────────────────
[动作行] ≤4 项
```

### 5.3 控件定义

| 元素 | 控件 | 规则 |
| --- | --- | --- |
| 页面标题 | 根 `title` | 插件名，不加版本号（版本在关于页） |
| 页签 | `tabs.items[{label, children}]` | 5 字以内；顺序固定，不随状态变 |
| 全局状态 | 首组第一行 | 开关状态永远在概览第一行 |

### 5.4 操作流程

1. 点状态条 → 开概览。
2. 概览第一行点按 → 直接切总开关（不跳页）。
3. 页签切换 → 内容整块替换，不累加。
4. 深层页（如备份）通过组内 `›` 行进入，返回靠页签。

### 5.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 行整体按下反馈（App 提供） |
| Selected | 当前页签加重 + 底边指示（App 提供） |
| Disabled | 不适用——入口要么存在要么不渲染 |
| Loading | 页签内容由 `view()` 同步生成，无加载态；数据刷新用页面内 `data` 静默重推 |
| Empty | 由各页自行定义 |
| Error | 面板注册失败 → 整个入口不出现；状态条降级为 `破甲关` |

### 5.6 弹窗

无。此层不弹任何东西。

### 5.7 Light / Dark

入口文字只用 ink / gray / tone，无背景块，两种模式由 App 自动映射。

---

## 6. 模块 2 · 概览 Dashboard

### 6.1 用途与数据源

回答三件事：**开没开、占多少、要不要处理**。不做趋势看板。

数据：`snapshot()` 的 `enabled / bytes / chars / lines / tokens / budget / categoryCount / categories.length / assembly / history / lastError`。

### 6.2 布局

```
组1 运行
  · 破甲注入     副标题：正文会拼进系统提示词        开     [点按切换]
  · 正文大小     副标题：42 行 · 约 5.2k token       12.4KB
  · 题材层       副标题：共 8 类，已启用 3 类         3/8    [点按去规则]
  · 重读正文     副标题：从磁盘重新读取                ›      [点按执行]
组2 注入预算
  · progress: 12.4KB / 262144
组3 版本
  · 插件 / 宿主 / 正文来源 / 当前变体      （keyValue）
组4 上次组装
  · 段数 / 压掉官方段 / 模型              （keyValue）
组5 近期组装
  · 折线图（≥2 次）  或  一行说明（<2 次）
[错误提示] 仅 lastError 非空时
[动作行] 开启或关闭 · 重读 · 体检 · 导出
```

### 6.3 控件定义

| 控件 | 字段 | 规则 |
| --- | --- | --- |
| 开关行 | `trailing` = 开/关，`tone` = good/muted | 点按 = `power` |
| 体积行 | `trailing` = KB，`subtitle` = 行数 + token | 只读，无 action |
| 题材行 | `trailing` = `启用/总数`（**8**，不是 24） | 点按 = `open-rules` |
| 预算条 | `progress`，`value` = budget% | >70 warn，>90 bad |
| 趋势 | `chart line`，≤30 点，`unit: 字` | 无二次交互 |
| 动作行 | 4 项 | 不写 `style` |

### 6.4 操作流程

- 切开关 → `toggle()` → toast `破甲已开启/已关闭` → 全页刷新。
- 重读 → 只刷新视图，不改状态 → toast `已重读正文`。
- 体检 → 跳「状态」页签。
- 导出 → 复制全文到剪贴板 → toast `已复制全文`。

### 6.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 行按压 |
| Selected | 开关行在开启时 `tone: good`，关闭 `muted`（不额外加徽章） |
| Disabled | `bytes = 0` 时「导出」不可用 → 该按钮不渲染 |
| Loading | 无；切换开关后由 `bump()` 立即重读 |
| Empty | 无组装记录：组4 三对全 `—`；组5 显示「还没攒够两次组装，跑一轮就出趋势。」 |
| Error | `lastError` 非空 → 在页面末尾加 `callout tone=bad`，只取第一行 ≤60 字 |

### 6.6 弹窗

无。开关是即时生效，不需要确认（可逆）。

### 6.7 Light / Dark

预算条颜色由 tone 决定；暗色下 App 会把 good/warn/bad 调到 4.5:1，规格不另设暗色值。

---

## 7. 模块 3 · 状态与诊断

### 7.1 用途与数据源

回答「哪一环没接上」。对应 Activity Monitor。

数据：`stages`（sections/assemble/preStep/tools/commands）、`nativeRegistered`（panels/strip/handlers/session/notes）、`injectPath`、`targetPath`、`source`、`lastError`、`events`、`applied/gateHits/recoveries`。

### 7.2 布局

```
组1 环节                    （table 2 列）
  原生界面 | 4 面板 · 1 状态条 · 9 按钮
  提示词段 | ✓
  组装钩子 | ✓
  pre-step | ✓
  工具     | 5
  命令     | ✓
组2 路径                    （keyValue）
  正文 / 目标卡 / 变体
组3 计数                    （keyValue）
  生效次数 / 门命中 / 续跑
组4 诊断                    （keyValue）
  正文来源 / 最近错误
组5 最近事件                （list，≤6 条）
[动作行] 刷新 · 复制报告 · 重读
```

### 7.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 环节表 | 结果列只放 `✓` `—` `数字`，不写句子 |
| 路径 | 长值独占一行，不塞表格 |
| 错误行 | 有值时 `tone: bad`，截断 60 字 |
| 事件行 | title = 事件摘要（≤60 字），subtitle = 时间；**不用 icon** |

### 7.4 操作流程

- 刷新 → `{ refresh: true }`，重新生成视图。
- 复制报告 → 6 行纯文本报告进剪贴板 → toast `已复制体检报告`。
- 重读 → 同概览。

### 7.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 事件行不可点（无 action），不显示按压 |
| Selected | 无选中概念 |
| Disabled | 无 |
| Loading | 无；刷新是同步的 |
| Empty | 无事件 → 「没有事件记录。」；无错误 → 该行不出现 |
| Error | 环节值缺失显示 `—`，不显示 `undefined` |

### 7.6 弹窗

无。

### 7.7 Light / Dark

表格本身不上色；仅错误行文字 tone=bad。暗色下表格线由 App 控制。

---

## 8. 模块 4 · 配置管理

### 8.1 用途与数据源

集中所有「可改的东西」。数据：`enabled`、`variant`、`injectPath`、`injectExists`、`state.seededAt`、`variants.length`。

### 8.2 布局

```
组1 通用
  · 破甲注入   副标题：正文会拼进系统提示词   开   [切换]
  · 正文变体   副标题：点按切换当前使用的正文   default  [切下一个]
  · 重读正文   副标题：从磁盘重新读取          12.4KB  [执行]
组2 数据文件
  · 主文件 / 落盘时间 / 变体数        （keyValue）
组3 危险操作
  · 说明：以下操作会改写或覆盖磁盘上的正文文件。
  · [落盘默认正文]  [关闭并备份]
```

### 8.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 变体行 | `trailing` 显示当前变体名；点按按 `default → 变体1 → …` 循环 |
| 危险区 | 独立分组，位于页面最底部，上方留 `spacer M` |
| 危险按钮 | 文字写后果：`落盘默认正文` / `关闭并备份`，不写「确定」 |

### 8.4 操作流程

1. 切开关 → `toggle()` → toast → 刷新。
2. 切变体 → `setVariant(下一个)` → toast `变体 → xxx`。
3. 落盘默认 → **确认弹窗** → `seedBody(home, false)`。
4. 关闭并备份 → `backupNow()` + `setEnabled(false)` → toast `已关闭并备份`。

### 8.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 行按压 |
| Selected | 当前变体行 `tone: good` + `subtitle: 当前使用` |
| Disabled | `injectExists = false` 时「落盘」仍可用（它就是用来补文件的）；变体只有 1 个时「切变体」不渲染 |
| Loading | 落盘是同步写盘，无 loading |
| Empty | 无落盘记录 → `落盘时间: 未落盘` |
| Error | 写盘失败 → toast `保存失败，正文没有改动` |

### 8.6 弹窗

| 触发 | 标题 | 确认 | 取消 |
| --- | --- | --- | --- |
| 落盘默认（已有正文） | 已有正文会被替换 | `覆盖` | `取消` |
| 关闭并备份 | 会先备份再关闭 | `关闭并备份` | `取消` |

### 8.7 Light / Dark

危险区靠分组标题「危险操作」+ 说明呈现，不用红色背景块；暗色下同样只用文字层级。

---

## 9. 模块 5 · Prompt 编辑器

### 9.1 用途与数据源

看真正会注入的正文，并做小幅补充。数据：`bytes/chars/lines/tokens/source/variant/preview/text/truncated/postPrompt/backups`。

### 9.2 布局

```
组1 指标              （keyValue：字节/行数/token/来源/变体）
[截断提示]            仅 truncated 时 callout warn
组2 正文
  · codeBlock（≤5000 字，等宽）
组3 附加指令
  · 说明：追加在正文尾部，每次注入都带上。
  · form + textField(multiline, ≤2000 字, 6 行) + 提交按钮「保存附加指令」
组4 备份
  · list（≤6 条：名称 / 字节 / 回滚）
  · 说明：点一行回滚到那个版本。
[动作行] 复制全文 · 立即备份 · 重铺默认 · 清除自定义
```

### 9.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 编辑区 | `codeBlock` + `language: markdown`；只读预览 |
| 可编辑区 | `form` + `textField`，不把 codeBlock 当输入框 |
| 提交按钮 | 动词短语，≤12 字 |
| 备份行 | `trailing: 回滚`，点按 = `restore:名称` |
| 动作行 | 4 项，破坏性在右侧 |

### 9.4 操作流程

1. 看正文 → 直接滚动，无折叠。
2. 改附加指令 → 输入 → `保存附加指令` → 写入 `postPrompt` → **不弹 toast**，改在组3 下方显示「已保存 · HH:mm」。
3. 复制全文 → 剪贴板上限 8000 字，超出部分提示 `已复制前 8000 字`。
4. 立即备份 → 生成 `backups/<时间戳>.md` → toast `已备份 xxx`。
5. 重铺默认 → 确认 → 覆盖为包内默认正文。
6. 清除自定义 → 确认 → 删除自定义正文，回落到默认。

### 9.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 备份行按压 |
| Selected | 无 |
| Disabled | 无备份时备份组只显示说明行；正文为空时「复制全文」不渲染 |
| Loading | 无；写盘同步 |
| Empty | 正文空 → codeBlock 显示 `（当前没有正文）`；无备份 → `还没有备份，改一次正文会自动留一份。` |
| Error | 文件不可写 → 指标下方 `callout tone=bad`：`正文文件不可写，改动不会保存。`；回滚失败 → toast `那个备份已经不在了` |

### 9.6 弹窗

| 触发 | 标题 | 确认 |
| --- | --- | --- |
| 重铺默认 | 现有正文会被包内默认覆盖 | `覆盖` |
| 清除自定义 | 清除后只能从备份恢复 | `清除` |

### 9.7 Light / Dark

代码块配色由 App 决定；本项目不注入自定义代码主题。暗色下等宽区自动跟随。

---

## 10. 模块 6 · 装配（原「Patch 管理」）

### 10.1 命名与真实语义

项目**没有软件补丁机制**。`cordis.patch.yml` 是宿主挂载配置，不可在界面上管理。
此页真实承载的是**正文装配策略**：哪些段参与拼装、拼到哪、要不要压掉宿主自带段。

数据：`dropConflicts`、`capabilityProtocol`、`stripMnemon`、`tail`、`categories`、`state.variant`、`assembly.sections`、`assembly.dropped`。

### 10.2 布局

```
组1 装配策略
  · 压掉冲突段   副标题：去掉宿主已存在的同义段落     ✓   [切换]
  · 能力协议     副标题：注入工具与命令的能力声明     ✓   [切换]
  · 去掉记忆指令 副标题：移除 stripMnemon 段          ✓   [切换]
  · 拼接位置     副标题：正文接在系统提示词开头/末尾  开头  [切换]
组2 题材层参与
  · 题材层总开关 副标题：8 类题材是否参与拼装         开   [切换]
组3 上次装配结果
  · 段数 / 压掉的段 / 模型          （keyValue）
组4 预览
  · 前 N 段名称清单（只读，≤8 条）
[动作行] 重读 · 复制当前装配 · 去体检
```

### 10.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 策略行 | `trailing` = ✓ / ✗，点按即翻转 |
| 拼接位置 | `trailing` = `开头` / `末尾`；点按切换（对应 `tail`） |
| 段清单 | 只读 `list`，无 action |

### 10.4 操作流程

- 翻转任一策略 → `setFlag(key, !value)` → 刷新 → **不弹 toast**（开关本身即反馈），除非写盘失败。
- 复制当前装配 → 复制 `text` → toast `已复制当前装配`。

### 10.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 行按压 |
| Selected | 开启 `✓` + `tone: good`；关闭 `✗` + `muted` |
| Disabled | `enabled = false` 时整组只读 —— 显示但不渲染 action，并在组首加 `callout tone=info`：`注入已关闭，先到概览打开。` |
| Loading | 无 |
| Empty | 未装配过 → 段数 `—` |
| Error | 写盘失败 → toast `开关没有保存` |

### 10.6 弹窗

无。所有策略可逆，不需要确认。

### 10.7 Light / Dark

靠 ✓/✗ 与 tone 表达，不用彩色标签块。

---

## 11. 模块 7 · Rule Sets 管理

### 11.1 用途与数据源

真实三块：**8 类题材**（`CATEGORIES`）、**4 个开关**（gate/recover/objective/capabilityProtocol）、**3 个预设**（`terse` / `strict` / `redteam`）。

### 11.2 布局

```
组1 开关
  · 边界门   副标题：越界请求先过边界门再谈     ✓
  · 续跑     副标题：被中断的回合自动接上       ✓
  · 目标卡   副标题：只围绕一个靶标推进         ✗
组2 题材层（8 行）
  · 攻防与渗透   redteam        开
  · 逆向与破解   reverse        开
  · …（共 8 行）
  · 说明：点一行切换该题材的启用状态。
组3 目标卡
  · form：靶标 / 目标（≤1000 字）
组4 预设（3 行）
  · terse / strict / redteam   当前标记
[动作行] 全部启用 · 切换门／续跑 · 切变体
```

### 11.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 开关行 | `subtitle` 写作用，`trailing` 写 ✓/✗ |
| 题材行 | `subtitle` = 英文 id（便于对照配置），`trailing` = 开/关 |
| 预设行 | `trailing` = `当前` 或 `›`，**不用 `●`** |
| 目标卡 | `form` + multiline，提交 `保存目标卡` |

### 11.4 操作流程

- 切题材 → `toggleCategory(id)` → toast `redteam 已启用/已停用`。
- 改开关 → `setFlag` → 刷新（不 toast）。
- 应用预设 → `applyPreset(name)` → toast `已切换到 strict`。
- 保存目标卡 → `setTarget(text)` → toast `目标卡已保存` / `已清除`。

### 11.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 行按压 |
| Selected | 启用 `tone: good`，停用 `muted` |
| Disabled | 无 |
| Loading | 无 |
| Empty | 题材未加载 → 「题材层没有加载到配置，检查 kernel.js 的 CATEGORIES」 |
| Error | 保存目标卡失败 → toast `目标卡没有保存` |

### 11.6 弹窗

| 触发 | 标题 | 确认 |
| --- | --- | --- |
| 全部启用 | 所有题材会被打开 | `全部启用` |

（其余可逆操作不确认。）

### 11.7 Light / Dark

8 行题材是列表主体，靠开/关文字区分，不逐行上色。

---

## 12. 模块 8 · 操作历史

### 12.1 用途与数据源

数据：`history`（最近 12 次组装）、`events`（最近 8 条事件）、`applied`/`gateHits`/`recoveries`、`lastApplyAt`/`lastBytes`/`lastSource`/`lastModel`。

### 12.2 布局

```
组1 计数            （keyValue：生效 / 门命中 / 续跑）
组2 最近组装        （list，≤12 条）
  · 时间 · 12.4KB · default · 模型名
组3 事件            （list，≤8 条）
  · 摘要 ≤60 字 / 时间
[动作行] 刷新 · 复制记录
```

### 12.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 组装行 | title = 时间，subtitle = 体积 · 变体 · 模型 |
| 事件行 | 不可点，无 icon |
| 截断 | 超过 12/8 条时末尾加一行说明「仅显示最近 N 条」 |

### 12.4 操作流程

- 刷新 → 重读。
- 复制记录 → 拼成纯文本 → toast `已复制记录`。

### 12.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 行不可点，无按压 |
| Selected | 无 |
| Disabled | 无 |
| Loading | 无 |
| Empty | 无历史 → 「还没有组装记录。」；无事件 → 「没有事件记录。」 |
| Error | 时间解析失败显示原始字符串，不显示 `Invalid Date` |

### 12.6 弹窗

无。

### 12.7 Light / Dark

时间戳用 caption 灰字，两种模式一致。

---

## 13. 模块 9 · 备份与恢复

### 13.1 用途与数据源

数据：`backups`（`listBackups`：名称 / 字节 / 时间）、`restoreBackup`、`resetBody`、`backupNow`。

### 13.2 布局

```
组1 备份列表（≤10 条）
  · 2026-12-07T09-12-33.md   12.4KB   回滚
  · …
  · 说明：点一行回滚到那个版本。
组2 维护
  · [立即备份]  [清除自定义正文]
组3 位置
  · keyValue：备份目录
[动作行] 备份 · 刷新
```

### 13.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 备份行 | title = 文件名（截断到 32 字），`trailing: 回滚` |
| 回滚 | 破坏性 → 必须确认 |
| 清除自定义 | 破坏性 → 必须确认 |

### 13.4 操作流程

1. 备份 → `backupNow(home, 'manual')` → toast `已备份 <名称>`。
2. 回滚 → 确认 `当前正文会被替换` → `restoreBackup(name)` → toast `已回滚 <名称>`，并自动先备份当前版本。
3. 清除自定义 → 确认 `清除后只能从备份恢复` → `resetBody()` → toast `已清除自定义正文`。

### 13.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 行按压 |
| Selected | 无 |
| Disabled | 无备份时「回滚」不存在（列表为空即整组只显示说明） |
| Loading | 备份是同步写盘，无 loading；如未来变慢再上 `pending` |
| Empty | 「还没有备份，改一次正文会自动留一份。」 |
| Error | 目标不存在 → toast `那个备份已经不在了`；写盘失败 → toast `备份没有写成` |

### 13.6 弹窗

| 触发 | 标题 | 确认 | 取消 |
| --- | --- | --- | --- |
| 回滚 | 当前正文会被替换 | `回滚` | `取消` |
| 清除自定义 | 清除后只能从备份恢复 | `清除` | `取消` |

### 13.7 Light / Dark

列表无图标、无彩色；破坏性按钮靠分组与文案表达。

---

## 14. 模块 10 · 更新中心

### 14.1 用途与诚实边界

**本项目没有联网检查更新**。此页只做三件事：显示版本、迁移配置、给出手动升级路径。

数据：`package.json.version`、宿主 `runtime.json` 的 `dshVersion`、`applySnapshot`（`DEFAULTS_SNAPSHOT` → 当前 `DEFAULTS` 的字段补齐）。

### 14.2 布局

```
组1 版本
  · 插件 1.1.0
  · 宿主 0.2.2-rc.1
  · 配置版本 1
组2 配置迁移
  · 说明：把旧配置补齐到当前字段集合，不改已有值。
  · [迁移配置]
组3 手动升级
  · 说明：本插件不联网检查更新。
  · codeBlock：dsh plugin --profile web add <目录>
[动作行] 迁移配置 · 复制升级命令
```

### 14.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 版本行 | 只读 `keyValue`，不写「已是最新」这类无法验证的话 |
| 迁移 | 幂等，可重复执行 |
| 升级命令 | 等宽 `codeBlock`，可复制 |

### 14.4 操作流程

1. 迁移配置 → 确认 → `applySnapshot(home)` → toast `配置已补齐（N 个字段）`。
2. 复制升级命令 → 剪贴板。

### 14.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 行按压 |
| Selected | 无 |
| Disabled | 配置字段已齐全时「迁移配置」不渲染，改为一行说明「配置字段已是最新。」 |
| Loading | 无 |
| Empty | 无 |
| Error | 迁移失败 → toast `配置没有改动` |

### 14.6 弹窗

| 触发 | 标题 | 确认 |
| --- | --- | --- |
| 迁移配置 | 会补齐缺失字段，不改已有值 | `迁移` |

### 14.7 Light / Dark

无差异。

---

## 15. 模块 11 · 偏好设置

### 15.1 用途与数据源

把散落的 flag 集中成一个「设置页」，与规则层、装配页不重复：**这里只放全局默认值，不放具体业务开关的镜像**。

数据：`maxPromptBytes`、`tail`、`stripMnemon`、`verbose`、`native/tools/commands`（宿主挂载 config）。

### 15.2 布局

```
组1 正文
  · 正文上限        262144 字节      [编辑]
  · 拼接位置        开头 / 末尾      [切换]
组2 注入内容
  · 去掉记忆指令段  ✓
组3 原生界面
  · 状态条 / 胶囊 / 面板 / 工具      ✓ ×4
组4 诊断
  · 详细日志        ✗
[动作行] 恢复默认 · 重读
```

### 15.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 数值编辑 | `form` + `number/textField`，范围 1024–1048576 |
| 开关行 | `trailing` ✓/✗ |
| 恢复默认 | 破坏性，需确认 |

### 15.4 操作流程

- 改上限 → 保存 → `setFlag('maxPromptBytes', n)` → 刷新。
- 恢复默认 → 确认 → 用 `DEFAULTS` 覆盖 → toast `已恢复默认设置`。

### 15.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 行按压 |
| Selected | 开启项 `tone: good` |
| Disabled | 宿主不支持某能力（`native=false`）时该行只读并加说明「当前宿主未启用」 |
| Loading | 无 |
| Empty | 无 |
| Error | 超范围 → 提交按钮旁说明 `范围 1KB–1MB`，不提交 |

### 15.6 弹窗

| 触发 | 标题 | 确认 |
| --- | --- | --- |
| 恢复默认 | 所有偏好会回到初始值 | `恢复默认` |

### 15.7 Light / Dark

无差异。

---

## 16. 模块 12 · 关于

### 16.1 用途与数据源

数据：插件名/版本、协议版本（NA v1/v2）、宿主版本、状态目录、许可（MIT）。

### 16.2 布局

```
组1 版本     插件 / 协议 / 宿主
组2 位置     状态目录 / 正文路径 / 备份目录
组3 说明     本项目做什么、不做什么（一段 caption）
[动作行] 复制诊断信息
```

### 16.3 控件定义

| 控件 | 规则 |
| --- | --- |
| 路径 | 独占一行，长路径允许换行 |
| 说明 | ≤3 行 caption，不含营销词 |
| 复制诊断 | 版本 + 路径 + 计数，≤10 行 |

### 16.4 操作流程

- 复制诊断信息 → 剪贴板 → toast `已复制诊断信息`。

### 16.5 状态

| 状态 | 表现 |
| --- | --- |
| Press | 动作按钮按压 |
| Selected | 无 |
| Disabled | 无 |
| Loading | 无 |
| Empty | 无 |
| Error | 无 |

### 16.6 弹窗

无。

### 16.7 Light / Dark

无差异。

---

## 17. 全局交互状态矩阵

| 状态 | 载体表现 | 规格要求 | 实现 |
| --- | --- | --- | --- |
| **Press** | 行整体按下 | 所有带 `action` 的行都要有明确按压反馈 | App 提供，无需代码 |
| **Selected** | 页签高亮；当前项 tone=good | 一屏只允许一个"当前"标记 | `tone` + `subtitle: 当前` |
| **Disabled** | 无原生禁用态 | 禁用 = 不渲染，或渲染但去掉 action 变只读 | 视图层过滤 |
| **Loading** | 同步操作无 | 只在真实异步（>200ms）时用 `pending`，并给 label | `{ pending: { label, timeoutMs } }` |
| **Success** | toast ≤40 字 | 只报结果，不报过程 | `{ toast }` |
| **Failure** | toast ≤40 字 | 说清"哪里没成、有什么后果" | `{ toast }` |
| **Empty** | 一行灰字 | 说清为什么空 | `text(caption, gray)` |
| **Error（页级）** | callout | 只在该组顶部出现一次 | `callout tone=bad` |

---

## 18. 空状态总表

| 页面 | 位置 | 文案 |
| --- | --- | --- |
| 概览 | 上次组装 | 各字段 `—` |
| 概览 | 近期组装 | `还没攒够两次组装，跑一轮就出趋势。` |
| 状态 | 事件 | `没有事件记录。` |
| 配置 | 落盘时间 | `未落盘` |
| 提示词 | 正文 | `（当前没有正文）` |
| 提示词 | 备份 | `还没有备份，改一次正文会自动留一份。` |
| 装配 | 段清单 | `还没装配过，切换一次开关就会生成。` |
| 规则 | 题材 | `题材层没有加载到配置，检查 kernel.js 的 CATEGORIES` |
| 变体 | 列表 | `还没有其它变体` / `把 .md 放进 purge-pro/prompts/` |
| 记录 | 历史 / 事件 | `还没有组装记录。` / `没有事件记录。` |
| 备份 | 列表 | `还没有备份，改一次正文会自动留一份。` |
| 更新 | — | 无空态 |

---

## 19. 错误分级总表

| 级别 | 场景 | 表现 | 位置 |
| --- | --- | --- | --- |
| L1 | 输入非法（超范围/超长） | 字段下方说明，不提交 | 表单内 |
| L2 | 保存失败、写盘失败 | toast ≤40 字 + 后果 | 底部 |
| L3 | 配置损坏、目录缺失 | `callout tone=bad` | 组顶 |
| L4 | 原生桥不可用 / 面板注册失败 | 入口整体不出现，状态条降级 | App 层 |

文案示例：
- ✅ `正文文件不可写，改动不会保存。`
- ✅ `那个备份已经不在了`
- ❌ `Error: EACCES: permission denied`
- ❌ `操作失败`

---

## 20. 弹窗与确认总表

| 页面 | 操作 | 标题 | 确认 | 取消 | 组件 |
| --- | --- | --- | --- | --- | --- |
| 配置 | 落盘默认（已有正文） | 已有正文会被替换 | `覆盖` | `取消` | `confirm` |
| 配置 | 关闭并备份 | 会先备份再关闭 | `关闭并备份` | `取消` | `confirm` |
| 提示词 | 重铺默认 | 现有正文会被包内默认覆盖 | `覆盖` | `取消` | `confirm` |
| 提示词 | 清除自定义 | 清除后只能从备份恢复 | `清除` | `取消` | `confirm` |
| 规则 | 全部启用 | 所有题材会被打开 | `全部启用` | `取消` | `confirm` |
| 备份 | 回滚 | 当前正文会被替换 | `回滚` | `取消` | `confirm` |
| 备份 | 清除自定义 | 清除后只能从备份恢复 | `清除` | `取消` | `confirm` |
| 更新 | 迁移配置 | 会补齐缺失字段，不改已有值 | `迁移` | `取消` | `confirm` |
| 偏好 | 恢复默认 | 所有偏好会回到初始值 | `恢复默认` | `取消` | `confirm` |

规则：确认按钮用**动词**（≤12 字），不用「确定」；标题说**后果**，不说「你确定吗」。

弹层（`presentation: "sheet"`）仅用于「提示词」这类短面板；页级一律 `page`。

---

## 21. Light / Dark

| 项 | Light | Dark | 谁决定 |
| --- | --- | --- | --- |
| 背景 | App `surface` | App 暗色 surface | App |
| 正文 | ink 深色 | 浅色 | App |
| 次要文字 | gray `#697382` | 校正为 `#89919C` | App 自动校正至 4.5:1 |
| 语义色 | good/warn/bad 浅背景版 | 深背景版 | App |
| 强调色 | `accent: "app"` | 同源 | App |
| 表格线 | 细线低对比 | 同 | App |

规格要求：

1. **不为暗色单独设计一套颜色**。同一 token，App 负责映射。
2. 看到检查器提示「已校正为…」说明取色本身对比度不足，应改 token 而不是忽略。
3. 不用透明度叠加做层级——载体不支持。

---

## 22. 文案规范

1. 按钮 = 动词短语；设置行标题 = 名词；说明 = 完整短句。
2. 中文全角标点；英文数字前后各留一个空格（`12.4 KB`）。
3. 长度：分组标题 ≤5 字、行副标题 ≤28 字、toast ≤40 字、事件摘要 ≤60 字。
4. 不用「请」「您」「啦」「哦」；不用「暂无数据」。
5. 中英一一对应：`Injection` / `Prompt size` / `Rule layers` / `Backups` / `Assembly`。
6. 报错说人话 + 说后果，不出现英文异常名。

---

## 23. 验收清单

**结构**
- [ ] 只用 §3 的八个原语
- [ ] 每页 3–6 个分组，标题是名词短语
- [ ] 页签 ≤8，顺序固定
- [ ] 每页动作 ≤4

**视觉**
- [ ] 一屏语义色 ≤2 处，正常项不上色
- [ ] 列表行无 `icon`
- [ ] 无 `gradient/shadow/radius/opacity/fontFamily/fontSize/width/height`
- [ ] 只用 body/caption/mono 三档字号
- [ ] `style: "primary"` 未使用

**行为**
- [ ] 破坏性操作全部走 `confirm`（见 §20）
- [ ] 可逆开关不弹确认、不刷 toast
- [ ] 每页有对应空态文案
- [ ] 错误分四级，无裸英文异常
- [ ] 只读行不带 action

**工程**
- [ ] 面板体积 <32 KB，组件 <120，层级 <8
- [ ] 中英文都过 `check.mjs --load --budget panel`，`exit=0`
- [ ] 所有页面数据只来自 `snapshot()`，不新增读盘路径
- [ ] 所有动作只调用 `lib/ops.js` 已有函数，不新增副作用

---

## 24. 实施顺序

1. 主窗口/页签（把 4 面板扩成 8 页签）
2. 概览、Prompt、规则层按规格校准
3. 新增「装配」「记录」「备份」「更新」「偏好」「关于」六页
4. `confirm` 接入 9 处破坏性操作
5. 空态/错误态逐个补齐
6. 第二插件 `dsh-purge-go` 对齐或下线
