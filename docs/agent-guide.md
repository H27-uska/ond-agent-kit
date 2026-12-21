# OND 后端接入指南（面向 agent）

> 版本 v1.3.4 · 更新 2026-12-21 · 匿名可读 · **只写现状，不写历史**
> 本文件由应用自身提供，稳定地址：`https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh/agent-guide.md`
> 读到这份文档的 agent：把它当作接线说明书，按第 3 节的 curl 直接跑，不要凭猜测改路径或字段名。

---

## 0. 30 秒判断

| 你想做的事 | 走哪条 |
|---|---|
| 建自己的自定义表 | `POST /api/user/tables`（普通用户）；查/删 `/api/user/tables/<id>`；加字段 `POST /api/user/tables/<id>/fields`（见 3.1） |
| 增删改查记录 | `/api/tables/<tableCode>/records`，**新增/更新要 `{"data":{...}}`**；支持 `keyword` 搜索，不支持字段筛选/排序（见 3.3） |
| 用内置 items 表 | `/api/items`，**平铺字段**（格式与上一条不同，别混） |
| 传文件 / 下载文件 | 上传两步：`POST /api/files/presign` → `POST /api/files/upload?fileId=...`（multipart 字段 `file`）；下载 `GET /api/files/<fileId>/download`（见 3.5）。**没有 `/api/buckets` 接口** |
| 跑云函数 | `/api/functions/<functionCode>/invoke`；**外层 200 不等于业务成功，要看 `result.success`**（见 3.4） |
| 管理后台类操作 | `/api/admin/*`，**必须管理员 Bearer，普通 API Key 不行** |
| 只查健康状态 | `/api/health`、`/api/version`，匿名可访问 |
| 直接拿工具 / 机器可读接口 | `/llms.txt`（一页索引）、`/sdk/README.md`、`/sdk/ond.py`、`/api/openapi.json`（见第 8 节） |

---

## 1. 基址

```
https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh
```

所有业务接口都在这个前缀之后加 `/api/...`。**不要把 `/app/<应用ID>` 这一段省掉**，省掉直接 404。

- 不要用 `*.aiforce.run` 预览域：它会过滤 `Authorization` 头，登录必然闪回。
- 不需要经过任何网关；网关是历史遗留，正在退役。

---

## 2. 认证：两种凭证，按场景选一种

| 模式 | 请求头 | 适用 | 写操作 CSRF |
|---|---|---|---|
| Bearer Token | `Authorization: Bearer <token>` | 登录用户、浏览器、管理接口 | 豁免（带了 Bearer 就不校验 CSRF） |
| API Key | `X-API-Key: <key>` | 脚本、定时任务、第三方回调 | 豁免 |

本地签发 Bearer 的响应可能带 `Warning: 299 - "Deprecated backend token..."`，这是兼容提示，不影响调用；新接入优先用 API Key。

**API Key 只能放 `X-API-Key` 请求头**。放进 `Authorization` 会 401；放进 URL 查询参数（`?api_key=` 等）不支持，也是 401——这是最常见的错。

**CSRF 的真实触发条件**：只要请求带 `Authorization: Bearer ...` 或 `X-API-Key` 就免 CSRF，写接口不需要 `X-Suda-CSRF-Token`。只有既不带 Bearer 也不带 API Key、依赖 `suda-csrf-token` cookie 的旧式会话写请求，才会被 CSRF 中间件拦截（要求 cookie + 同名头）。

**浏览器跨域（CORS）**：`/api/*` 允许任意来源（`Access-Control-Allow-Origin: *`），允许 `Authorization`、`X-API-Key`、`Content-Type`、`X-Suda-CSRF-Token`、`X-Request-Id` 等请求头；**响应不带 `Access-Control-Allow-Credentials`**，跨域请把凭证放请求头（Bearer / API Key），不要依赖 cookie。带预检头（`Origin` + `Access-Control-Request-Method`）的 `OPTIONS` 返回 204、不需要登录；不带这两个头的裸 `OPTIONS` 会返回 401，不是预检。

创建 API Key（普通用户可自助）：`POST /api/api-keys`，body `{"name":"my-key","scope":"read_only"}`。权限字段名是 **`scope`**（单数，不是 `scopes`），可选 `read_only` / `read_write`（默认 `read_write`）；传了不认识的字段会返回 400。返回的 `rawKey` 只在创建响应里出现一次，请立即保存。

