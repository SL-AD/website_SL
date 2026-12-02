# 当前线上部署信息（Cloudflare Workers 单文件模式）

官方地址：**https://huangpujunxiao.us.ci**

| 项目 | 值 |
|---|---|
| Worker 名称 | `huangpu-site` |
| Worker 入口 | `worker.js`（由 `tools/build-worker.py` 生成，静态资源内嵌） |
| D1 数据库 | `huangpu-site-db`（`2306b162-76bc-492f-8ebb-9cacbdf11fe8`） |
| D1 绑定名 | `DB` |
| 自定义域名 | `huangpujunxiao.us.ci`（zone `6cfe4a1f7dc3ac3fc0f393c2b15a0e75`） |
| workers.dev | `huangpu-site.aaashengkapifa.workers.dev` |

## 更新流程（改代码后）

```bash
cd server-site
python3 tools/build-worker.py      # 生成 worker.js

# 上传 Worker（需要 CF API Token：Workers Scripts:Edit + D1:Edit）
curl -X PUT "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/workers/scripts/huangpu-site" \
  -H "Authorization: Bearer <TOKEN>" \
  -F 'metadata={"main_module":"worker.js","compatibility_date":"2025-01-01","bindings":[{"type":"d1","name":"DB","id":"2306b162-76bc-492f-8ebb-9cacbdf11fe8"}]};type=application/json' \
  -F 'worker.js=@worker.js;type=application/javascript+module'
```

> 沙箱内 DNS 无法解析 api.cloudflare.com，可加 `--resolve api.cloudflare.com:443:104.16.132.229`。

## 数据库

- 结构：`migrations/0001_init.sql`
- 初始数据：`seed.sql`
- 执行方式：Cloudflare D1 Console 粘贴 SQL，或
  ```bash
  curl -X POST "https://api.cloudflare.com/client/v4/accounts/<A>/d1/database/<DB>/query" \
    -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" \
    -d '{"sql":"SELECT 1"}'
  ```

## 首个账号

打开站点注册的第一个账号会自动成为 **owner（持有者）**，之后在导航栏「后台」管理用户、公告、更新与服务器。

## 也可以改用 Pages

仓库本身仍然是 Pages 结构（`public/` + `functions/`）。如果以后想用 Pages：
- 连接 Git 仓库 → Framework None → Build command 留空 → Output `public`
- 绑定 D1 `DB` 后即可；届时可把自定义域名切回 Pages 项目。
