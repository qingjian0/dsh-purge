# 破甲 Ultra（dsh-go 原生合并版）

本目录是「破甲 Pro + dsh-purge-go」合并后的独立插件包，可以单独安装：
它不依赖仓库根的其他文件，只要求 dsh-go 引擎（或桌面版 DSH）。

```sh
# 手机 / 本机引擎，profile 用 web
dsh plugin --profile web add <本仓库路径>/ultra

# 验收（27 项注入链路）
node ultra/verify-ultra.mjs
```

包名 `local-purge-ultra`，版本 2.0.0。面板、格式与状态文件见 `ultra/README.md`。