```bash
# 创建：Key ID 在响应体的 apiKey.id 里，不在顶层
curl -s -X POST "$BASE/api/api-keys" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"my-key","scope":"read_only"}'
# → {"success":true,"apiKey":{"id":"<uuid>","name":"my-key","keyPrefix":"...","scope":"read_only","isRevoked":false,...},"rawKey":"<只显示这一次>"}

# 列表：撤销时用 keys[].id
curl -s "$BASE/api/api-keys?page=1&pageSize=20" -H "Authorization: Bearer $TOKEN"
# → {"keys":[{"id":"<uuid>","name":"my-key","keyPrefix":"...","scope":"read_only","isRevoked":false,...}],"total":1}

# 撤销：DELETE 路径里的 id 必须是上面拿到的 UUID
curl -s -X DELETE "$BASE/api/api-keys/<id>" -H "Authorization: Bearer $TOKEN"
# → {"success":true}
# 若报 400「不支持的 id 格式」，通常是 id 取成了顶层空值或 name，回到 apiKey.id / keys[].id 取值
```

API Key 管理（普通用户，只能操作自己的）：`GET /api/api-keys?page=1&pageSize=20` 列表；`GET /api/api-keys/<id>` 详情；`DELETE /api/api-keys/<id>` 撤销。**撤销是软撤销**：Key 立即失效（401），但列表里仍保留该条并标 `isRevoked:true`。
Key 误放到 `Authorization: Bearer` 会 401 并明确提示只能放 `X-API-Key`；已撤销或不存在的 Key 统一返回 `API Key 无效或已撤销`，过期 Key 返回 `API Key 已过期`。

### 拿到 Bearer token

```bash
curl -s -X POST "https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh/api/auth/register" \
  -H 'Content-Type: application/json' -d '{"username":"agent_demo_001","password":"Abcd1234"}'

curl -s -X POST "https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh/api/auth/login" \
  -H 'Content-Type: application/json' -d '{"username":"agent_demo_001","password":"Abcd1234"}'
# → {"success":true,"token":"...","refreshToken":"...","user":{...}}
```

- access token 有效期 **2 小时**，refresh token **7 天**且一次性轮换。
- 刷新：`POST /api/auth/refresh`，body `{"refreshToken":"..."}`。旧 refreshToken 重放会触发整条令牌家族吊销（新签发的 refreshToken 也会失效，同一用户已签发的 access token 也立即失效，所有路由统一 401，需要重新登录）。
- 密码策略：至少 8 位，且必须同时含字母和数字。
- 单账号连续失败 5 次锁 15 分钟（HTTP 423）；同 IP 每分钟最多 10 次登录（HTTP 429）。

---

## 3. 五个最常用调用（可直接复制）

