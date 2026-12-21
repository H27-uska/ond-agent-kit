---
name: ond-backend
description: 连接并使用 OND 后端服务：结构化 items、自定义表记录、文件上传下载、云函数与 API Key。需要读写托管数据、上传文件、调用函数或排查 OND 接口错误时使用。
---

# OND 后端接入技能

## 固定入口

- 基址：`https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh`（可用 `OND_BASE` 覆盖；不要省略 `/app/app_17dysd92gkh`）
- 在线指南：`{基址}/agent-guide.md`
- 公开 OpenAPI：`{基址}/api/openapi.json`
- 本包工具：`sdk/ond.py`（Python 3，仅标准库）

## 第一步：连通性自检

优先使用本包 `sdk/ond.py`：

```bash
python3 sdk/ond.py selftest
```

匿名基线应全部 PASS。需要读写验证时设置 `OND_API_KEY`（推荐）或 `OND_USERNAME`/`OND_PASSWORD` 后重跑，脚本会自行清理测试数据。

## 认证规则

- API Key 只能放在 `X-API-Key: <key>` 请求头；放 `Authorization` 或 URL 参数都会 401。
- 登录用户使用 `Authorization: Bearer <token>`；从登录/注册接口拿 token，access token 过期用 refreshToken 轮换，refreshToken 是一次性的。
- 普通用户密码至少 8 位，必须同时包含字母和数字。
- 永远不要把真实凭证打印到回复、日志或提交到文件。

## 常用操作

### Python SDK

```python
from sdk.ond import Ond, OndError

c = Ond()  # 自动读 OND_BASE / OND_API_KEY / OND_TOKEN
c.list_items(page=1, page_size=20, keyword="...")
c.create_item("name", "description")
c.list_records("表code", page=1, page_size=20)
c.create_record("表code", {"字段": "值"})   # SDK 自动包成 {"data": {...}}
c.upload_file("./demo.txt")                 # 自动两步上传
c.invoke("函数code", {"x": 1})              # 返回后检查 result.success
```

### 直接 HTTP

- 自定义表记录：`GET/POST /api/tables/<code>/records`，POST body 为 `{"data": {...}}`。
- 查询参数只支持 `page`、`pageSize`、`keyword`；未知参数会返回 400，不要传未声明的筛选/排序参数。
- 上传文件先 `POST /api/files/presign`，再按返回的步骤上传；不要把 presign 响应里的 `downloadUrl` 直接拼基址访问，下载走 `/api/files/<id>/download`。
- 文件上传响应里带 `downloadEndpoint`，优先使用它。

## 错误处理

错误体统一为：

```json
{"error":{"code":"...","message":"...","details":{},"timestamp":"ISO 时间","requestId":"..."}}
```

- 401：检查凭证、是否撤销、API Key 是否误放 `Authorization`。
- 403：没有权限或尝试访问管理接口；普通用户不要调用 `/api/admin/*`。
- 404：路径不存在，或跨账号访问单条资源（隔离行为）。
- 400：字段校验失败或 query 参数不支持。
- 5xx 或报障：保留状态码、路径和 `requestId`，不要自行反复重试写操作。

## 数据卫生

- 只操作自己的数据；不要读取、修改、删除他人的记录。
- 临时测试数据用完立即删除。
- 不要探测 `/api/admin/*`，不要尝试绕过权限。
