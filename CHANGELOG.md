# Changelog

## 0.1.2 — 2026-12-21

- 指南升至 v1.3.4：补 API Key 创建/列表/撤销的响应样例和字段路径。
- 公开 OpenAPI 重写为与当前指南一致的精简清单（27 条路径，含 user tables / api-keys / functions / version / files item）。
- JS SDK 列表不再发送已废弃的 `filter`/`sort`，类型声明补 `include` 并把未承诺旧方法标 `@deprecated`；README 明确新旧 JS 构建定位。
- Python SDK 升至 0.1.2，补自定义表增删/加字段、记录 keyword、API Key 列表/详情/撤销封装；自检说明修正为 6 项。
- 仓库同步指南到根目录，`sdk/manifest.json` 的 `agent-guide.md` 路径可直接校验。

## 0.1.1 — 2026-12-21

- 首版对外公开仓库：整理 `SKILL.md`、Python/JS SDK、接入指南快照、公开 OpenAPI 快照和示例。
- 同步线上指南 v1.3.3 与应用站点 `sdk/manifest.json`。
- 补充统一错误体、API Key 认证、文件下载入口和灰度接入边界说明。

## 0.1.0 — 2026-12-20

- 线上 SDK 初版（Python `ond.py` + JS SDK）。