```bash
BASE="https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh"
TOKEN="<你的 access token>"

# 3.1 建表（普通用户）
curl -s -X POST "$BASE/api/user/tables" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"tableCode":"orders_demo","name":"订单表","fields":[{"fieldCode":"order_no","name":"订单号","fieldType":"text","isRequired":true}]}'
# → 返回表对象（记下 id 和 tableCode）。tableCode 全局唯一（所有用户共用命名空间），被占用会 400「表代码已存在」。
# fieldType 可选：text / textarea / number / integer / float / boolean / date / datetime / select / enum / json / file / relation
#   enum 需要 options；relation 需要 relationTable。
# 表建好后：加新字段可以，改已有字段/改表名/删单个字段不支持。加字段：
curl -s -X POST "$BASE/api/user/tables/<tableId>/fields" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"fieldCode":"remark","name":"备注","fieldType":"text"}'
# 删自己的表（连带删除该表的字段和记录）：
curl -s -X DELETE "$BASE/api/user/tables/<tableId>" -H "Authorization: Bearer $TOKEN"
# 管理员建表走 POST /api/admin/tables（普通用户调用会 403，别照抄）

# 3.2 新增记录（自定义表，注意 data 包裹）
curl -s -X POST "$BASE/api/tables/orders_demo/records" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"data":{"order_no":"A-001"}}'

# 3.3 查询记录（pageSize 1-1000，默认 20）
curl -s "$BASE/api/tables/orders_demo/records?page=1&pageSize=20" -H "Authorization: Bearer $TOKEN"
# 只支持这些查询参数：page、pageSize、keyword、includeDeleted、include。
# keyword 会对记录 data 全文字串匹配（不区分大小写的子串）；不支持字段筛选、排序参数（传 status=、sortBy= 等会 400）。
# 例：curl -s "$BASE/api/tables/orders_demo/records?keyword=A-001" -H "Authorization: Bearer $TOKEN"

# 3.4 调云函数（内置示例 py_db_ok，读取示例表 py_demo）
curl -s -X POST "$BASE/api/functions/py_db_ok/invoke" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'
# → {"runId":"...","status":"success","runtime":"python","result":{"success":true,"count":0,"has_db":true},"durationMs":...}
# 注意：外层 HTTP 200 / status:"success" 只说明函数跑完了；业务是否成功必须看 result.success（失败时 result.error 有原因）。

# 3.5 传文件（两步；不需要 bucketId，没有 /api/buckets 接口）
# 第一步：登记文件信息，拿 fileId（fileSize 为字节数，必须是大于 0 的数字；fileType 可省略）
curl -s -X POST "$BASE/api/files/presign" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"fileName":"demo.txt","fileSize":123,"fileType":"text/plain"}'
# → {"fileId":"<uuid>","uploadUrl":"/api/files/upload?fileId=<uuid>","uploadEndpoint":"/api/files/upload",
#    "bucketId":"default","uploadMethod":"POST","uploadFieldName":"file","uploadParams":{"fileId":"<uuid>"}}
# 第二步：带上 fileId 上传文件本体（multipart 字段名 file；单次直传 ≤ 10MB）
curl -s -X POST "$BASE/api/files/upload?fileId=<上一步的 fileId>" -H "Authorization: Bearer $TOKEN" -F "file=@./demo.txt"
# → {"success":true,"file":{"id":"<uuid>","fileName":"demo.txt","fileSize":123,...,"downloadEndpoint":"/api/files/<uuid>/download"}}
# 下载：带同样的鉴权头请求 downloadEndpoint（302 跳到签名地址）
curl -s -L "$BASE/api/files/<fileId>/download" -H "Authorization: Bearer $TOKEN" -o demo_download.txt
```

**文件规则**：presign 登记上限 500MB、`/api/files/upload` 直传上限 10MB；`fileType` 常用允许值：`text/plain`、`text/csv`、`text/html`、`application/json`、`application/pdf`、`application/zip`、`image/png`、`image/jpeg`、`image/gif`、`image/webp`、`image/svg+xml`、`audio/mpeg`、`video/mp4`、Office 文档等（`application/octet-stream` 不在白名单，会 400）。presign 只登记、**未完成上传前不会出现在 `GET /api/files` 列表里，也不计入配额**；上传阶段 0 字节文件会被 400 拒绝，入库 `fileSize` 以真实字节为准；同名文件上传并存、不覆盖。上传返回里的 `downloadUrl` 是底层存储路径，**不是应用 API 地址**，不要拼在应用基址后直接访问；用 `downloadEndpoint` 或 `GET /api/files/<id>/url?expiresIn=60..86400`。

---

## 4. 请求体格式：最容易错的地方

| 接口 | 正确格式 | 常见错误 |
|---|---|---|
| `POST/PATCH /api/tables/<code>/records` | `{"data":{"字段代码":值}}` | 平铺 `{"order_no":"A-001"}` → 400 "data 为必填对象字段" |
| `POST/PATCH /api/items` | 平铺 `{"name":"..."}` | 套 `{"data":{...}}` → 字段校验失败 |
| 建表 `POST /api/user/tables` | `{"tableCode","name","fields":[...]}` | `fieldCode`/`fieldType` 必填，缺了 400 |

**长度与编码**：自定义表的字符串字段有长度上限 10000 字符，超了 400，入库时做 HTML 实体编码（读回来是编码后的值，如 `<` → `&lt;`）；`/api/items` 的 `name`/`description` 原样存储，不做 HTML 实体编码，其中 `description` 是长文本字段，不受 10000 字符限制。`PATCH` 记录/items 都是**合并更新**（只改传入的字段）。

---

## 5. 分页、错误与限制

