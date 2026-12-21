// 用法：OND_API_KEY=... node examples/node_quickstart.js
const { UniversalBackend } = require('../sdk/universal-backend-sdk.min.js');

const BASE = process.env.OND_BASE || 'https://4kfgxp0wneu9n.aiforce.cloud/app/app_17dysd92gkh';

(async () => {
  const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
  console.log('health:', health);

  if (!process.env.OND_API_KEY) {
    console.log('未设置 OND_API_KEY，已跳过读写示例');
    return;
  }
  const ub = new UniversalBackend({ baseURL: BASE, apiKey: process.env.OND_API_KEY });
  const list = await ub.table('替换为你的表code').list({ page: 1, pageSize: 5 });
  console.log('records:', list);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
