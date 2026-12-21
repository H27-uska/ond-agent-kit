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
| `sdk/universal-backend-sdk.min.js` / `.js` | 当前 JS SDK（浏览器 + Node，零依赖，UMD；新接入用这个） |
| `sdk/universal-backend-sdk.d.ts` | 当前 JS SDK 类型声明 |
| `sdk/universal-backend.*` | 旧版 JS 构建，仅为兼容保留，新接入不要使用 |
| `agent-guide.md` / `docs/agent-guide.md` | 接入指南快照（v1.3.4，2026-12-21，两处内容相同） |
| `docs/openapi.json` | 公开 OpenAPI 快照（27 条路径，与指南同步） |
| `sdk/manifest.json` | 各文件字节数与 SHA256（`agent-guide.md` 对应仓库根目录那份） |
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

匿名自检覆盖 6 项：版本、健康检查、接入指南、CORS 预检、公开 OpenAPI、未授权拦截（401 且带 requestId）。全部 PASS 说明网络和地址通。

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

### API Key 响应取值

创建 Key 的 ID 在响应体的 `apiKey.id`，不在顶层；`rawKey` 只出现一次。列表返回 `{"keys":[...],"total":n}`，撤销时用 `keys[].id`（必须是 UUID）。

```bash
# 创建：记下 apiKey.id 和 rawKey
curl -s -X POST "$BASE/api/api-keys" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"my-key","scope":"read_only"}'
# → {"success":true,"apiKey":{"id":"<uuid>","scope":"read_only","isRevoked":false,...},"rawKey":"<只显示一次>"}

# 列表：entries 在 keys[]
curl -s "$BASE/api/api-keys?page=1&pageSize=20" -H "Authorization: Bearer $TOKEN"
# → {"keys":[{"id":"<uuid>","isRevoked":false,...}],"total":1}

# 撤销：DELETE 后面放 UUID
curl -s -X DELETE "$BASE/api/api-keys/<id>" -H "Authorization: Bearer $TOKEN"
# → {"success":true}
```

## Python 用法

```python
from ond import Ond, OndError

c = Ond(api_key="...")                  # 或 Ond(token="...")，或 c.login("user", "pass")
print(c.list_items())
item = c.create_item("hello", "world")
c.delete_item(item["id"])
print(c.list_records("orders", page=1, page_size=20, keyword="A-001"))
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

const list = await ub.table('orders').list({ page: 1, pageSize: 20, keyword: 'A-001' });
console.log(list);
```

浏览器里可以直接 `<script src=".../sdk/universal-backend-sdk.min.js"></script>`，全局变量名 `UniversalBackend`；`baseURL` 必须显式传。

- `table(code).list()` 只支持 `page` / `pageSize` / `keyword` / `includeDeleted` / `include`，不会再发送 `filter` / `sort`。
- 类型声明里标了 `@deprecated` 的 `query` / `bulkCreate` / `bulkUpdate` / `bulkDelete` / `exportCSV` / `createShare` / `revokeShare` / `restore` 属于未在指南承诺的旧方法，新接入不要依赖。

## 常用规则

- 自定义表写入记录：body 必须是 `{"data": {...}}`；内置 `/api/items` 是平铺字段。
- 自定义表记录列表只支持 `page` / `pageSize` / `keyword` / `includeDeleted` / `include`，不支持的 query 参数返回 400，不会静默忽略。
- 上传文件用两步上传（presign → upload），上传完成后用 `/api/files/<id>/download` 或 `GET /api/files/<id>/url`；不要直接拿 `downloadUrl` 拼基址访问。
- 删文件记录用 `DELETE /api/files/<id>/item`；不要用旧的 `DELETE /api/files/<id>` 示例。
- 普通用户不能调用 `/api/admin/*`；只能操作自己的数据；跨账号单条记录返回 404 是正常的隔离行为。
- 调用云函数后检查返回里的 `result.success`，不要只看 HTTP 200。
- 报障时带上错误体里的 `requestId`，它是排查请求的主要线索。

## 版本与同步

本仓库内容来自 OND 线上公开入口的快照：`sdk/` 与指南对应 2026-12-21 的 kit v0.1.2 / 指南 v1.3.4。线上更新后，以在线指南和应用站点 `/sdk/manifest.json` 为准；本仓库文件由同一份 manifest 核对 SHA256。

仓库内置 `.github/workflows/sync-kit.yml`，手动触发或更新该工作流时会从 OND A 拉取快照、按 manifest 校验后回写。

## 安全与边界

本包只用于公开业务接口。不要用它探测管理接口，不要提交任何真实 API Key、密码、令牌或内部文档。测试数据请自行清理。