**分页返回**（记录列表，默认 `page=1`、`pageSize=20`）：

```json
{"items":[...],"records":[...],"total":123,"page":1,"pageSize":20}
```

`items` 是推荐字段，`records` 是同内容的兼容字段（仅自定义表记录列表有 `records`）。`page` 范围 1-1000000；`pageSize` 范围 1-1000（超出 400）。文件列表 `GET /api/files?page=1&pageSize=20` 的 pageSize 范围 1-100。

**错误体统一为**：

```json
{"error":{"code":"UNAUTHORIZED","message":"未登录","details":{},"timestamp":"2026-12-20T14:00:00.000Z","requestId":"..."}}
```

- `details` 永远是对象（没有附加信息时为 `{}`）；`timestamp` 是 ISO 8601 字符串；`requestId` 用来报障定位。
- 部分业务错误会额外带 `fieldErrors`（字段级校验错误）。
- 报障时复制响应体 `error.requestId`；它与响应头 `x-faas-request-id` 对应，不要拿平台数字型 `x-request-id` 当它。
- `GET /api/health` 匿名只返回最小摘要（`status`、`buildVersion`）；内部调度与队列遥测不在公开接口暴露。`GET /api/docs` 公开清单只保留 `manual`，其他文档走管理面。
- 例外：漏掉 `/app/<应用ID>` 段时，返回的是平台层的纯文本 404，不是上面的 JSON；`/api/buckets` 这类未放行路径返回 403，错误码 `DIRECT_ACCESS_DENIED`（仍是上面的统一形状）。

**常用状态码含义**：400 参数/查询不合法；401 没令牌或令牌失效；403 有令牌但权限不够（含读写他人表）；404 记录/表不存在或不是你的；409 冲突（控制面只读时写接口会返回 `CONTROL_PLANE_READONLY`）；423 账号锁定；429 限流。

**查询参数**：自定义表记录列表只支持 `page`、`pageSize`、`keyword`、`includeDeleted`、`include`；其他 query 参数（如 `status=`、`sortBy=`、`filter[...]`）一律返回 400，不再静默忽略。文件目录列表支持 `path`、`sortBy`（name/size/createdAt）、`sortDir`（asc/desc）、`search`。

### 普通用户（role=user）能力范围

**能做**：

| 接口 | 说明 |
|---|---|
| `POST/GET/PATCH/DELETE /api/items` | 内置 items 表，平铺字段；按 `ownerId` 隔离 |
| `GET/POST /api/user/tables`、`GET/DELETE /api/user/tables/<id>`、`POST /api/user/tables/<id>/fields` | 建自己的自定义表、查看（id 必须是 UUID）、删自己的表、给表加字段 |
| `GET/POST/PATCH/DELETE /api/tables/<code>/records`、`GET …/records/<id>` | 读写自己表里的记录（`{"data":{...}}`）；只认表主人，向别人的表写入返回 403 |
| `POST /api/files/presign` → `POST /api/files/upload?fileId=...`、`GET /api/files`、`GET /api/files/<id>`、`GET /api/files/<id>/download`、`DELETE /api/files/<id>/item` | 上传并管理自己的文件（两步，见 3.5）；也支持 `GET /api/files/by-path?path=/` |
| `GET/POST /api/api-keys`、`GET/DELETE /api/api-keys/<id>` | 自助管理自己的 API Key，`scope` 只能是 `read_only` / `read_write`；删除为软撤销 |
| `POST /api/functions/<code>/invoke` | 调用已存在的公开云函数（自带私有函数可用 `GET /api/functions` 查） |

**不能做**：

| 操作 | 结果 |
|---|---|
| `POST /api/admin/tables`、`POST /api/admin/functions` 等 `/api/admin/*` | 403「无管理员权限」（`/api/admin/api-keys` 除外，那是管理员管理全部 Key 的入口；普通用户用 `/api/api-keys`） |
| 用普通 API Key 访问 `/api/admin/*` | 403（管理接口只认管理员 Bearer） |
| `GET /api/buckets` | **没有这个接口**，403 `DIRECT_ACCESS_DENIED`；上传文件不需要 `bucketId` |
| 改/删已建好的字段、改表名、删单个字段 | 不支持（只能加字段或删整张表） |
| 向别人的表写记录 | 403「无权向此表写入：表属于其他用户」 |
| 查别人的记录 | 404（按 `ownerId` 隔离） |

