# OND 接入工具包（v0.1.2，2026-12-21）

配 `agent-guide.md` 使用。文档告诉你"怎么调"，这里的东西让你"一次调对"。

## 里面有什么

| 文件 | 用途 |
|---|---|
| `ond.py` | Python 3 单文件客户端（只用标准库）+ 命令行工具 + 自检 |
| `universal-backend-sdk.min.js` / `universal-backend-sdk.js` | 当前 JS SDK（浏览器 + Node，零依赖，UMD；新接入用这个） |
| `universal-backend.esm.js` / `universal-backend.min.js` | 旧版 JS 构建，仅为兼容保留，新接入不要使用 |
| `universal-backend-sdk.d.ts` | JS SDK 的类型声明 |
| `manifest.json` | 本工具包版本、日期、各文件 sha256 |

基址（所有地址都接在它后面）：

```
https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh
```

## 30 秒自检（推荐第一步）

```bash
BASE="https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh"
curl -s "$BASE/sdk/ond.py" -o ond.py
python3 ond.py selftest
```

匿名基线检查 6 项：`GET /api/version`、`GET /api/health`、`GET /agent-guide.md`、CORS 预检（`OPTIONS /api/items` 应返回 204）、`GET /api/openapi.json`、未授权访问 `/api/items` 返回 401 且带 `requestId`。
全部 PASS 说明网络、地址、文档入口和鉴权边界都是通的。

有账号或 API Key 时再加一段读写检查（自动清理测试数据）：

```bash
OND_USERNAME=whosyouruser OND_PASSWORD=yourpass python3 ond.py selftest
# 或
OND_API_KEY=your_key python3 ond.py selftest
```

## Python 客户端用法

```python
from ond import Ond, OndError

c = Ond(api_key="...")                       # 或 Ond(token="...")，或 c.login("user", "pass")
print(c.list_items())
print(c.list_records("orders", keyword="A-001"))
item = c.create_item("hello", "world")
c.delete_item(item["id"])
c.upload_file("./demo.txt")                  # 两步上传已封装（presign -> multipart）
print(c.invoke("函数code", {"x": 1}))        # 调云函数
```

命令行直接当小工具用：

```bash
python3 ond.py items list
python3 ond.py items create "hello" --description "world"
python3 ond.py upload ./demo.txt
python3 ond.py api GET /api/tables/orders/records --query page=1 --query pageSize=20
python3 ond.py api POST /api/tables/orders/records --body '{"data":{"order_no":"A-001"}}'
```

凭证与基址也可以用环境变量：`OND_BASE`、`OND_API_KEY`、`OND_TOKEN`、`OND_USERNAME`、`OND_PASSWORD`。
所有错误统一抛 `OndError`（带 `status / code / message / request_id`，报障时带上 `request_id`）。

## JS SDK 用法

```js
// Node（浏览器里用 <script src=".../sdk/universal-backend-sdk.min.js"></script> 后全局变量 UniversalBackend）
const { UniversalBackend } = require('./universal-backend-sdk.min.js');

const ub = new UniversalBackend({ baseURL: 'https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh' });
await ub.auth.register('user_001', 'Passw0rd');
await ub.auth.login('user_001', 'Passw0rd');
const list = await ub.table('orders').list({ page: 1, pageSize: 20 });
await ub.files.upload(Buffer.from('hello'), { fileName: 'demo.txt', fileType: 'text/plain' });
```

- 用 API Key 时：`new UniversalBackend({ baseURL, apiKey: '...' })`（请求头 `X-API-Key`）。
- 记录列表 `table(code).list()` 只支持 `page` / `pageSize` / `keyword` / `includeDeleted` / `include`，不再发送 `filter` / `sort`；过去留在 `.d.ts` 里的 `query` / `bulkCreate` / `exportCSV` / `createShare` / `restore` 等属于未承诺的旧方法，已标 `@deprecated`，新接入不要依赖。
- `manifest.json` 里的 `agent-guide.md` 对应应用根目录 `/agent-guide.md`；GitHub 仓库 `ond-agent-kit` 的根目录 `agent-guide.md` 与 `docs/agent-guide.md` 是同内容快照，SHA256 与 manifest 一致。
- 浏览器端已支持跨域（CORS 已开启），可以直接 `fetch` 或使用上面这份 SDK；仍建议只放 `X-API-Key` 或 Bearer 头。
- 注意：`ub.files.upload` 在 v0.1 已改成当前的两步接口（v1.0 旧版是 `filename/size/ PUT`，会 400）。

## 错误速查（看到报错先对这里）

| 报错（message 摘要） | 原因与修法 |
|---|---|
| 400 `不支持的字段：scopes` | 权限字段名是 `scope`（单数），值 `read_only` / `read_write` |
| 400 `data 为必填对象字段` | 自定义表记录要包一层：`{"data":{"字段":值}}` |
| 400 `fileName、filePath、bucketId 为必填项` / `POST /api/files` 报错 | 直接 POST `/api/files` 不是 multipart 上传入口；用两步上传（`presign` → `upload?fileId=`） |
| 401 `API Key 无效或已撤销` | 检查值是不是完整的 `rawKey`（64 位 hex，不是前缀），且放在 `X-API-Key` 头里 |
| 401 `登录已过期` | Bearer 令牌过期（2 小时）；用 refreshToken 换新（一次性）或重新登录 |
| 401 `未登录` | 没带凭证，或用了 `?api_key=`（不支持查询参数） |
| 403 `只读 Key 无写权限` | 该 Key 是 `read_only`；用 `read_write` Key 或换用登录令牌 |
| 403 `无管理员权限` | 普通用户不能访问 `/api/admin/*`（建表、建函数等） |
| 403 `Direct access to backend is denied for this endpoint.` | 该路径不在直连放行范围内（例如不存在的 `/api/buckets`）；不是权限问题 |
| 404 | 记录不存在，或不是你的（按 ownerId 隔离） |
| 429 | 同一 IP 每分钟 120 次（登录 10 次）被限流；看 `Retry-After` 退避 |

## 版本与新鲜度

`manifest.json` 里有 `kitVersion`、`updated` 和每个文件的 `sha256`；拉完文件可自行比对，或看 `agent-guide.md` 头部日期。

管理接口（`/api/admin/*`）只认管理员 Bearer，不在本工具包范围内。