"""OND Python SDK 最小示例：匿名检查 + 可选凭证读写。"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "sdk"))
from ond import Ond, OndError

c = Ond()
try:
    print("health:", c.get("/api/health"))
    if c.api_key or c.token:
        items = c.list_items(page=1, page_size=5)
        print("items:", items)
        created = c.create_item("kit_demo", "ond-agent-kit quickstart; safe to delete")
        print("created:", created)
        c.delete_item(created["id"])
        print("cleaned")
    else:
        print("未设置 OND_API_KEY / OND_TOKEN，已跳过读写示例")
except OndError as e:
    print("OND error:", e.status, e.code, e.message, "requestId=", e.request_id)
    raise