---

## 6. 已知坑（照抄网上的旧例子会失败）

1. **地址少写应用段** → 平台纯文本 404。必须是 `/app/app_17dysd92gkh/api/...`。
2. **API Key 塞进 `Authorization`** → 401。它只认 `X-API-Key`。
3. **自定义表用平铺 body** → 400。要 `{"data":{...}}`。
4. **拿 items 的格式套自定义表**（或反过来）→ 400。两套接口的 body 结构不同。
5. **以为 Bearer 写操作要 CSRF** → 不用。带 Bearer 或 API Key 都豁免 CSRF；只有旧式 cookie 会话才需要 `X-Suda-CSRF-Token`。
6. **查别人的记录**：记录按 `ownerId` 隔离，查不到返回 404，不是权限错误。
7. **管理接口用普通 API Key** → 403。`/api/admin/*` 只接受管理员 Bearer。
8. **把创建 API Key 的字段写成 `scopes`** → 400。字段名是 `scope`（单数）；未知字段一律 400，不再静默忽略。
9. **按旧例子直接 `POST /api/files -F file=@...`** → 400。上传是两步：先 `presign` 再 `upload?fileId=...`（见 3.5）。
10. **拿上传响应里的 `downloadUrl` 拼应用基址** → 403。下载用 `downloadEndpoint`（`/api/files/<id>/download`，带鉴权头）。
11. **给记录列表传 `status=...`、`sortBy=...`、`filter[...]`** → 400。只支持 `page`/`pageSize`/`keyword`/`includeDeleted`/`include`；`keyword` 是全文子串搜索。
12. **以为表代码按用户隔离** → 不是。`tableCode` 全局唯一，别人用了你就不能再用，建议加前缀。
13. **presign 完不传文件、或传 0 字节**：未上传完的登记不会出现在列表里；0 字节文件上传会 400。
14. **只看云函数外层 200** → 业务可能失败。必须检查 `result.success`。

---

## 7. 不要做的事

- 不要调用写接口修改他人数据；测试数据用完即删（自己的表可 `DELETE /api/user/tables/<id>`，文件可 `DELETE /api/files/<id>/item`）。
- 不要往旧网关写新代码（它只是备用入口）。
- 不要用控制面的写接口（默认只读，返回 409）。
- 不要把本文档里的示例当成"全部接口"；公开的机器可读接口清单在 `/api/openapi.json`（覆盖公开数据面端点，字段细节与特殊规则以本指南为准），管理员可看 `/api/admin/openapi.json`。

---

## 8. 工具包（可直接拉取，v0.1.2）

- 一页索引：`GET <BASE>/llms.txt`（指向指南、工具包、公开接口清单）。
- Python 单文件客户端（零依赖，含命令行与自检）：`GET <BASE>/sdk/ond.py`
  ```bash
  curl -s "$BASE/sdk/ond.py" -o ond.py
  python3 ond.py selftest        # 匿名基线；加上 OND_USERNAME/OND_PASSWORD 或 OND_API_KEY 可测读写并自动清理
  ```
- JS SDK（浏览器 + Node，零依赖）：`GET <BASE>/sdk/universal-backend-sdk.min.js`（类型声明 `.d.ts` 同目录；新接入用 `universal-backend-sdk.*`，`universal-backend.*` 为旧版兼容文件）。
- 机器可读接口清单（公开数据面，不含 `/api/admin`）：`GET <BASE>/api/openapi.json`
- 版本与校验：`GET <BASE>/sdk/manifest.json`（kitVersion、日期、各文件 sha256；其中 `agent-guide.md` 对应根目录下载地址）。
- 工具包说明与错误速查：`GET <BASE>/sdk/README.md`。

---

## 9. 怎么确认这份文档没过期

1. 重拉本文件看头部版本号与日期（版本号是文档版本，与 `/api/version` 的 `buildVersion` 不是同一套编号，不要互相比较）。
2. 或看 `GET <BASE>/sdk/manifest.json` 里 `agent-guide.md` 的 `sha256` 是否与本地一致。
3. 若示例跑不通而文档日期很旧，以实际接口响应为准，并把差异反馈给应用维护者。
