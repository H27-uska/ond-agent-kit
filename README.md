# OND Agent Kit

面向 AI agent 和工程师的 OND 后端接入包：把文档、Python/JS SDK、命令行工具和自检脚本放在一起，拉下来就能用。

- **OND 是什么**：多用户 REST 后端服务，提供结构化数据（items）、自定义表记录、文件上传下载、云函数、API Key 等能力。
- **应用基址（所有路径都接在它后面）**：`https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh`
- **在线接入指南**：`https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh/agent-guide.md`
- **公开 OpenAPI**：`https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh/api/openapi.json`

> 基址里的 `/app/app_17dysd92gkh` 不能省略，省略会得到平台纯文本 404。

## 里面有什么

| 路径 | 用途 |
|---|---|
| `SKILL.md` | 给 agent 的平台无关技能说明：红线、常用流程、报错处理 |
| `sdk/ond.py` | Python 3 单文件客户端 + 命令行工具 + 自检，零第三方依赖 |
| `sdk/universal-backend-sdk.min.js` / `.js` | JS SDK（浏览器 + Node，零依赖，UMD） |
| `sdk/universal-backend-sdk.d.ts` | JS SDK 类型声明 |
| `docs/agent-guide.md` | 接入指南快照（v1.3.3，2026-12-21） |
| `docs/openapi.json` | 公开 OpenAPI 快照 |
| `sdk/manifest.json` | 各文件字节数与 SHA256 |
| `examples/` | Python / Node / curl 示例 |

## 30 秒自检

从应用站点直接拉（国内网络通常更稳）：

```bash
BASE="https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh"
curl -fsSL "$BASE/sdk/ond.py" -o ond.py
python3 ond.py selftest
```

或从本仓库拉：

```bash
curl -fsSL https://raw.githubusercontent.com/H27-uska/ond-agent-kit/main/sdk/ond.py -o ond.py
python3 ond.py selftest
```

匿名自检覆盖：版本、健康检查、接入指南、CORS 预检、公开 OpenAPI、未授权拦截。全部 PASS 说明网络和地址通。

有凭证时再跑读写自检（会自动清理自己创建的测试数据）：

```bash
OND_API_KEY="你的 key" python3 ond.py selftest
# 或
OND_USERNAME="你的用户名" OND_PASSWORD="你的密码" python3 ond.py selftest
```

## 认证

- **推荐 agent 使用 API Key**：请求头 `X-API-Key: <key>`，只能放这个头，不能放 `Authorization`，也不支持 `?api_key=`。
- 登录用户可用 `Authorization: Bearer <access token>`；本地签发的 Bearer 响应可能带 `Warning: 299 - "Deprecated backend token..."`，是兼容提示，不影响调用。
- 普通用户注册密码至少 8 位且同时包含字母和数字。
- 凭证只放环境变量或本地密钥文件，不要写进仓库、日志或对话。

## Python 用法

```python
from ond import Ond, OndError

c = Ond(api_key="...")                  # 或 Ond(token="...")，或 c.login("user", "pass")
print(c.list_items())
item = c.create_item("hello", "world")
c.delete_item(item["id"])
print(c.list_records("orders", page=1, page_size=20))
print(c.invoke("函数code", {"x": 1}))
```

命令行：

```bash
export OND_API_KEY="..."
python3 ond.py health
python3 ond.py items list
python3 ond.py items create "hello" --description "world"
python3 ond.py upload ./demo.txt
python3 ond.py api GET /api/tables/orders/records --query page=1 --query pageSize=20
python3 ond.py api POST /api/tables/orders/records --body '{"data":{"order_no":"A-001"}}'
python3 ond.py invoke 函数code --input '{"x":1}'
```

环境变量：`OND_BASE`、`OND_API_KEY`、`OND_TOKEN`、`OND_USERNAME`、`OND_PASSWORD`。

## JS 用法

```js
const { UniversalBackend } = require('./sdk/universal-backend-sdk.min.js');

const ub = new UniversalBackend({
  baseURL: 'https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh',
  apiKey: process.env.OND_API_KEY, // 或通过 ub.auth.login(...) 拿 Bearer
});

const list = await ub.table('orders').list({ page: 1, pageSize: 20 });
console.log(list);
```

浏览器里可以直接 `<script src=".../sdk/universal-backend-sdk.min.js"></script>`，全局变量名 `UniversalBackend`；`baseURL` 必须显式传。

## 常用规则

- 自定义表写入记录：body 必须是 `{"data": {...}}`；内置 `/api/items` 是平铺字段。
- 自定义表记录列表只支持 `page` / `pageSize` / `keyword`，不支持的 query 参数会返回 400，不会静默忽略。
- 上传文件用 SDK 的两步上传（presign → 上传），上传完成后用 `/api/files/<id>/download` 下载；不要直接拿上传响应里的 `downloadUrl` 拼基址访问。
- 普通用户不能调用 `/api/admin/*`；只能操作自己的数据；跨账号单条记录返回 404 是正常的隔离行为。
- 调用云函数后检查返回里的 `result.success`，不要只看 HTTP 200。
- 报障时带上错误体里的 `requestId`，它是排查请求的主要线索。

## 版本与同步

本仓库内容来自 OND 线上公开入口的快照：`sdk/` 与 `docs/agent-guide.md` 对应 2026-12-21 的 v0.1.1 / 指南 v1.3.3。线上更新后，以在线指南和应用站点 `/sdk/manifest.json` 为准；本仓库文件由同一份 manifest 核对 SHA256。

## 安全与边界

本包只用于公开业务接口。不要用它探测管理接口，不要提交任何真实 API Key、密码、令牌或内部文档。测试数据请自行清理。
