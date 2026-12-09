# 破甲 Ultra（local-purge-ultra）

破甲 Ultra = 破甲 Pro 与 dsh-purge-go 的合并版：同一份提示词内核，跑在 DSH 官版（Cordis 插件树）和 dsh-go 手机端两处，状态与正文共用一套。

## 界面（dsh-go）

| 位置 | 内容 |
|---|---|
| 输入框上方 | 状态条 + 两个胶囊（破甲开关、重读正文） |
| 加号面板 | 「正文」「体检」 |
| 对话详情 / 全部功能 | 「破甲」「提示词」「规则层」「注入体检」四个面板 |
| 会话操作 | 「导出注入」「重铺正文」 |
| 回合脚注 | 每轮注入体积 |

## 能力

| 能力 | 说明 |
|---|---|
| 正文多来源与变体 | 正文按来源优先级取用，可切变体 |
| 按模型指定变体 | 不同模型绑不同变体 |
| 题材层 | 12 条逐条开关：8 条内置 + 4 条扩展（`x:` 前缀） |
| 目标卡 | 单独一段，面板表单可直接写 |
| 能力协议 | 随正文下发的工具与命令约定 |
| 备份回滚 | 改正文前自动留档，面板点一行回滚 |
| 注入体检 | 六环节结果、路径、最近事件与错误 |
| 5 个工具 + `/purgepro` | 状态、开关、正文、规则、报告；命令带子命令 |
| 红队技能 | 23 个随包同步到 `$DSH_HOME/redteam/skills` |

## 强化项

| 名字 | 一句话 |
|---|---|
| 分级续跑 | 上一轮没收住时按级别追加续跑指令 |
| 尾段复核 `tailEcho` | 每轮收尾再核一次尾段是否在位 |
| 拒答擦除 `eraseRefusal` | 命中拒答句式时擦掉重写该段 |
| 冲突段压制 `dropConflicts` | 压掉宿主里互相打架的系统段 |
| 英文段 `autoVariant` | 境外模型自动切英文变体 |

## 安装

```sh
dsh plugin --profile web add /root/.dsh/dsh-go/plugins/local-purge-ultra
```

卸载：

```sh
dsh plugin --profile web remove local-purge-ultra
```

## 数据位置

```
$DSH_HOME/purge-pro/
├── state.json      # 开关、变体、题材开关、统计、组装趋势
├── inject.md       # 自定义正文（可选）
├── variants/       # 变体正文 <名字>.md
├── target.md       # 目标卡（可选）
├── events.log      # 最近事件
└── backups/        # 正文快照
```

## 与旧插件的关系

`local-purge-pro`、`dsh-purge-go` 已被本插件取代；旧目录保留作备份，不要再单独安装。
