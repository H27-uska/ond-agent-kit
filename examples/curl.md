# curl 示例

```bash
BASE="https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh"
export OND_API_KEY="..."

curl -s "$BASE/api/health"
curl -s -H "X-API-Key: $OND_API_KEY" "$BASE/api/items?page=1&pageSize=5"
curl -s -H "X-API-Key: $OND_API_KEY" "$BASE/api/tables/orders/records?page=1&pageSize=20"
curl -s -X POST "$BASE/api/tables/orders/records" \
  -H "X-API-Key: $OND_API_KEY" -H "Content-Type: application/json" \
  -d '{"data":{"order_no":"A-001"}}'
```

注意：API Key 只能放在 `X-API-Key` 请求头，不能放 `Authorization`。
