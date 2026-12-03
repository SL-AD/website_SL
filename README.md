# 『CN』黄埔军校测试服 · 官方网站

一个可以直接托管到 **Cloudflare Pages** 的完整站点：

- 账号注册 / 登录 / 修改用户名；支持 **GitHub / Google 第三方登录**，已注册用户可在「我的账号」绑定 / 解绑
- 意见反馈：提交时需填写 Steam64 ID，后台可查看并标记处理
- 个人头像：账号页可设置图片 URL 或 emoji，导航与评论同步显示
- 服务器图标：后台「服务器」标签可逐个设置图标 URL，卡片与详情页展示
- 加载动画：启动闪屏、顶部进度条、列表逐项入场动画
- 邮箱验证已关闭（注册即可用；后台可手动标记验证状态）
- 公告系统：**普通公告**（只在公告页与服务器页显示）+ **紧急公告**（全站顶部常驻红色横幅）
- 更新日志：按时间倒序，一篇一篇往下看（支持 `**加粗**` 与换行）
- 评论：公告 / 更新 / 服务器页均可评论，支持删除自己的评论
- 后台：用户管理（封禁 / 禁言 / 角色调整）、公告管理、更新管理、服务器管理
- 服务器独立页面：介绍 + 实时在线人数/版本/标签
- 服务器查询：代理 `servers.scpslgame.cn` 后端，支持 IP / 名称 / 服务器 ID

技术栈：**Cloudflare Pages（静态前端）+ Pages Functions（API）+ D1（SQLite）**
前端零构建（原生 HTML/CSS/JS），后端为单个 Functions 路由文件。

---

## 目录结构

```
server-site/
├─ public/                 # 静态前端（Pages 输出目录）
│  ├─ index.html
│  ├─ app.js               # SPA：路由 + 全部页面
│  └─ styles.css           # 深色「高级感」主题
├─ functions/api/[[path]].js  # 全部 API（认证/公告/更新/评论/服务器/查询/后台）
├─ migrations/0001_init.sql   # D1 建表
├─ seed.sql                   # 初始服务器与示例内容
├─ wrangler.toml              # Pages + D1 绑定
└─ README.md
```

---

## 部署到 Cloudflare（推荐流程）

### 1. 创建 D1 数据库

Cloudflare 控制台 → **Workers & Pages → D1** → Create database，例如 `huangpu`。
记下 **Database ID**，填入 `wrangler.toml` 的 `database_id`。

或用 CLI：

```bash
npm i -g wrangler
wrangler login
wrangler d1 create huangpu
```

### 2. 初始化表结构

控制台 D1 的 Console 里依次执行 `migrations/0001_init.sql` 与 `seed.sql`，或：

```bash
wrangler d1 execute huangpu --file migrations/0001_init.sql
wrangler d1 execute huangpu --file seed.sql
```

### 3. 推到 GitHub

```bash
cd server-site
git init
git add .
git commit -m "feat: huangpu site"
git branch -M main
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

### 4. Cloudflare Pages 连接仓库

- Framework preset：**None**
- Build command：**留空**
- Build output directory：`public`
- Settings → Functions → **D1 database bindings**：Variable name `DB`，选择第 1 步的数据库

保存并部署即可。

### 5. 首次使用

打开站点 → 注册 → **第一个注册的账号自动成为持有者（owner）**。
之后所有封禁/禁言/角色调整都在 `/admin`（导航栏「后台」）。

---

## API 摘要

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` | 注册（首个账号 = owner） |
| POST | `/api/auth/login` | 登录 |
| POST | `/api/auth/logout` | 退出 |
| GET | `/api/auth/me` | 当前用户 |
| PATCH | `/api/auth/me` | 修改用户名 / 密码 |
| GET | `/api/announcements?kind=normal\|emergency\|all` | 公告列表 |
| POST/PATCH/DELETE | `/api/announcements[/:id]` | 公告管理（管理员） |
| GET | `/api/posts` / `/api/posts/:slug` | 更新列表 / 详情 |
| POST/PATCH/DELETE | `/api/posts[/:slug]` | 更新管理（管理员） |
| GET/POST | `/api/comments` | 评论（禁言账号禁止发表） |
| DELETE | `/api/comments/:id` | 删除评论（本人或管理员） |
| GET | `/api/servers` / `/api/servers/:slug` | 服务器列表 / 详情 |
| GET | `/api/query?q=` | 服务器查询（代理 scpslgame.cn） |
| GET | `/api/admin/users` | 用户列表（管理员） |
| PATCH | `/api/admin/users/:id` | 封禁 / 禁言 / 角色（角色仅 owner） |
| GET | `/api/stats` | 站点统计 |

## 权限模型

- **owner（持有者）**：全部权限；可任命管理员、封禁/禁言任何人（不能封禁自己之外的持有者导致无人持有）。
- **admin（管理员）**：封禁 / 禁言普通用户与管理员、发布公告与更新、管理服务器。
- **user**：评论、修改自己的用户名与密码。
- **封禁**：立即删除该用户所有会话（强制下线），登录与所有写操作都会被拒绝。
- **禁言**：可正常登录浏览，但发表评论返回 403。

## 安全说明

- 密码使用 PBKDF2-SHA256（120000 次迭代 + 随机盐）存储。
- 会话使用随机 32 字节 token，数据库只存其 SHA-256，Cookie 为 `HttpOnly; Secure; SameSite=Lax`，30 天过期。
- 所有用户输入在写入前截断长度，在渲染时做 HTML 转义。
- 查询接口只做只读代理，并带 30 秒边缘缓存。


## 公告 / 更新 / 服务器介绍 富文本语法

与 SCP:SL(TMP) 一致，可在后台直接写标签：

| 标签 | 作用 | 示例 |
|---|---|---|
| `<color=#RRGGBB>` / `<color=red>` | 颜色 | `<color=#00E5FF>青色</color>` |
| `<size=数字>` | 字号（8–72） | `<size=15>小字</size>` |
| `<b> <i> <u> <s>` | 粗体 / 斜体 / 下划线 / 删除线 | `<b>加粗</b>` |
| `<mark>` | 高亮 | `<mark>重点</mark>` |
| `<br>` | 换行 | `第一行<br>第二行` |
| `<align=center>` | 对齐 | `<align=center>居中</align>` |
| `<indent=数字>` | 缩进 | `<indent=2>缩进</indent>` |

- 直接写 `\n`（反斜杠 n）或真实换行都会渲染成换行；
- 未闭合标签会自动补齐，非法颜色/字号会被丢弃（防 XSS）；
- 评论保持纯文本，不支持标签（防滥用）。
