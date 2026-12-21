#!/usr/bin/env python3
"""
OND 接入工具包 · Python 单文件客户端（零依赖，Python 3.8+，只用标准库）

设计目标：让 agent 一条 curl 拉下来就能用，把最容易踩的坑封装掉：
  - 基址自带 /app/<应用ID> 段（可通过 --base 或环境变量 OND_BASE 覆盖）
  - 两种凭证：API Key -> X-API-Key 头；登录令牌 -> Authorization: Bearer
  - 文件上传按文档走两步：POST /api/files/presign -> POST /api/files/upload?fileId=...
  - 错误统一成 OndError（status / code / message / request_id）

用法（模块）：
    from ond import Ond
    c = Ond(api_key="你的key")            # 或 Ond(token="...") / c.login("user", "pass")
    c.create_item("hello", "world")
    c.upload_file("./demo.txt")

用法（命令行）：
    python3 ond.py --help
    python3 ond.py selftest                       # 匿名基线检查（版本/健康/CORS/错误体/指南）
    OND_USERNAME=u OND_PASSWORD=p python3 ond.py selftest   # 加上账号读写与文件上传检查（会清理）
    python3 ond.py --api-key $OND_API_KEY items list
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

DEFAULT_BASE = "https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh"
KIT_VERSION = "0.1.2"
USER_AGENT = f"ond-kit-python/{KIT_VERSION}"


class OndError(Exception):
    """OND 返回的统一错误。request_id 报障时带上它。"""

    def __init__(self, status, code, message, request_id=None, details=None, body=None):
        super().__init__(f"[{status}] {code}: {message}")
        self.status = status
        self.code = code
        self.message = message
        self.request_id = request_id
        self.details = details
        self.body = body

    def to_dict(self):
        return {
            "status": self.status,
            "code": self.code,
            "message": self.message,
            "requestId": self.request_id,
        }


def _extract_error(status, raw_body):
    text = raw_body.decode("utf-8", errors="replace") if isinstance(raw_body, bytes) else str(raw_body or "")
    try:
        payload = json.loads(text) if text else {}
    except Exception:
        payload = None

    if isinstance(payload, dict):
        err = payload.get("error")
        request_id = payload.get("requestId") or payload.get("request_id")
        if isinstance(err, dict):
            return OndError(
                status,
                err.get("code") or f"HTTP_{status}",
                err.get("message") or text[:300] or f"HTTP {status}",
                err.get("requestId") or request_id,
                err.get("details"),
                payload,
            )
        if isinstance(err, str):
            return OndError(
                status,
                payload.get("code") or f"HTTP_{status}",
                err,
                request_id,
                payload.get("details"),
                payload,
            )
        if isinstance(payload.get("message"), str):
            return OndError(
                status,
                payload.get("code") or f"HTTP_{status}",
                payload["message"],
                request_id,
                payload.get("details"),
                payload,
            )
    return OndError(status, f"HTTP_{status}", (text[:300] or f"HTTP {status}"), None, None, payload)


class Ond:
    def __init__(self, base=None, api_key=None, token=None, timeout=30):
        self.base = (base or os.environ.get("OND_BASE") or DEFAULT_BASE).rstrip("/")
        self.api_key = api_key or os.environ.get("OND_API_KEY")
        self.token = token or os.environ.get("OND_TOKEN")
        self.refresh_token = None
        self.user = None
        self.timeout = timeout

    # ---------- 底层请求 ----------

    def _build_url(self, path, params=None):
        if path.startswith("http://") or path.startswith("https://"):
            url = path
        else:
            url = self.base + (path if path.startswith("/") else "/" + path)
        if params:
            clean = {k: v for k, v in params.items() if v is not None}
            if clean:
                url += ("&" if "?" in url else "?") + urllib.parse.urlencode(clean)
        return url

    def _auth_headers(self):
        if self.api_key:
            return {"X-API-Key": self.api_key}
        if self.token:
            return {"Authorization": "Bearer " + self.token}
        return {}

    def send_raw(self, method, path, params=None, json_body=None, data=None,
                 headers=None, timeout=None):
        """发请求，返回 (status, headers_lower, body_bytes)；HTTP 错误抛 OndError。"""
        url = self._build_url(path, params)
        h = {"Accept": "application/json", "User-Agent": USER_AGENT}
        h.update(self._auth_headers())
        body = data
        if json_body is not None:
            body = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
            h["Content-Type"] = "application/json"
        if headers:
            h.update(headers)

        req = urllib.request.Request(url, data=body, headers=h, method=method.upper())
        try:
            with urllib.request.urlopen(req, timeout=timeout or self.timeout) as resp:
                headers_out = {k.lower(): v for k, v in resp.headers.items()}
                return resp.status, headers_out, resp.read()
        except urllib.error.HTTPError as e:
            raw = e.read()
            raise _extract_error(e.code, raw)

    def request(self, method, path, params=None, json_body=None, data=None,
                headers=None, raw=False, retries=1):
        """发请求并解析 JSON；429 时按 Retry-After 重试一次。"""
        try:
            status, resp_headers, body = self.send_raw(
                method, path, params=params, json_body=json_body,
                data=data, headers=headers,
            )
        except OndError as e:
            if e.status == 429 and retries > 0:
                time.sleep(2)
                return self.request(method, path, params=params, json_body=json_body,
                                    data=data, headers=headers, raw=raw, retries=retries - 1)
            raise
        if raw:
            return body
        text = body.decode("utf-8", errors="replace")
        if not text:
            return None
        try:
            return json.loads(text)
        except Exception:
            return text

    def get(self, path, params=None, **kw):
        return self.request("GET", path, params=params, **kw)

    def post(self, path, body=None, **kw):
        return self.request("POST", path, json_body=body if body is not None else {}, **kw)

    def patch(self, path, body=None, **kw):
        return self.request("PATCH", path, json_body=body if body is not None else {}, **kw)

    def put(self, path, body=None, **kw):
        return self.request("PUT", path, json_body=body if body is not None else {}, **kw)

    def delete(self, path, **kw):
        return self.request("DELETE", path, **kw)

    # ---------- 认证 ----------

    def register(self, username, password):
        return self.post("/api/auth/register", {"username": username, "password": password})

    def login(self, username=None, password=None):
        username = username or os.environ.get("OND_USERNAME")
        password = password or os.environ.get("OND_PASSWORD")
        if not username or not password:
            raise ValueError("login 需要 username/password（或环境变量 OND_USERNAME/OND_PASSWORD）")
        res = self.post("/api/auth/login", {"username": username, "password": password})
        self.token = res.get("token")
        self.refresh_token = res.get("refreshToken")
        self.user = res.get("user")
        self.api_key = None
        return res

    def refresh(self):
        if not self.refresh_token:
            raise ValueError("没有 refreshToken，请先 login")
        res = self.post("/api/auth/refresh", {"refreshToken": self.refresh_token})
        self.token = res.get("token") or self.token
        self.refresh_token = res.get("refreshToken") or self.refresh_token
        return res

    def profile(self):
        return self.get("/api/auth/profile")

    # ---------- 内置 items ----------

    def list_items(self, page=1, page_size=20, keyword=None):
        return self.get("/api/items", {"page": page, "pageSize": page_size, "keyword": keyword})

    def create_item(self, name, description=None, **extra):
        body = {"name": name}
        if description is not None:
            body["description"] = description
        body.update(extra)
        return self.post("/api/items", body)

    def delete_item(self, item_id):
        return self.delete(f"/api/items/{item_id}")

    # ---------- 自定义表记录 ----------

    def list_records(self, table_code, page=1, page_size=20, keyword=None, include_deleted=None, include=None):
        params = {"page": page, "pageSize": page_size}
        if keyword is not None:
            params["keyword"] = keyword
        if include_deleted is not None:
            params["includeDeleted"] = "true" if include_deleted else "false"
        if include is not None:
            params["include"] = include
        return self.get(f"/api/tables/{table_code}/records", params)

    def create_user_table(self, table_code, name, fields, description=None):
        body = {"tableCode": table_code, "name": name, "fields": fields}
        if description is not None:
            body["description"] = description
        return self.post("/api/user/tables", body)

    def delete_user_table(self, table_id):
        return self.delete(f"/api/user/tables/{table_id}")

    def add_user_table_field(self, table_id, field):
        return self.post(f"/api/user/tables/{table_id}/fields", field)

    def create_record(self, table_code, data):
        return self.post(f"/api/tables/{table_code}/records", {"data": data})

    def delete_record(self, table_code, record_id):
        return self.delete(f"/api/tables/{table_code}/records/{record_id}")

    # ---------- 文件（两步：presign -> upload） ----------

    def upload_file(self, local_path, file_name=None, file_type=None):
        with open(local_path, "rb") as f:
            content = f.read()
        name = file_name or os.path.basename(local_path)
        body = {"fileName": name, "fileSize": len(content)}
        if file_type:
            body["fileType"] = file_type
        presign = self.post("/api/files/presign", body)
        file_id = presign.get("fileId")
        if not file_id:
            raise OndError(0, "BAD_PRESIGN_RESPONSE", f"presign 响应里没有 fileId: {presign}")
        boundary = "----ond" + uuid.uuid4().hex
        ctype = file_type or "application/octet-stream"
        parts = [
            f"--{boundary}\r\n".encode(),
            f'Content-Disposition: form-data; name="file"; filename="{name}"\r\n'.encode(),
            f"Content-Type: {ctype}\r\n\r\n".encode(),
            content,
            f"\r\n--{boundary}--\r\n".encode(),
        ]
        upload_path = presign.get("uploadEndpoint") or "/api/files/upload"
        return self.request(
            "POST", upload_path,
            params={"fileId": file_id},
            data=b"".join(parts),
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        )

    def delete_file(self, file_id):
        return self.delete(f"/api/files/{file_id}/item")

    # ---------- 云函数 ----------

    def invoke(self, code, input_data=None):
        return self.post(f"/api/functions/{code}/invoke", {"input": input_data if input_data is not None else {}})

    # ---------- API Key ----------

    def create_api_key(self, name, scope=None):
        body = {"name": name}
        if scope:
            body["scope"] = scope
        return self.post("/api/api-keys", body)

    def list_api_keys(self, page=1, page_size=20):
        return self.get("/api/api-keys", {"page": page, "pageSize": page_size})

    def get_api_key(self, key_id):
        return self.get(f"/api/api-keys/{key_id}")

    def revoke_api_key(self, key_id):
        return self.delete(f"/api/api-keys/{key_id}")


# ---------- selftest ----------

def _run_check(results, label, fn):
    try:
        detail = fn()
        results.append((label, "PASS", detail or ""))
        print(f"PASS  {label}" + (f"  ({detail})" if detail else ""))
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        results.append((label, "FAIL", msg))
        print(f"FAIL  {label}  -- {msg}")


def selftest(args):
    c = Ond(base=args.base, api_key=args.api_key, token=args.token)
    results = []
    print(f"OND selftest  base={c.base}")

    # 1) 匿名基线
    def t_version():
        r = c.get("/api/version")
        return f"version={r.get('version')} build={r.get('buildVersion')}"

    def t_health():
        r = c.get("/api/health")
        if r.get("status") != "ok":
            raise AssertionError(f"status={r.get('status')}")
        return "status=ok"

    def t_guide():
        status, headers, body = c.send_raw("GET", "/agent-guide.md")
        text = body.decode("utf-8", errors="replace")
        if status != 200 or "OND 后端接入指南" not in text:
            raise AssertionError(f"status={status} len={len(text)}")
        return f"{len(text)} bytes"

    def t_preflight():
        status, headers, body = c.send_raw(
            "OPTIONS", "/api/items",
            headers={
                "Origin": "https://example.com",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization,x-api-key",
            },
        )
        acao = headers.get("access-control-allow-origin")
        if status != 204:
            raise AssertionError(f"expect 204 got {status}")
        if not acao:
            raise AssertionError("缺少 access-control-allow-origin")
        return f"204 ACAO={acao}"

    def t_openapi():
        status, headers, body = c.send_raw("GET", "/api/openapi.json")
        spec = json.loads(body.decode("utf-8"))
        if status != 200 or "openapi" not in spec or not spec.get("paths"):
            raise AssertionError(f"status={status} keys={list(spec)[:5]}")
        return f"openapi={spec.get('openapi')} paths={len(spec.get('paths', {}))}"

    _run_check(results, "GET /api/version", t_version)
    _run_check(results, "GET /api/health", t_health)
    _run_check(results, "GET /agent-guide.md", t_guide)
    _run_check(results, "OPTIONS /api/items (CORS 预检)", t_preflight)
    _run_check(results, "GET /api/openapi.json", t_openapi)

    # 匿名错误体（只在没给凭证时测）
    if not (c.api_key or c.token or args.username):
        def t_401():
            try:
                c.get("/api/items")
            except OndError as e:
                if e.status != 401:
                    raise AssertionError(f"expect 401 got {e.status}")
                if not e.request_id:
                    raise AssertionError("错误体里没有 requestId")
                return f"401 requestId={e.request_id[:8]}…"
            raise AssertionError("匿名请求竟然成功了")

        _run_check(results, "匿名访问 /api/items 返回 401 + requestId", t_401)

    # 2) 凭证相关（给了才测）
    has_creds = bool(c.api_key or c.token or args.username)
    if not has_creds:
        print("SKIP  凭证相关检查（传 --api-key / --token 或 OND_USERNAME+OND_PASSWORD 可启用）")
    else:
        if not c.api_key and not c.token:
            try:
                c.login(args.username, args.password)
                results.append(("登录", "PASS", args.username))
                print(f"PASS  登录 {args.username}")
            except Exception as e:  # noqa: BLE001
                print(f"FAIL  登录 {args.username}  -- {e}")
                results.append(("登录", "FAIL", str(e)))
                return _finish(results)

        def t_read():
            if c.api_key:
                r = c.list_items(page=1, page_size=1)
                return f"items total={r.get('total')}"
            r = c.profile()
            return f"user={r.get('username')} role={r.get('role')}"

        _run_check(results, "凭证读取", t_read)

        # 写入（会清理）
        def t_write():
            name = "kit_selftest_" + uuid.uuid4().hex[:8]
            try:
                r = c.create_item(name, "ond kit selftest; safe to delete")
            except OndError as e:
                if e.status == 403:
                    return "SKIP: 只读凭证，跳过写入"
                raise
            item_id = (r or {}).get("id")
            if not item_id:
                raise AssertionError(f"create 响应没有 id: {r}")
            c.delete_item(item_id)
            return f"create+delete id={item_id[:8]}…"

        _run_check(results, "items 写入并清理", t_write)

        def t_file():
            tmp = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".ond_selftest_upload.txt")
            with open(tmp, "wb") as f:
                f.write(b"ond kit selftest\n")
            try:
                r = c.upload_file(tmp, file_type="text/plain")
            except OndError as e:
                if e.status == 403:
                    return "SKIP: 只读凭证，跳过上传"
                raise
            finally:
                if os.path.exists(tmp):
                    os.remove(tmp)
            file_obj = (r or {}).get("file") or {}
            file_id = file_obj.get("id")
            if not (r or {}).get("success") or not file_id:
                raise AssertionError(f"upload 响应异常: {str(r)[:200]}")
            c.delete_file(file_id)
            return f"presign+upload+delete id={file_id[:8]}…"

        _run_check(results, "文件两步上传并清理", t_file)

    return _finish(results)


def _finish(results):
    passed = sum(1 for _, st, _ in results if st == "PASS")
    failed = sum(1 for _, st, _ in results if st == "FAIL")
    print(f"\nSUMMARY pass={passed} fail={failed} total={len(results)}")
    return 0 if failed == 0 else 1


# ---------- CLI ----------

def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="ond.py",
        description="OND 接入工具包：单文件客户端 + 自检（零依赖）",
    )
    parser.add_argument("--base", default=None, help="应用基址（默认 OND_BASE 或内置地址）")
    parser.add_argument("--api-key", default=None, help="API Key（默认环境变量 OND_API_KEY）")
    parser.add_argument("--token", default=None, help="Bearer access token（默认环境变量 OND_TOKEN）")
    parser.add_argument("--username", default=None, help="登录用户名（也可用 OND_USERNAME）")
    parser.add_argument("--password", default=None, help="登录密码（也可用 OND_PASSWORD）")
    sub = parser.add_subparsers(dest="cmd")

    p_self = sub.add_parser("selftest", help="一条命令自检（匿名基线 + 可选凭证读写）")
    p_self.set_defaults(func=selftest)

    p_ver = sub.add_parser("version", help="GET /api/version")
    p_ver.set_defaults(func=lambda a: _print_json(_client(a).get("/api/version")))

    p_health = sub.add_parser("health", help="GET /api/health")
    p_health.set_defaults(func=lambda a: _print_json(_client(a).get("/api/health")))

    p_api = sub.add_parser("api", help="通用请求：api METHOD PATH [--body JSON] [--query k=v ...]")
    p_api.add_argument("method")
    p_api.add_argument("path")
    p_api.add_argument("--body", default=None, help="JSON 字符串")
    p_api.add_argument("--query", action="append", default=[], help="k=v，可重复")
    p_api.set_defaults(func=_cmd_api)

    p_items = sub.add_parser("items", help="items：list/create/delete")
    it_sub = p_items.add_subparsers(dest="items_cmd")
    it_list = it_sub.add_parser("list")
    it_list.add_argument("--page", type=int, default=1)
    it_list.add_argument("--page-size", type=int, default=20)
    it_list.add_argument("--keyword", default=None)
    it_list.set_defaults(func=lambda a: _print_json(_client(a).list_items(a.page, a.page_size, a.keyword)))
    it_create = it_sub.add_parser("create")
    it_create.add_argument("name")
    it_create.add_argument("--description", default=None)
    it_create.set_defaults(func=lambda a: _print_json(_client(a).create_item(a.name, a.description)))
    it_del = it_sub.add_parser("delete")
    it_del.add_argument("id")
    it_del.set_defaults(func=lambda a: _print_json(_client(a).delete_item(a.id)))
    p_items.set_defaults(func=lambda a: (p_items.print_help(), 2)[1])

    p_up = sub.add_parser("upload", help="两步上传文件：upload FILE [--file-type MIME]")
    p_up.add_argument("file")
    p_up.add_argument("--file-type", default=None)
    p_up.set_defaults(func=lambda a: _print_json(_client(a).upload_file(a.file, file_type=a.file_type)))

    p_inv = sub.add_parser("invoke", help="调云函数：invoke CODE [--input JSON]")
    p_inv.add_argument("code")
    p_inv.add_argument("--input", default=None)
    p_inv.set_defaults(func=_cmd_invoke)

    args = parser.parse_args(argv)
    # 环境变量兜底（selftest 也依赖这里解析后的值）
    args.api_key = args.api_key or os.environ.get("OND_API_KEY")
    args.token = args.token or os.environ.get("OND_TOKEN")
    args.username = args.username or os.environ.get("OND_USERNAME")
    args.password = args.password or os.environ.get("OND_PASSWORD")

    if not getattr(args, "func", None):
        parser.print_help()
        return 2
    try:
        out = args.func(args)
        return out if isinstance(out, int) else 0
    except OndError as e:
        err = e.to_dict()
        print(json.dumps({"ok": False, "error": err}, ensure_ascii=False), file=sys.stderr)
        return 1


def _client(a):
    c = Ond(base=a.base, api_key=a.api_key, token=a.token)
    if not c.api_key and not c.token and a.username:
        c.login(a.username, a.password)
    return c


def _print_json(obj):
    print(json.dumps(obj, ensure_ascii=False, indent=2))
    return 0


def _cmd_api(a):
    params = {}
    for item in a.query or []:
        if "=" in item:
            k, v = item.split("=", 1)
            params[k] = v
    body = json.loads(a.body) if a.body else None
    r = _client(a).request(a.method.upper(), a.path, params=params or None, json_body=body)
    return _print_json(r)


def _cmd_invoke(a):
    inp = json.loads(a.input) if a.input else None
    return _print_json(_client(a).invoke(a.code, inp))


if __name__ == "__main__":
    sys.exit(main())