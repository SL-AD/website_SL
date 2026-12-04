/* 『CN』黄埔军校测试服 官方网站 —— 原生 SPA（无构建依赖） */

const $app = document.getElementById("app");

const state = {
  user: null,
  emergency: [],
  stats: null,
  settings: {},
  providers: {},
  unread: 0,
  systemUnread: 0,
  directUnread: 0,
  chatTimer: null,
  adminTab: "users",
};

/* ---------------- 外观 / 背景 ---------------- */

const BG_PRESETS = {
  aurora: "radial-gradient(1200px 700px at 15% -10%, rgba(0,229,255,.22), transparent 60%), radial-gradient(1000px 600px at 90% 0%, rgba(139,92,246,.24), transparent 55%), radial-gradient(900px 700px at 50% 120%, rgba(255,110,199,.16), transparent 60%), linear-gradient(160deg, #0a0f1c, #07080d 55%, #0b0a16)",
  ocean: "radial-gradient(1100px 700px at 20% 0%, rgba(0,180,255,.28), transparent 60%), radial-gradient(900px 600px at 85% 15%, rgba(0,255,200,.16), transparent 55%), linear-gradient(160deg, #04121c, #051019 60%, #06131a)",
  violet: "radial-gradient(1100px 700px at 15% 0%, rgba(139,92,246,.32), transparent 60%), radial-gradient(900px 600px at 90% 20%, rgba(255,110,199,.2), transparent 55%), linear-gradient(160deg, #0d0a1a, #0a0912 60%, #120a1c)",
  sunset: "radial-gradient(1100px 700px at 15% 0%, rgba(255,140,60,.26), transparent 60%), radial-gradient(900px 600px at 85% 20%, rgba(255,80,120,.22), transparent 55%), linear-gradient(160deg, #170d0a, #120a0c 60%, #1a0d12)",
  mono: "linear-gradient(160deg, #0c0d12, #07080d 60%, #0a0b10)",
};

const DEFAULT_SETTINGS = {
  background_type: "preset",
  background_value: "aurora",
  background_dim: "0.45",
  background_blur: "0",
  glass_blur: "18",
  glass_alpha: "0.55",
};

function applySettings(raw) {
  const cfg = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  const root = document.documentElement;
  const type = cfg.background_type || "preset";
  const value = cfg.background_value || "aurora";

  if (type === "image" && value) {
    root.style.setProperty("--bg-image", `url("${value.replace(/"/g, "")}")`);
  } else if (type === "color" && value) {
    root.style.setProperty("--bg-image", "none");
    document.body.style.backgroundColor = value;
  } else if (type === "preset" && BG_PRESETS[value]) {
    root.style.setProperty("--bg-image", BG_PRESETS[value]);
    document.body.style.backgroundColor = "";
  } else {
    root.style.setProperty("--bg-image", "none");
  }

  const dim = Math.min(0.9, Math.max(0, Number(cfg.background_dim) || 0));
  const photoBlur = Math.min(40, Math.max(0, Number(cfg.background_blur) || 0));
  const glassBlur = Math.min(48, Math.max(0, Number(cfg.glass_blur) || 0));
  const glassAlpha = Math.min(0.95, Math.max(0.32, Number(cfg.glass_alpha) || 0.55));

  root.style.setProperty("--bg-dim", String(dim));
  root.style.setProperty("--bg-photo-blur", `${photoBlur}px`);
  root.style.setProperty("--glass-blur", `${glassBlur}px`);
  root.style.setProperty("--glass-alpha", String(glassAlpha));
}

async function loadUnread() {
  if (!state.user) { state.unread = 0; state.systemUnread = 0; state.directUnread = 0; return; }
  try {
    const d = await api("/messages/unread");
    state.unread = d.unread || 0;
    state.systemUnread = d.system || 0;
    state.directUnread = d.direct || 0;
  } catch {
    state.unread = 0; state.systemUnread = 0; state.directUnread = 0;
  }
}

async function loadProviders() {
  try { state.providers = await api("/auth/providers"); }
  catch { state.providers = {}; }
}

async function loadSettings() {
  try {
    const data = await api("/settings");
    state.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  } catch {
    state.settings = { ...DEFAULT_SETTINGS };
  }
  applySettings(state.settings);
}

/* ---------------- 基础 ---------------- */

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function rich(text) {
  let out = esc(text);
  out = out.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  out = out.replace(/`([^`]+)`/g, '<code class="mono">$1</code>');
  out = out.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener" style="color:var(--accent)">$1</a>');
  return out;
}

/* ---- SCP:SL / TMP 风格富文本（<color=#f00> <size=15> <b> <i> <u> <s> <br> <align=center>） ---- */

const SL_TAGS = new Set(["color", "size", "b", "i", "u", "s", "br", "mark", "align", "indent"]);
const SL_COLOR_NAMES = new Set(["red","green","blue","yellow","orange","purple","pink","white","black","gray","grey","cyan","magenta","lime","lightblue","gold","silver","brown","teal","navy","maroon","olive","aqua","fuchsia","darkred","darkblue","crimson","tomato","salmon","khaki","plum","orchid","violet","indigo"]);

function slEscapeText(text) {
  return esc(text).replace(/\n/g, "<br>");
}

function slOpenTag(tag, value) {
  if (tag === "color") {
    const v = String(value || "").trim();
    if (/^#[0-9a-f]{3,8}$/i.test(v)) return `<span style="color:${v}">`;
    if (/^[a-z]+$/i.test(v) && SL_COLOR_NAMES.has(v.toLowerCase())) return `<span style="color:${v.toLowerCase()}">`;
    return null;
  }
  if (tag === "size") {
    const n = parseInt(String(value || ""), 10);
    if (!Number.isFinite(n)) return null;
    const px = Math.min(72, Math.max(8, n));
    return `<span style="font-size:${px}px;line-height:1.6">`;
  }
  if (tag === "align") {
    const v = String(value || "").toLowerCase();
    if (!["left", "center", "right", "justify"].includes(v)) return null;
    return `<span style="display:block;text-align:${v}">`;
  }
  if (tag === "indent") {
    const n = parseInt(String(value || "0"), 10);
    if (!Number.isFinite(n)) return null;
    const em = Math.min(20, Math.max(0, n));
    return `<span style="display:inline-block;padding-left:${em}em">`;
  }
  if (tag === "b") return "<b>";
  if (tag === "i") return "<i>";
  if (tag === "u") return "<u>";
  if (tag === "s") return "<s>";
  if (tag === "mark") return "<mark>";
  return null;
}

function slRich(input) {
  // 换行兼容：真实换行、\n（反斜杠 n）、/n（用户常写的斜杠 n）都转成换行
  // 先把 URL 里的 / 临时替换掉，避免 /news 之类被误伤
  let raw = String(input ?? "").replace(/\r\n/g, "\n");
  raw = raw.replace(/(https?:\/\/[^\s]+)/g, (m) => m.replace(/\//g, "\u0001"));
  raw = raw.replace(/\\n/g, "\n").replace(/\/n/g, "\n");
  raw = raw.replace(/\u0001/g, "/");
  const re = /<(\/?)(color|size|b|i|u|s|br|mark|align|indent)(?:=([^>]*))?>/gi;
  const stack = [];
  let out = "";
  let last = 0;
  let m;

  const closeFor = (tag) => (tag === "br" ? "" : tag === "b" ? "</b>" : tag === "i" ? "</i>" : tag === "u" ? "</u>" : tag === "s" ? "</s>" : tag === "mark" ? "</mark>" : "</span>");

  while ((m = re.exec(raw))) {
    out += slEscapeText(raw.slice(last, m.index));
    last = m.index + m[0].length;

    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    const value = m[3];

    if (tag === "br") { out += "<br>"; continue; }

    if (!closing) {
      const open = slOpenTag(tag, value);
      if (open) { out += open; stack.push(tag); }
      continue;
    }

    // 关闭标签：找到最近的同名标签，关闭其上的所有标签
    const idx = stack.lastIndexOf(tag);
    if (idx === -1) continue;
    while (stack.length > idx) {
      out += closeFor(stack.pop());
    }
  }

  out += slEscapeText(raw.slice(last));
  while (stack.length) out += closeFor(stack.pop());
  return out;
}

function slPlain(input) {
  // 摘要/卡片用纯文本：标签剥掉，/n、\n、真实换行都压成空格
  let s = String(input ?? "").replace(/\r\n/g, "\n");
  s = s.replace(/(https?:\/\/[^\s]+)/g, (m) => m.replace(/\//g, "\u0001"));
  s = s.replace(/\\n/g, " ").replace(/\/n/g, " ");
  s = s.replace(/\u0001/g, "/");
  return s
    .replace(/<\/?[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function avatarHTML(user, size = 32) {
  const a = (user && user.avatar) || "";
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px`;
  if (/^https?:\/\//i.test(a)) {
    return `<span class="avatar" style="${style}"><img src="${esc(a)}" alt="" loading="lazy"/></span>`;
  }
  const text = a || String((user && user.username) || "?").slice(0, 1).toUpperCase();
  return `<span class="avatar" style="${style}">${esc(text)}</span>`;
}

function serverIconHTML(server, size = 44) {
  if (server && server.icon) {
    return `<img class="server-icon" style="width:${size}px;height:${size}px" src="${esc(server.icon)}" alt="" loading="lazy"/>`;
  }
  return `<span class="server-icon fallback" style="width:${size}px;height:${size}px;background:linear-gradient(135deg, ${esc(server && server.accent || "#00E5FF")}, #8b5cf6)">${esc(((server && server.name) || "?").slice(0, 1))}</span>`;
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function toast(message, type = "ok") {
  const wrap = document.querySelector(".toast-wrap") || (() => {
    const w = document.createElement("div");
    w.className = "toast-wrap";
    document.body.appendChild(w);
    return w;
  })();
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

let _pendingCalls = 0;

function setProgress(on) {
  const el = document.getElementById("progress");
  if (el) el.classList.toggle("on", !!on);
}

function clearBusyButton() {
  const btn = state._busyBtn;
  if (btn) {
    btn.classList.remove("loading");
    state._busyBtn = null;
  }
}

async function api(path, options = {}) {
  _pendingCalls++;
  setProgress(true);
  try {
    const res = await fetch("/api" + path, {
      credentials: "include",
      headers: { "content-type": "application/json" },
      ...options,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
    return data;
  } finally {
    _pendingCalls = Math.max(0, _pendingCalls - 1);
    if (_pendingCalls === 0) {
      setProgress(false);
      clearBusyButton();
    }
  }
}

function animateLists(root) {
  const scope = root || document;
  const nodes = scope.querySelectorAll(
    ".grid > *, .feed > *, .stack > .ann, .result, .comment, .table tbody tr, #admin-body > .card"
  );
  let i = 0;
  nodes.forEach((el) => {
    if (el.dataset.revealed) return;
    el.dataset.revealed = "1";
    el.style.setProperty("--i", String(Math.min(i, 14)));
    el.classList.add("reveal");
    i++;
  });
}

function go(path) {
  location.hash = "#" + path;
}

function parseRoute() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [pathPart, queryPart] = raw.split("?");
  const segments = pathPart.split("/").filter(Boolean);
  return { segments, query: new URLSearchParams(queryPart || "") };
}

/* ---------------- 启动 ---------------- */

document.addEventListener("submit", (e) => {
  const btn = e.target.querySelector('button[type="submit"]');
  if (btn) {
    state._busyBtn = btn;
    btn.classList.add("loading");
  }
}, true);

async function boot() {
  try {
    const me = await api("/auth/me");
    state.user = me.user;
  } catch { state.user = null; }

  await Promise.all([refreshEmergency(), refreshStats(), loadSettings(), loadProviders(), loadUnread()]);

  window.addEventListener("hashchange", render);
  setInterval(() => { refreshEmergency(); }, 60000);

  render();

  const splash = document.getElementById("splash");
  if (splash) {
    setTimeout(() => splash.classList.add("hide"), 250);
    setTimeout(() => splash.remove(), 900);
  }
}

async function refreshEmergency() {
  try {
    const data = await api("/announcements?kind=emergency");
    state.emergency = (data.announcements || []).slice(0, 1);
    const banner = document.getElementById("emergency-banner");
    if (banner) banner.outerHTML = emergencyHTML();
  } catch { state.emergency = []; }
}

async function refreshStats() {
  try { state.stats = await api("/stats"); } catch { state.stats = null; }
}

function emergencyHTML() {
  if (!state.emergency.length) return '<div id="emergency-banner"></div>';
  const a = state.emergency[0];
  return `<div id="emergency-banner" class="emergency">
    <span class="tag">紧急公告</span>
    <span class="msg"><b>${esc(a.title)}</b> · ${esc(String(a.body).replace(/\n/g, " "))}</span>
  </div>`;
}

/* ---------------- 骨架 ---------------- */

function navHTML() {
  const { segments } = parseRoute();
  const active = (name) => (name === "" ? (!segments.length ? "active" : "") : segments[0] === name ? "active" : "");
  const user = state.user;

  return `<header class="nav"><div class="nav-inner">
    <a class="brand" href="#/">
      <span class="mark">黄</span>
      <span>黄埔军校<small>HUANGPU TEST SERVER</small></span>
    </a>
    <nav class="nav-links">
      <a class="nav-link ${active("")}" href="#/">首页</a>
      <a class="nav-link ${active("servers")}" href="#/servers">服务器</a>
      <a class="nav-link ${active("news")}" href="#/news">更新</a>
      <a class="nav-link ${active("announcements")}" href="#/announcements">公告</a>
      <a class="nav-link ${active("query")}" href="#/query">查询</a>
      <a class="nav-link ${active("feedback")}" href="#/feedback">反馈</a>
      <a class="nav-link ${active("submit")}" href="#/submit">投稿</a>
      ${user ? `<a class="nav-link ${active("messages")}" href="#/messages" id="nav-messages">私信${state.unread > 0 ? ` <span class="pill bad" id="nav-unread" style="padding:0 7px">${state.unread}</span>` : ""}</a>` : ""}
      ${user ? `<div class="nav-user">
          <a class="nav-link ${active("account")}" href="#/account">
            ${avatarHTML(user, 32)}
          </a>
          ${user.role !== "user" ? `<a class="nav-link ${active("admin")}" href="#/admin">后台</a>` : ""}
          <button class="btn sm ghost" data-action="logout">退出</button>
        </div>` : `<div class="nav-user">
          <a class="btn sm ghost" href="#/login">登录</a>
          <a class="btn sm primary" href="#/register">注册</a>
        </div>`}
    </nav>
  </div></header>`;
}

function shell(content) {
  return `<div class="grid-layer"></div>${emergencyHTML()}${navHTML()}<main class="wrap">${content}</main>
  <footer class="footer">
    <div>『CN』黄埔军校测试服 · QQ 群 <b>821197480</b> · 服务器 <b>43.226.58.245:43105</b></div>
    <div class="mt-2">本站由社区维护 · 服务器数据来自官方列表实时同步</div>
  </footer>`;
}

function loading() {
  return `<div class="stack"><div class="skeleton"></div><div class="skeleton"></div></div>`;
}

/* ---------------- 视图 ---------------- */

async function viewHome() {
  const [postsData, annData, serversData] = await Promise.all([
    api("/posts"),
    api("/announcements?kind=normal"),
    api("/servers"),
  ]);

  const servers = serversData.servers || [];
  const posts = postsData.posts || [];
  const anns = (annData.announcements || []).slice(0, 3);
  const s = state.stats || {};

  return `
  <section class="hero">
    <span class="eyebrow">SCP: SECRET LABORATORY · EXILED 9.15.3</span>
    <h1>在<span class="grad">黄埔军校</span>，<br/>体验被重写过的收容失效。</h1>
    <p>特殊角色、原创玩法、Area-02 实验武器与完整的等级/称号/CDK 体系。VT 接管开局，实时公告与更新日志都在这里。</p>
    <div class="hero-actions">
      <a class="btn primary" href="#/query">查询服务器</a>
      <a class="btn" href="#/news">浏览更新日志</a>
      ${state.user ? "" : `<a class="btn ghost" href="#/register">注册账号参与评论</a>`}
    </div>
  </section>

  <section class="section">
    <div class="grid stats">
      ${statCard("在线服务器", (s.servers ?? servers.length), "个")}
      ${statCard("注册玩家", s.users ?? 0, "人")}
      ${statCard("更新文章", s.posts ?? posts.length, "篇")}
      ${statCard("玩家评论", s.comments ?? 0, "条")}
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>服务器</h2><a class="hint" href="#/servers">全部服务器 →</a></div>
    <div class="grid two">
      ${servers.slice(0, 2).map(serverCard).join("") || '<div class="empty">暂无服务器</div>'}
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>最新更新</h2><a class="hint" href="#/news">全部更新 →</a></div>
    <div class="feed">
      ${posts.slice(0, 3).map(feedItem).join("") || '<div class="empty">还没有更新内容</div>'}
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>公告</h2><a class="hint" href="#/announcements">全部公告 →</a></div>
    <div class="stack">
      ${anns.map(annItem).join("") || '<div class="empty">暂无公告</div>'}
    </div>
  </section>`;
}

function statCard(label, value, unit) {
  return `<div class="card"><div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">${label}</div>
    <div style="font-size:30px;font-weight:800;margin-top:6px">${esc(value)}<span class="dim" style="font-size:14px;font-weight:500;margin-left:4px">${unit}</span></div></div>`;
}

function serverCard(server) {
  const tags = String(server.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
  return `<a class="card hover server-card" href="#/servers/${esc(server.slug)}" style="--accent:${esc(server.accent || "#00E5FF")}">
    <div class="top">${serverIconHTML(server, 40)}<span class="dot"></span><h3>${esc(server.name)}</h3></div>
    <div class="addr mono">${esc(server.address)}:${esc(server.port)}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${tags.slice(0, 4).map((t) => `<span class="pill">${esc(t)}</span>`).join("")}
    </div>
    <div class="muted" style="font-size:13.5px;line-height:1.7;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(slPlain(server.description || ""))}</div>
  </a>`;
}

function feedItem(post) {
  return `<a class="feed-item" href="#/news/${esc(post.slug)}">
    <div class="feed-meta"><span>${fmtDate(post.created_at)}</span><span>·</span><span>更新日志</span></div>
    <h3>${esc(post.title)}</h3>
    <p>${esc(slPlain(post.excerpt || "").slice(0, 140))}…</p>
  </a>`;
}

function annItem(a) {
  const isEmergency = a.kind === "emergency";
  return `<article class="ann ${isEmergency ? "emergency-ann" : ""}">
    <span class="badge">${isEmergency ? "紧急" : a.pinned ? "置顶" : "公告"}</span>
    <div>
      <h3>${esc(a.title)}</h3>
      <p class="sl-rich">${slRich(a.body)}</p>
      <div class="dim mt-2" style="font-size:12px">${fmtDate(a.created_at)}</div>
    </div>
  </article>`;
}

async function viewServers() {
  const data = await api("/servers");
  const servers = data.servers || [];
  return `<div class="page-head"><h1>服务器</h1><p>每个服务器都有独立页面，展示介绍、实时状态与评论。</p></div>
    <div class="grid two">${servers.map(serverCard).join("") || '<div class="empty">暂无服务器</div>'}</div>`;
}

async function viewServer(slug) {
  const data = await api(`/servers/${encodeURIComponent(slug)}`);
  const server = data.server;

  let live = null;
  try {
    const q = await api(`/query?q=${encodeURIComponent(server.address)}`);
    live = (q.results || []).find((r) => r.ip === server.address && Number(r.port) === Number(server.port)) || null;
  } catch { live = null; }

  const tags = String(server.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
  const players = live?.players || "未知";

  return `<div class="page-head">
      <span class="eyebrow">SERVER</span>
      <h1 style="margin-top:10px">${esc(server.name)}</h1>
      <p class="mono">${esc(server.address)}:${esc(server.port)}</p>
    </div>
    <div class="grid two">
      <div class="card stack">
        <div class="between">
          <div style="display:flex;gap:10px;align-items:center">
            <span class="dot ${live ? "" : "off"}"></span>
            <b>${live ? "在线" : "未查询到状态"}</b>
          </div>
          <span class="pill ${live ? "ok" : ""}">${esc(players)}</span>
        </div>
        <div class="muted sl-rich" style="line-height:1.85">${slRich(server.description || "")}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${tags.map((t) => `<span class="pill">${esc(t)}</span>`).join("")}</div>
        <div class="row mt-2">
          <button class="btn primary" data-copy="${esc(server.address + ":" + server.port)}">复制连接地址</button>
          <a class="btn" href="#/query?q=${encodeURIComponent(server.address)}">在服务器查询中查看</a>
        </div>
      </div>
      <div class="card stack">
        <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">实时信息</div>
        <div class="between"><span class="muted">版本</span><b>${esc(live?.version || "-")}</b></div>
        <div class="between"><span class="muted">插件服</span><b>${live ? (live.modded ? "是" : "否") : "-"}</b></div>
        <div class="between"><span class="muted">白名单</span><b>${live ? (live.whitelist ? "是" : "否") : "-"}</b></div>
        <div class="between"><span class="muted">服务器 ID</span><b class="mono">${esc(live?.serverId || "-")}</b></div>
        <div class="between"><span class="muted">原始名称</span><span class="muted" style="text-align:right;max-width:60%">${esc((live?.info || "").replace(/\n/g, " "))}</span></div>
      </div>
    </div>
    <section class="section">
      <div class="section-head"><h2>评论</h2><span class="hint">文明发言，违者禁言</span></div>
      ${commentsSection("server", server.id)}
    </section>`;
}

async function viewNews() {
  const data = await api("/posts");
  const posts = data.posts || [];
  return `<div class="page-head"><h1>更新日志</h1><p>按时间倒序，一篇一篇往下看。</p></div>
    <div class="feed">${posts.map(feedItem).join("") || '<div class="empty">暂无更新</div>'}</div>`;
}

async function viewPost(slug) {
  const data = await api(`/posts/${encodeURIComponent(slug)}`);
  const p = data.post;
  return `<div class="page-head">
      <a class="hint" href="#/news">← 返回更新列表</a>
      <h1 style="margin-top:12px">${esc(p.title)}</h1>
      <p>${fmtDate(p.created_at)}${p.updated_at ? " · 更新于 " + fmtDate(p.updated_at) : ""}</p>
    </div>
    <article class="card sl-rich" style="line-height:1.95;font-size:15.5px">${slRich(p.body)}</article>
    <section class="section">
      <div class="section-head"><h2>评论</h2><span class="hint">${state.user ? "" : "登录后可评论"}</span></div>
      ${commentsSection("post", p.id)}
    </section>`;
}

async function viewAnnouncements() {
  const data = await api("/announcements");
  const list = data.announcements || [];
  const emergency = list.filter((a) => a.kind === "emergency");
  const normal = list.filter((a) => a.kind !== "emergency");

  return `<div class="page-head"><h1>公告</h1><p>紧急公告会在所有页面顶部常驻显示；普通公告只在这里与服务器页出现。</p></div>
    ${emergency.length ? `<div class="section" style="margin-top:0"><div class="section-head"><h2>紧急公告</h2></div>
      <div class="stack">${emergency.map(annItem).join("")}</div></div>` : ""}
    <div class="section">
      <div class="section-head"><h2>普通公告</h2></div>
      <div class="stack">${normal.map(annItem).join("") || '<div class="empty">暂无公告</div>'}</div>
    </div>`;
}

async function viewQuery(q) {
  return `<div class="page-head"><h1>服务器查询</h1><p>数据来自 servers.scpslgame.cn（自动代理，支持 IP / 名称 / 服务器 ID）。</p></div>
    <form class="card form" id="query-form">
      <div class="field"><label>关键词</label>
        <input class="input" id="query-input" placeholder="例如 43.226.58 或 黄埔" value="${esc(q || "")}" />
      </div>
      <div><button class="btn primary" type="submit">搜索</button></div>
    </form>
    <div class="section" id="query-results">${q ? loading() : ""}</div>`;
}

function oauthButtons() {
  const p = state.providers || {};
  const item = (key, label, icon, enabled, note) => enabled
    ? `<a class="btn" href="/api/auth/oauth/${key}">${icon} ${label}</a>`
    : `<button class="btn" type="button" disabled title="${esc(note)}">${icon} ${label}</button>`;

  return `<div class="stack" style="gap:12px">
    <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">第三方登录</div>
    <div class="row">
      ${item("github", "GitHub 登录", "🐙", p.github, "需要在 Worker 配置 GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET")}
      ${item("google", "Google 登录", "🔵", p.google, "需要在 Worker 配置 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET")}
    </div>
    <div class="hint">第三方登录会自动创建账号；已注册用户可在「我的账号」里绑定 / 解绑。</div>
  </div>`;
}

async function viewFeedback() {
  return `<div class="page-head"><h1>意见反馈</h1>
      <p>提交建议、Bug 或举报。需要填写你的 Steam64 ID，方便管理员定位账号。</p></div>
    <div class="grid two">
      <form class="card form" id="feedback-form">
        <div class="field"><label>Steam64 ID（必填）</label>
          <input class="input mono" name="steam_id" placeholder="76561198000000000" required pattern="7656119[0-9]{10}" />
          <div class="hint">17 位数字，7656119 开头；可在游戏内控制台输入 <code>info</code> 或 Steam 个人资料链接里找到。</div>
        </div>
        <div class="field"><label>联系方式（QQ / 邮箱，可选）</label><input class="input" name="contact" maxlength="120" /></div>
        <div class="field"><label>类型</label>
          <select class="input" name="category">
            <option value="suggestion">功能建议</option>
            <option value="bug">Bug 反馈</option>
            <option value="report">玩家举报</option>
            <option value="other">其它</option>
          </select>
        </div>
        <div class="field"><label>内容</label><textarea class="input" name="content" maxlength="2000" required placeholder="描述越具体越好：时间、服务器、角色、复现步骤…"></textarea></div>
        <button class="btn primary" type="submit">提交反馈</button>
        <p class="hint">提交后会进入后台，由管理员处理；处理结果不会自动通知。</p>
      </form>
      <div class="card stack">
        <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">怎么找 Steam64 ID</div>
        <div class="hint" style="line-height:1.9">
          1. 打开 Steam 个人资料 → 编辑资料 → 自定义 URL 旁的“Steam ID”；<br/>
          2. 或使用 steamid.io / steamidfinder 等工具转换；<br/>
          3. 服务器控制台执行 <code>list</code> 也会显示玩家 UserID。
        </div>
      </div>
    </div>`;
}

async function viewMessages() {
  if (!state.user) { go("/login"); return ""; }

  const [sysData, dmData] = await Promise.all([
    api("/messages").catch(() => ({ messages: [], unread: 0 })),
    api("/dm/threads").catch(() => ({ threads: [] })),
  ]);
  const sysUnread = sysData.unread || 0;
  const threads = dmData.threads || [];
  const rowStyle = "display:flex;gap:12px;align-items:center;text-decoration:none;color:inherit";

  return `<div class="page-head"><h1>私信</h1>
      <p>和站内玩家一对一聊天；反馈 / 投稿回复与禁言提醒都在「系统通知」里。</p></div>
    <div class="grid two" style="align-items:start">
      <div class="stack">
        <a class="card" style="${rowStyle}" href="#/messages/system">
          <span style="font-size:24px;width:40px;text-align:center">🔔</span>
          <div style="flex:1;min-width:0">
            <div class="between"><b>系统通知</b>${sysUnread ? `<span class="pill bad">${sysUnread}</span>` : ""}</div>
            <div class="hint">反馈回复 · 投稿回复 · 禁言提醒</div>
          </div>
        </a>
        ${threads.map((t) => `<a class="card" style="${rowStyle}" href="#/messages/u/${t.other_id}">
          ${avatarHTML({ username: t.username || `用户#${t.other_id}`, avatar: t.avatar }, 40)}
          <div style="flex:1;min-width:0">
            <div class="between">
              <b>${esc(t.username || `用户#${t.other_id}`)}</b>
              <span class="dim" style="font-size:12px">${fmtDate(t.created_at)}</span>
            </div>
            <div class="hint" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${t.sender_id === state.user.id ? "我：" : ""}${esc(t.body)}</div>
          </div>
          ${t.unread ? `<span class="pill bad">${t.unread}</span>` : ""}
        </a>`).join("") || `<div class="empty">还没有和其他玩家聊过天，右边搜索用户名开始。</div>`}
      </div>
      <div class="card form">
        <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">发起私聊</div>
        <form id="dm-search-form" class="form" style="margin:0">
          <div class="field"><label>搜索用户名或邮箱</label>
            <input class="input" name="q" placeholder="输入用户名…" autocomplete="off" /></div>
          <button class="btn primary" type="submit">搜索</button>
        </form>
        <div id="dm-search-results" class="stack"></div>
      </div>
    </div>`;
}

async function viewSystem() {
  if (!state.user) { go("/login"); return ""; }
  try { await api("/messages/read-all", { method: "POST" }); } catch { }
  state.unread = Math.max(0, state.unread - (state.systemUnread || 0));
  state.systemUnread = 0;

  const data = await api("/messages");
  const list = data.messages || [];
  const kindLabel = { feedback: "反馈回复", submission: "投稿回复", mute: "禁言提醒", system: "系统" };

  return `<div class="page-head"><h1>系统通知</h1>
      <p><a href="#/messages" style="color:var(--accent)">← 返回私信</a></p></div>
    <div class="stack">
      ${list.map((m) => `<div class="card">
        <div class="between" style="margin-bottom:8px">
          <b>${esc(m.title)}</b>
          <span class="dim" style="font-size:12px">${kindLabel[m.kind] ? `<span class="pill">${kindLabel[m.kind]}</span> ` : ""}${fmtDate(m.created_at)}</span>
        </div>
        <div style="white-space:pre-wrap;line-height:1.8;color:var(--muted)">${esc(m.body)}</div>
        ${m.related_type === "feedback"
          ? `<div style="margin-top:10px"><a class="btn sm ghost" href="#/feedback">再提交一条反馈</a></div>`
          : m.related_type === "submission"
            ? `<div style="margin-top:10px"><a class="btn sm ghost" href="#/submit">再提交一条投稿</a></div>`
            : ""}
      </div>`).join("") || '<div class="empty">暂无系统通知。</div>'}
    </div>`;
}

async function viewChat(userId) {
  if (!state.user) { go("/login"); return ""; }
  const data = await api(`/dm/${userId}`);
  const other = data.user || { username: `用户#${userId}` };
  const msgs = data.messages || [];

  return `<div class="page-head"><h1>与 ${esc(other.username)} 的私信</h1>
      <p><a href="#/messages" style="color:var(--accent)">← 返回私信</a></p></div>
    <div class="card stack" style="max-width:820px">
      <div id="chat-log" style="max-height:52vh;overflow:auto;display:flex;flex-direction:column;gap:8px">
        ${msgs.map(chatBubble).join("") || `<div class="empty">还没有消息，打个招呼吧。</div>`}
      </div>
      <form id="chat-form" class="form" style="margin:0">
        <div class="field"><label>发送消息</label>
          <textarea class="input" name="body" rows="2" maxlength="1000"
            placeholder="输入消息…（Enter 发送，Shift+Enter 换行）" required></textarea></div>
        <div><button class="btn primary" type="submit">发送</button></div>
      </form>
    </div>`;
}

function chatBubble(m) {
  const mine = state.user && m.sender_id === state.user.id;
  return `<div style="align-self:${mine ? "flex-end" : "flex-start"};max-width:76%">
    <div style="background:${mine ? "rgba(0,229,255,.16)" : "rgba(255,255,255,.06)"};border:1px solid ${mine ? "rgba(0,229,255,.35)" : "rgba(255,255,255,.1)"};border-radius:14px;padding:9px 13px;white-space:pre-wrap;line-height:1.6">${esc(m.body)}</div>
    <div class="dim" style="font-size:11px;text-align:${mine ? "right" : "left"};margin-top:3px">${fmtDate(m.created_at)}</div>
  </div>`;
}

async function viewSubmit() {
  return `<div class="page-head"><h1>意见投稿</h1>
      <p>投稿长篇建议、玩法设计或内容创意。管理员回复会发送到「私信」。</p></div>
    <div class="grid two">
      <form class="card form" id="submit-form">
        <div class="field"><label>Steam64 ID（必填）</label>
          <input class="input mono" name="steam_id" placeholder="76561198000000000" required pattern="7656119[0-9]{10}" />
        </div>
        <div class="field"><label>标题</label><input class="input" name="title" maxlength="120" required /></div>
        <div class="field"><label>内容</label><textarea class="input" name="content" maxlength="4000" required style="min-height:220px" placeholder="写清楚你的想法：玩法、数值、实现思路…"></textarea></div>
        <button class="btn primary" type="submit">提交投稿</button>
        <p class="hint">${state.user ? "已登录，回复会私信到你账号。" : "未登录也可以投稿，但无法收到私信回复；建议先登录。"}</p>
      </form>
      <div class="card stack">
        <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">说明</div>
        <div class="hint" style="line-height:1.9">
          · 投稿会进入后台，管理员处理后可回复；<br/>
          · 回复统一发送到「私信」；<br/>
          · 请勿提交违法或人身攻击内容。
        </div>
      </div>
    </div>`;
}

async function viewLogin() {
  return `<div class="page-head"><h1>登录</h1><p>支持邮箱密码与第三方账号登录。</p></div>
    <div class="card" style="max-width:520px;margin-bottom:18px">${oauthButtons()}</div>
    <form class="card form" id="login-form" style="max-width:460px">
      <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">邮箱登录</div>
      <div class="field"><label>邮箱</label><input class="input" name="email" type="email" required /></div>
      <div class="field"><label>密码</label><input class="input" name="password" type="password" required /></div>
      <button class="btn primary" type="submit">登录</button>
      <p class="hint">还没有账号？<a href="#/register" style="color:var(--accent)">注册</a></p>
    </form>`;
}

async function viewRegister() {
  return `<div class="page-head"><h1>注册</h1><p>可直接用第三方账号登录，也可以使用邮箱注册。</p></div>
    <div class="card" style="max-width:520px;margin-bottom:18px">${oauthButtons()}</div>
    <form class="card form" id="register-form" style="max-width:460px">
      <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">邮箱注册</div>
      <div class="field"><label>邮箱</label><input class="input" name="email" type="email" required /></div>
      <div class="field"><label>用户名</label><input class="input" name="username" required minlength="2" maxlength="20" /></div>
      <div class="field"><label>密码（至少 6 位）</label><input class="input" name="password" type="password" minlength="6" required /></div>
      <button class="btn primary" type="submit">创建账号</button>
      <p class="hint">已有账号？<a href="#/login" style="color:var(--accent)">登录</a></p>
    </form>`;
}

async function viewVerify(token) {
  if (!token) return `<div class="page-head"><h1>邮箱验证</h1><p>缺少验证令牌。</p></div>`;
  try {
    const data = await api(`/auth/verify?token=${encodeURIComponent(token)}`);
    return `<div class="page-head"><h1>邮箱验证成功</h1>
      <p>${esc(data.email)} 已验证，现在可以发表评论了。</p></div>
      <div class="row"><a class="btn primary" href="#/login">去登录</a><a class="btn" href="#/">返回首页</a></div>`;
  } catch (e) {
    return `<div class="page-head"><h1>邮箱验证失败</h1><p>${esc(e.message)}</p></div>
      <div class="row"><a class="btn" href="#/account">前往账号页重发</a><a class="btn ghost" href="#/">返回首页</a></div>`;
  }
}

async function viewAccount() {
  if (!state.user) { go("/login"); return ""; }
  const u = state.user;

  let bindings = [];
  try {
    const data = await api("/auth/bindings");
    bindings = data.bindings || [];
  } catch { bindings = []; }
  const linked = new Map(bindings.map((b) => [b.provider, b.created_at]));
  return `<div class="page-head"><h1>账号</h1><p>${esc(u.email)} · 注册于 ${fmtDate(u.created_at)}</p></div>
    <div class="grid two">
      <form class="card form" id="avatar-form">
        <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">头像</div>
        <div class="row" style="align-items:center">
          <div id="avatar-preview">${avatarHTML(u, 56)}</div>
          <div style="flex:1;min-width:200px">
            <input class="input" name="avatar" value="${esc(u.avatar || "")}" placeholder="https:// 图片地址，或 emoji / 1 个汉字" />
            <div class="row" style="margin-top:8px">
              ${["🐙", "🎖️", "🦊", "🐱", "🌸", "🫧", "⭐", "🦉", "🍥", "🧊"].map((e) => `<button type="button" class="btn sm" data-avatar="${e}">${e}</button>`).join("")}
            </div>
            <div class="hint-black" style="margin-top:10px">
              没有图床？可以先在 <a href="https://pictureurl.com/" target="_blank" rel="noopener">https://pictureurl.com/</a> 上传头像图片，再把图片直链粘贴到上面的输入框。
            </div>
          </div>
        </div>
        <button class="btn primary" type="submit">保存头像</button>
      </form>
      <form class="card form" id="username-form">
        <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">修改用户名</div>
        <div class="field"><label>新用户名</label><input class="input" name="username" value="${esc(u.username)}" minlength="2" maxlength="20" required /></div>
        <button class="btn primary" type="submit">保存</button>
      </form>
      <form class="card form" id="password-form">
        <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">修改密码</div>
        <div class="field"><label>当前密码</label><input class="input" name="currentPassword" type="password" required /></div>
        <div class="field"><label>新密码</label><input class="input" name="newPassword" type="password" minlength="6" required /></div>
        <button class="btn" type="submit">更新密码</button>
      </form>
    </div>
    <div class="card mt-4">
      <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">第三方账号绑定</div>
      <div class="stack mt-2" style="gap:12px">
        ${["github", "google"].map((provider) => {
          const name = provider === "github" ? "GitHub" : "Google";
          const icon = provider === "github" ? "🐙" : "🔵";
          const enabled = !!(state.providers || {})[provider];
          const isLinked = linked.has(provider);
          if (!enabled) {
            return `<div class="between"><div>${icon} ${name}<div class="hint">未配置（缺少 Client ID / Secret）</div></div><span class="pill">不可用</span></div>`;
          }
          return `<div class="between">
            <div>${icon} ${name}<div class="hint">${isLinked ? "已绑定 · " + fmtDate(linked.get(provider)) : "未绑定"}</div></div>
            ${isLinked
              ? `<button class="btn sm danger" data-unbind="${provider}">解绑</button>`
              : `<a class="btn sm primary" href="/api/auth/oauth/${provider}?bind=1">绑定</a>`}
          </div>`;
        }).join("")}
      </div>
    </div>
    ${u.muted_at ? `<div class="card mt-4" style="border-color:rgba(255,181,69,.4)">你已被禁言：${esc(u.mute_reason || "")}</div>` : ""}`;
}

async function viewAdmin() {
  if (!state.user || state.user.role === "user") { go("/"); return ""; }
  const isOwner = state.user.role === "owner";
  const tab = state.adminTab;

  return `<div class="page-head"><h1>后台</h1><p>当前身份：<b>${isOwner ? "持有者" : "管理员"}</b>。封禁会立即踢下线，禁言会阻止评论。</p></div>
    <div class="tabs">
      ${tabBtn("users", "用户", tab)}${tabBtn("announcements", "公告", tab)}${tabBtn("posts", "更新", tab)}${tabBtn("servers", "服务器", tab)}${tabBtn("feedback", "反馈", tab)}${tabBtn("submissions", "投稿", tab)}${tabBtn("appearance", "外观", tab)}
    </div>
    <div id="admin-body">${loading()}</div>`;
}

function tabBtn(id, label, current) {
  return `<button class="tab ${current === id ? "active" : ""}" data-tab="${id}">${label}</button>`;
}

/* ---------------- 评论 ---------------- */

function commentsSection(type, id) {
  return `<div class="card comments" data-comments data-type="${type}" data-id="${id}">
    <div class="comment-list">${loading()}</div>
    ${state.user ? `<form class="form" data-comment-form style="margin-top:16px">
      <div class="field"><label>发表评论</label><textarea class="input" name="body" maxlength="1000" placeholder="友善交流…" required></textarea></div>
      <div><button class="btn primary sm" type="submit">发送</button></div>
    </form>` : `<p class="hint">登录后即可评论。</p>`}
  </div>`;
}

async function loadComments(root) {
  const list = root.querySelector(".comment-list");
  const type = root.dataset.type;
  const id = root.dataset.id;
  try {
    const data = await api(`/comments?target_type=${type}&target_id=${id}`);
    const comments = data.comments || [];
    if (!comments.length) {
      list.innerHTML = `<div class="empty" style="padding:26px 0">还没有评论，来做第一个。</div>`;
      return;
    }
    list.innerHTML = comments.map((c) => `
      <div class="comment">
        ${avatarHTML({ username: c.username, avatar: c.avatar }, 34)}
        <div class="body">
          <div class="who">
            <b>${esc(c.username)}</b>
            ${c.role === "owner" ? '<span class="role-tag owner">持有者</span>' : c.role === "admin" ? '<span class="role-tag admin">管理员</span>' : ""}
            <span>${fmtDate(c.created_at)}</span>
            ${canDelete(c) ? `<span class="del" data-del-comment="${c.id}">删除</span>` : ""}
          </div>
          <div class="text">${esc(c.body)}</div>
        </div>
      </div>`).join("");
    animateLists(list);
  } catch (e) {
    list.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
  }
}

function canDelete(c) {
  if (!state.user) return false;
  return state.user.id === c.user_id || state.user.role === "admin" || state.user.role === "owner";
}

/* ---------------- 渲染 ---------------- */

async function render() {
  if (state.chatTimer) { clearInterval(state.chatTimer); state.chatTimer = null; }
  const { segments, query } = parseRoute();
  const page = segments[0] || "";
  let content = "";

  try {
    if (!page) content = await viewHome();
    else if (page === "servers" && !segments[1]) content = await viewServers();
    else if (page === "servers" && segments[1]) content = await viewServer(decodeURIComponent(segments[1]));
    else if (page === "news" && !segments[1]) content = await viewNews();
    else if (page === "news" && segments[1]) content = await viewPost(decodeURIComponent(segments[1]));
    else if (page === "announcements") content = await viewAnnouncements();
    else if (page === "query") content = await viewQuery(query.get("q") || "");
    else if (page === "feedback") content = await viewFeedback();
    else if (page === "submit") content = await viewSubmit();
    else if (page === "messages" && segments[1] === "system") content = await viewSystem();
    else if (page === "messages" && segments[1] === "u" && segments[2]) content = await viewChat(Number(segments[2]));
    else if (page === "messages") content = await viewMessages();
    else if (page === "login") content = await viewLogin();
    else if (page === "register") content = await viewRegister();
    else if (page === "account") content = await viewAccount();
    else if (page === "verify") content = await viewVerify(query.get("token") || "");
    else if (page === "admin") content = await viewAdmin();
    else content = `<div class="page-head"><h1>404</h1><p>页面不存在。<a href="#/" style="color:var(--accent)">回到首页</a></p></div>`;
  } catch (e) {
    content = `<div class="page-head"><h1>出错了</h1><p>${esc(e.message)}</p></div>`;
  }

  $app.innerHTML = shell(content);
  bindGlobal();
  bindPage(page, segments, query);
  animateLists($app);
}

function bindGlobal() {
  document.querySelectorAll("[data-action=logout]").forEach((btn) => {
    btn.onclick = async () => {
      await api("/auth/logout", { method: "POST" });
      state.user = null;
      toast("已退出登录");
      go("/");
      render();
    };
  });
}

function bindPage(page, segments, query) {
  // 评论
  document.querySelectorAll("[data-comments]").forEach((root) => {
    loadComments(root);
    const form = root.querySelector("[data-comment-form]");
    if (form) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const body = form.body.value.trim();
        if (!body) return;
        try {
          await api("/comments", { method: "POST", body: { target_type: root.dataset.type, target_id: Number(root.dataset.id), body } });
          form.reset();
          loadComments(root);
          toast("评论已发布");
        } catch (err) { toast(err.message, "err"); }
      };
    }
    root.addEventListener("click", async (e) => {
      const del = e.target.closest("[data-del-comment]");
      if (!del) return;
      if (!confirm("删除这条评论？")) return;
      try {
        await api(`/comments/${del.dataset.delComment}`, { method: "DELETE" });
        loadComments(root);
        toast("已删除");
      } catch (err) { toast(err.message, "err"); }
    });
  });

  // 复制
  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        toast("已复制：" + btn.dataset.copy);
      } catch { toast("复制失败，请手动复制", "err"); }
    };
  });

  if (page === "login") {
    const form = document.getElementById("login-form");
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const data = await api("/auth/login", { method: "POST", body: { email: form.email.value, password: form.password.value } });
        state.user = data.user;
        loadUnread();
        toast("欢迎回来，" + data.user.username);
        go("/");
        render();
      } catch (err) { toast(err.message, "err"); }
    };
  }

  if (page === "register") {
    const form = document.getElementById("register-form");
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const data = await api("/auth/register", { method: "POST", body: { email: form.email.value, username: form.username.value, password: form.password.value } });
        state.user = data.user;
        loadUnread();
        toast("注册成功，欢迎，" + data.user.username);
        go("/");
        render();
      } catch (err) { toast(err.message, "err"); }
    };
  }

  if (page === "account" && state.user) {
    if (query.get("bind") === "ok") toast("第三方账号已绑定");

    document.querySelectorAll("[data-unbind]").forEach((btn) => {
      btn.onclick = async () => {
        const provider = btn.dataset.unbind;
        if (!confirm("确定解绑该第三方账号？")) return;
        try {
          await api(`/auth/oauth/${provider}`, { method: "DELETE" });
          toast("已解绑");
          render();
        } catch (err) { toast(err.message, "err"); }
      };
    });

    const af = document.getElementById("avatar-form");
    if (af) {
      const input = af.querySelector('input[name="avatar"]');
      const preview = document.getElementById("avatar-preview");
      const syncPreview = () => {
        if (preview) preview.innerHTML = avatarHTML({ username: state.user.username, avatar: input.value.trim() }, 56);
      };
      input.oninput = syncPreview;
      af.querySelectorAll("[data-avatar]").forEach((btn) => {
        btn.onclick = () => { input.value = btn.dataset.avatar; syncPreview(); };
      });
      af.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const data = await api("/auth/me", { method: "PATCH", body: { avatar: input.value.trim() } });
          state.user = data.user;
          toast("头像已更新");
          render();
        } catch (err) { toast(err.message, "err"); }
      };
    }

    const uf = document.getElementById("username-form");
    if (uf) uf.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const data = await api("/auth/me", { method: "PATCH", body: { username: uf.username.value } });
        state.user = data.user;
        toast("用户名已更新");
        render();
      } catch (err) { toast(err.message, "err"); }
    };
    const pf = document.getElementById("password-form");
    if (pf) pf.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api("/auth/me", { method: "PATCH", body: { currentPassword: pf.currentPassword.value, newPassword: pf.newPassword.value } });
        pf.reset();
        toast("密码已更新");
      } catch (err) { toast(err.message, "err"); }
    };
  }

  if (page === "submit") {
    const form = document.getElementById("submit-form");
    form.onsubmit = async (e) => {
      e.preventDefault();
      const steam = form.steam_id.value.trim();
      if (!/^7656119\d{10}$/.test(steam)) { toast("Steam64 ID 格式不正确", "err"); return; }
      try {
        await api("/submissions", { method: "POST", body: { steam_id: steam, title: form.title.value.trim(), content: form.content.value.trim() } });
        form.reset();
        toast("投稿已提交，感谢！");
      } catch (err) { toast(err.message, "err"); }
    };
  }

  if (page === "feedback") {
    const form = document.getElementById("feedback-form");
    form.onsubmit = async (e) => {
      e.preventDefault();
      const steam = form.steam_id.value.trim();
      if (!/^7656119\d{10}$/.test(steam)) { toast("Steam64 ID 格式不正确", "err"); return; }
      try {
        await api("/feedback", {
          method: "POST",
          body: { steam_id: steam, contact: form.contact.value.trim(), category: form.category.value, content: form.content.value.trim() },
        });
        form.reset();
        toast("反馈已提交，感谢！");
      } catch (err) { toast(err.message, "err"); }
    };
  }

  if (page === "messages" && segments[1] === "u" && segments[2]) {
    const userId = Number(segments[2]);
    const log = document.getElementById("chat-log");
    const form = document.getElementById("chat-form");
    if (log) log.scrollTop = log.scrollHeight;

    const paint = (msgs) => {
      if (!log) return;
      log.innerHTML = (msgs || []).map(chatBubble).join("") || `<div class="empty">还没有消息，打个招呼吧。</div>`;
      log.scrollTop = log.scrollHeight;
    };

    if (form) {
      const ta = form.body;
      ta.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
      });
      form.onsubmit = async (e) => {
        e.preventDefault();
        const text = (ta.value || "").trim();
        if (!text) return;
        try {
          await api(`/dm/${userId}`, { method: "POST", body: { body: text } });
          ta.value = "";
          const d = await api(`/dm/${userId}`);
          paint(d.messages);
          loadUnread();
        } catch (err) { toast(err.message, "err"); }
      };
    }

    state.chatTimer = setInterval(async () => {
      if (document.hidden) return;
      try { const d = await api(`/dm/${userId}`); paint(d.messages); loadUnread(); } catch { }
    }, 8000);
  }

  if (page === "messages" && segments[1] === "system") {
    loadUnread().then(() => {
      const el = document.getElementById("nav-unread");
      if (el) {
        if (state.unread > 0) el.textContent = String(state.unread);
        else el.remove();
      }
    });
  }

  if (page === "messages" && !segments[1]) {
    const form = document.getElementById("dm-search-form");
    const box = document.getElementById("dm-search-results");
    if (form) form.onsubmit = async (e) => {
      e.preventDefault();
      const q = (form.q.value || "").trim();
      if (!q) return;
      box.innerHTML = loading();
      try {
        const d = await api(`/users/search?q=${encodeURIComponent(q)}`);
        const list = d.users || [];
        box.innerHTML = list.map((u) => `<a class="btn sm ghost" style="justify-content:flex-start;gap:8px" href="#/messages/u/${u.id}">
          ${avatarHTML(u, 24)} <span>${esc(u.username)}</span>${u.role !== "user" ? `<span class="pill">${u.role === "owner" ? "持有者" : "管理员"}</span>` : ""}
        </a>`).join("") || `<div class="hint">没有找到用户，换个关键字试试。</div>`;
      } catch (err) { box.innerHTML = `<div class="hint">${esc(err.message)}</div>`; }
    };
  }

  if (page === "query") {
    const form = document.getElementById("query-form");
    const input = document.getElementById("query-input");
    form.onsubmit = (e) => {
      e.preventDefault();
      go("/query?q=" + encodeURIComponent(input.value.trim()));
    };
    const q = query.get("q") || "";
    if (q) runQuery(q);
  }

  if (page === "admin") {
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.onclick = () => { state.adminTab = btn.dataset.tab; render(); };
    });
    renderAdminBody();
  }
}

async function runQuery(q) {
  const box = document.getElementById("query-results");
  if (!box) return;
  box.innerHTML = loading();
  try {
    const data = await api(`/query?q=${encodeURIComponent(q)}`);
    const items = data.results || [];
    box.innerHTML = `<div class="section-head"><h2>结果</h2><span class="hint">共匹配 ${esc(data.total)} 个，展示前 ${items.length} 个</span></div>
      <div class="stack">${items.map((s) => `
        <div class="result">
          <div class="between">
            <div class="name">${esc(s.info.split("\n")[0] || "（无名称）")}</div>
            <span class="pill ${s.modded ? "ok" : ""}">${esc(s.players)}</span>
          </div>
          <div class="addr">${esc(s.ip)}:${esc(s.port)} · ID ${esc(s.serverId)} · v${esc(s.version)}</div>
          <div class="line">${esc(s.info)}</div>
          <div class="row">
            <button class="btn sm" data-copy="${esc(s.ip + ":" + s.port)}">复制地址</button>
            ${s.pastebin ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="https://pastebin.com/${esc(s.pastebin)}">Pastebin</a>` : ""}
          </div>
        </div>`).join("") || '<div class="empty">没有匹配的服务器</div>'}</div>`;
    animateLists(box);
    document.querySelectorAll("[data-copy]").forEach((btn) => {
      btn.onclick = async () => { try { await navigator.clipboard.writeText(btn.dataset.copy); toast("已复制"); } catch { toast("复制失败", "err"); } };
    });
  } catch (e) {
    box.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
  }
}

/* ---------------- 后台子页 ---------------- */

async function renderAdminBody() {
  const box = document.getElementById("admin-body");
  if (!box) return;
  box.innerHTML = loading();
  const tab = state.adminTab;
  const isOwner = state.user.role === "owner";

  try {
    if (tab === "users") {
      const data = await api("/admin/users");
      const users = data.users || [];
      box.innerHTML = `<div class="card"><div class="between" style="margin-bottom:12px">
          <h2 style="margin:0;font-size:18px">用户（${users.length}）</h2>
          <input class="input" id="user-search" placeholder="搜索用户名/邮箱" style="max-width:260px" />
        </div>
        <div style="overflow:auto"><table class="table">
          <thead><tr><th>ID</th><th>用户名</th><th>邮箱</th><th>角色</th><th>邮箱</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>${users.map((u) => userRow(u, isOwner)).join("")}</tbody>
        </table></div></div>`;

      const search = document.getElementById("user-search");
      search.oninput = () => {
        const kw = search.value.toLowerCase();
        box.querySelectorAll("tbody tr").forEach((tr) => {
          tr.style.display = tr.dataset.hay.includes(kw) ? "" : "none";
        });
      };
      bindUserActions();
    }

    if (tab === "announcements") {
      const data = await api("/announcements");
      const list = data.announcements || [];
      box.innerHTML = `<div class="grid two">
        <form class="card form" id="ann-form">
          <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">发布公告</div>
          <div class="field"><label>标题</label><input class="input" name="title" required maxlength="100" /></div>
          <div class="field"><label>内容</label><textarea class="input" name="body" required maxlength="8000"></textarea></div>
          <div class="row">
            <div class="field"><label>类型</label><select class="input" name="kind"><option value="normal">普通公告</option><option value="emergency">紧急公告（全站顶部）</option></select></div>
            <label class="check"><input type="checkbox" name="pinned" /> 置顶</label>
          </div>
          <button class="btn primary" type="submit">发布</button>
        </form>
        <div class="card stack">
          <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">已有公告（${list.length}）</div>
          ${list.map((a) => `<div class="between" style="gap:10px;align-items:flex-start">
            <div><b>${esc(a.title)}</b><div class="dim" style="font-size:12px">${a.kind === "emergency" ? "紧急" : "普通"} · ${fmtDate(a.created_at)}${a.pinned ? " · 置顶" : ""}</div></div>
            <button class="btn sm danger" data-del-ann="${a.id}">删除</button>
          </div>`).join("") || '<div class="empty">暂无公告</div>'}
        </div>
      </div>`;

      const form = document.getElementById("ann-form");
      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api("/announcements", { method: "POST", body: { title: form.title.value, body: form.body.value, kind: form.kind.value, pinned: form.pinned.checked } });
          toast("公告已发布");
          refreshEmergency();
          renderAdminBody();
        } catch (err) { toast(err.message, "err"); }
      };
      box.querySelectorAll("[data-del-ann]").forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm("删除该公告？")) return;
          try { await api(`/announcements/${btn.dataset.delAnn}`, { method: "DELETE" }); toast("已删除"); refreshEmergency(); renderAdminBody(); }
          catch (err) { toast(err.message, "err"); }
        };
      });
    }

    if (tab === "posts") {
      const data = await api("/posts");
      const posts = data.posts || [];
      box.innerHTML = `<div class="grid two">
        <form class="card form" id="post-form">
          <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">发布更新</div>
          <div class="field"><label>标题</label><input class="input" name="title" required maxlength="120" /></div>
          <div class="field"><label>内容（支持 **加粗** 与换行）</label><textarea class="input" name="body" required maxlength="20000" style="min-height:240px"></textarea></div>
          <button class="btn primary" type="submit">发布</button>
        </form>
        <div class="card stack">
          <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">已有更新（${posts.length}）</div>
          ${posts.map((p) => `<div class="between" style="gap:10px">
            <div><a href="#/news/${esc(p.slug)}" style="color:var(--accent)"><b>${esc(p.title)}</b></a>
              <div class="dim" style="font-size:12px">${fmtDate(p.created_at)}</div></div>
            <button class="btn sm danger" data-del-post="${esc(p.slug)}">删除</button>
          </div>`).join("") || '<div class="empty">暂无更新</div>'}
        </div>
      </div>`;

      const form = document.getElementById("post-form");
      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api("/posts", { method: "POST", body: { title: form.title.value, body: form.body.value } });
          toast("更新已发布");
          renderAdminBody();
        } catch (err) { toast(err.message, "err"); }
      };
      box.querySelectorAll("[data-del-post]").forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm("删除这篇更新？")) return;
          try { await api(`/posts/${btn.dataset.delPost}`, { method: "DELETE" }); toast("已删除"); renderAdminBody(); }
          catch (err) { toast(err.message, "err"); }
        };
      });
    }

    if (tab === "servers") {
      const data = await api("/servers");
      const servers = data.servers || [];
      box.innerHTML = `<div class="grid two">
        <form class="card form" id="server-form">
          <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">添加服务器</div>
          <div class="field"><label>名称</label><input class="input" name="name" required /></div>
          <div class="row">
            <div class="field"><label>地址</label><input class="input" name="address" required /></div>
            <div class="field"><label>端口</label><input class="input" name="port" type="number" value="7777" /></div>
          </div>
          <div class="field"><label>描述</label><textarea class="input" name="description"></textarea></div>
          <div class="field"><label>标签（逗号分隔）</label><input class="input" name="tags" placeholder="特殊角色,VIP" /></div>
          <div class="field"><label>强调色</label><input class="input" name="accent" value="#00E5FF" /></div>
          <div class="field"><label>服务器图标 URL（可选）</label><input class="input" name="icon" placeholder="https://…" /></div>
          <button class="btn primary" type="submit">添加</button>
        </form>
        <div class="card stack">
          <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">已有服务器（${servers.length}）</div>
          ${servers.map((s) => `<div class="stack" style="gap:8px;padding:10px 0;border-bottom:1px dashed var(--line)">
            <div class="between" style="gap:10px">
              <div style="display:flex;align-items:center;gap:10px">${serverIconHTML(s, 34)}<div><b>${esc(s.name)}</b><div class="dim mono" style="font-size:12px">${esc(s.address)}:${esc(s.port)}</div></div></div>
              <button class="btn sm danger" data-del-server="${esc(s.slug)}">删除</button>
            </div>
            <div class="row" style="gap:8px">
              <input class="input" style="flex:1" data-icon-input="${esc(s.slug)}" value="${esc(s.icon || "")}" placeholder="服务器图标 URL（https://…）" />
              <button class="btn sm" data-save-icon="${esc(s.slug)}">保存图标</button>
            </div>
          </div>`).join("") || '<div class="empty">暂无服务器</div>'}
        </div>
      </div>`;

      const form = document.getElementById("server-form");
      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api("/servers", { method: "POST", body: {
            name: form.name.value, address: form.address.value, port: Number(form.port.value),
            description: form.description.value, tags: form.tags.value, accent: form.accent.value,
            icon: form.icon ? form.icon.value : "",
          }});
          toast("服务器已添加");
          renderAdminBody();
        } catch (err) { toast(err.message, "err"); }
      };
      box.querySelectorAll("[data-save-icon]").forEach((btn) => {
        btn.onclick = async () => {
          const slug = btn.dataset.saveIcon;
          const input = box.querySelector(`[data-icon-input="${slug}"]`);
          try {
            await api(`/servers/${slug}`, { method: "PATCH", body: { icon: input ? input.value.trim() : "" } });
            toast("服务器图标已保存");
            renderAdminBody();
          } catch (err) { toast(err.message, "err"); }
        };
      });

      box.querySelectorAll("[data-del-server]").forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm("删除该服务器页面？")) return;
          try { await api(`/servers/${btn.dataset.delServer}`, { method: "DELETE" }); toast("已删除"); renderAdminBody(); }
          catch (err) { toast(err.message, "err"); }
        };
      });
    }
    if (tab === "feedback") {
      const data = await api("/feedback");
      const list = data.feedback || [];
      const label = { suggestion: "功能建议", bug: "Bug 反馈", report: "玩家举报", other: "其它" };
      box.innerHTML = `<div class="card">
        <div class="between" style="margin-bottom:12px">
          <h2 style="margin:0;font-size:18px">意见反馈（${list.length}）</h2>
          <span class="hint">未处理 ${list.filter((f) => f.status !== "resolved").length} 条</span>
        </div>
        <div style="overflow:auto"><table class="table">
          <thead><tr><th>ID</th><th>Steam64</th><th>类型</th><th>内容</th><th>联系方式</th><th>时间</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>${list.map((f) => `<tr>
            <td class="mono">${f.id}</td>
            <td class="mono">${esc(f.steam_id)}</td>
            <td>${esc(label[f.category] || f.category)}</td>
            <td style="max-width:420px;white-space:pre-wrap;line-height:1.6">${esc(f.content)}</td>
            <td class="muted">${esc(f.contact || "-")}</td>
            <td class="dim" style="white-space:nowrap">${fmtDate(f.created_at)}</td>
            <td>${f.status === "resolved" ? '<span class="pill ok">已处理</span>' : '<span class="pill warn">待处理</span>'}</td>
            <td style="white-space:nowrap"><button class="btn sm" data-fb="${f.id}" data-status="${f.status}">${f.status === "resolved" ? "重新打开" : "标记已处理"}</button>${f.user_id ? `<button class="btn sm primary" data-reply-fb="${f.id}" style="margin-left:6px">回复</button>` : ""}</td>
          </tr>`).join("") || '<tr><td colspan="8" class="empty">暂无反馈</td></tr>'}</tbody>
        </table></div>
      </div>`;

      box.querySelectorAll("[data-fb]").forEach((btn) => {
        btn.onclick = async () => {
          const id = Number(btn.dataset.fb);
          const next = btn.dataset.status === "resolved" ? "open" : "resolved";
          try {
            await api(`/feedback/${id}`, { method: "PATCH", body: { status: next } });
            toast("已更新");
            renderAdminBody();
          } catch (err) { toast(err.message, "err"); }
        };
      });
      box.querySelectorAll("[data-reply-fb]").forEach((btn) => {
        btn.onclick = () => openReplyRow(btn, Number(btn.dataset.replyFb), `/feedback/${btn.dataset.replyFb}/reply`, "反馈回复");
      });
    }

    if (tab === "submissions") {
      const data = await api("/submissions");
      const list = data.submissions || [];
      const badge = (s) => s === "replied" ? '<span class="pill ok">已回复</span>' : s === "closed" ? '<span class="pill">已关闭</span>' : '<span class="pill warn">待处理</span>';
      box.innerHTML = `<div class="card">
        <div class="between" style="margin-bottom:12px">
          <h2 style="margin:0;font-size:18px">意见投稿（${list.length}）</h2>
          <span class="hint">未处理 ${list.filter((f) => f.status === "open").length} 条</span>
        </div>
        <div style="overflow:auto"><table class="table">
          <thead><tr><th>ID</th><th>Steam64</th><th>标题</th><th>内容</th><th>时间</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>${list.map((f) => `<tr>
            <td class="mono">${f.id}</td>
            <td class="mono">${esc(f.steam_id)}</td>
            <td>${esc(f.title)}</td>
            <td style="max-width:460px;white-space:pre-wrap;line-height:1.6">${esc(f.content)}</td>
            <td class="dim" style="white-space:nowrap">${fmtDate(f.created_at)}</td>
            <td>${badge(f.status)}</td>
            <td style="white-space:nowrap"><button class="btn sm" data-sub="${f.id}" data-status="${f.status}">${f.status === "closed" ? "重新打开" : "关闭"}</button>${f.user_id ? `<button class="btn sm primary" data-reply-sub="${f.id}" style="margin-left:6px">回复</button>` : ""}</td>
          </tr>`).join("") || '<tr><td colspan="7" class="empty">暂无投稿</td></tr>'}</tbody>
        </table></div>
      </div>`;

      box.querySelectorAll("[data-sub]").forEach((btn) => {
        btn.onclick = async () => {
          const id = Number(btn.dataset.sub);
          const next = btn.dataset.status === "closed" ? "open" : "closed";
          try { await api(`/submissions/${id}`, { method: "PATCH", body: { status: next } }); toast("已更新"); renderAdminBody(); }
          catch (err) { toast(err.message, "err"); }
        };
      });
      box.querySelectorAll("[data-reply-sub]").forEach((btn) => {
        btn.onclick = () => openReplyRow(btn, Number(btn.dataset.replySub), `/submissions/${btn.dataset.replySub}/reply`, "投稿回复");
      });
    }

    if (tab === "appearance") {
      const cfg = { ...DEFAULT_SETTINGS, ...(state.settings || {}) };
      box.innerHTML = `<div class="grid two">
        <form class="card form" id="appearance-form">
          <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">背景与磨砂（全站生效）</div>
          <div class="field"><label>背景类型</label>
            <select class="input" name="background_type">
              <option value="preset" ${cfg.background_type === "preset" ? "selected" : ""}>预设渐变</option>
              <option value="image" ${cfg.background_type === "image" ? "selected" : ""}>图片 URL</option>
              <option value="color" ${cfg.background_type === "color" ? "selected" : ""}>纯色</option>
            </select>
          </div>
          <div class="field"><label>预设名 / 图片地址 / 颜色</label>
            <input class="input" name="background_value" value="${esc(cfg.background_value)}" placeholder="aurora / https://… / #07080d" />
          </div>
          <div class="row">
            <div class="field"><label>暗化强度（0-0.9）</label><input class="input" type="number" step="0.05" min="0" max="0.9" name="background_dim" value="${esc(cfg.background_dim)}" /></div>
            <div class="field"><label>背景模糊（px）</label><input class="input" type="number" min="0" max="40" name="background_blur" value="${esc(cfg.background_blur)}" /></div>
          </div>
          <div class="row">
            <div class="field"><label>磨砂模糊（px）</label><input class="input" type="number" min="0" max="48" name="glass_blur" value="${esc(cfg.glass_blur)}" /></div>
            <div class="field"><label>磨砂不透明度（0.15-0.95）</label><input class="input" type="number" step="0.05" min="0.15" max="0.95" name="glass_alpha" value="${esc(cfg.glass_alpha)}" /></div>
          </div>
          <div class="row">
            <button class="btn primary" type="submit">保存外观</button>
            <button class="btn" type="button" id="appearance-reset">恢复默认</button>
          </div>
          <p class="hint">预设可选：aurora / ocean / violet / sunset / mono。图片建议 1920×1080 以上，可加模糊做氛围。</p>
        </form>
        <div class="card stack">
          <div class="dim" style="font-size:12.5px;letter-spacing:.12em;text-transform:uppercase">效果预览</div>
          <div class="hint" style="line-height:1.9">
            背景类型：<b>${esc(cfg.background_type)}</b><br/>
            取值：<b>${esc(cfg.background_value || "-")}</b><br/>
            暗化：<b>${esc(cfg.background_dim)}</b> · 背景模糊：<b>${esc(cfg.background_blur)}px</b><br/>
            磨砂：<b>${esc(cfg.glass_blur)}px</b> / 不透明度 <b>${esc(cfg.glass_alpha)}</b>
          </div>
          <div class="card" style="background:rgba(14,18,30,0.55)">这是一张磨砂卡片示例：保存后全站卡片都会使用同样的材质。</div>
        </div>
      </div>`;

      const form = document.getElementById("appearance-form");
      const collect = () => ({
        background_type: form.background_type.value,
        background_value: form.background_value.value.trim(),
        background_dim: form.background_dim.value,
        background_blur: form.background_blur.value,
        glass_blur: form.glass_blur.value,
        glass_alpha: form.glass_alpha.value,
      });

      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const payload = collect();
          await api("/settings", { method: "PUT", body: payload });
          state.settings = { ...DEFAULT_SETTINGS, ...payload };
          applySettings(state.settings);
          toast("外观已保存，全站生效");
          renderAdminBody();
        } catch (err) { toast(err.message, "err"); }
      };

      document.getElementById("appearance-reset").onclick = async () => {
        try {
          await api("/settings", { method: "PUT", body: DEFAULT_SETTINGS });
          state.settings = { ...DEFAULT_SETTINGS };
          applySettings(state.settings);
          toast("已恢复默认外观");
          renderAdminBody();
        } catch (err) { toast(err.message, "err"); }
      };
    }

    animateLists(box);
  } catch (e) {
    box.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
  }
}

function openReplyRow(btn, id, url, title) {
  const tr = btn.closest("tr");
  if (!tr) return;
  if (tr.nextElementSibling && tr.nextElementSibling.classList.contains("reply-row")) {
    tr.nextElementSibling.remove();
    return;
  }
  const cols = tr.children.length;
  const row = document.createElement("tr");
  row.className = "reply-row";
  row.innerHTML = `<td colspan="${cols}">
    <div class="form" style="margin:0;padding:8px 0">
      <div class="field"><label>${title}（以站内私信发送给提交者）</label>
        <textarea class="input" rows="3" placeholder="写下处理结果或补充说明…"></textarea></div>
      <div class="row" style="gap:8px"><button class="btn sm primary" data-send>发送私信</button><button class="btn sm" data-cancel>取消</button></div>
    </div></td>`;
  tr.after(row);
  row.querySelector("[data-cancel]").onclick = () => row.remove();
  row.querySelector("[data-send]").onclick = async () => {
    const input = row.querySelector("textarea");
    const text = (input.value || "").trim();
    if (!text) { toast("回复内容不能为空", "err"); return; }
    try {
      await api(url, { method: "POST", body: { body: text } });
      toast("已发送私信");
      renderAdminBody();
    } catch (err) { toast(err.message, "err"); }
  };
  row.querySelector("textarea").focus();
}

function userRow(u, isOwner) {
  const hay = `${u.id} ${u.username} ${u.email}`.toLowerCase();
  const status = u.banned_at
    ? `<span class="pill bad">已封禁</span>`
    : u.muted_at ? `<span class="pill warn">已禁言</span>` : `<span class="pill ok">正常</span>`;

  const verify = u.email_verified
    ? `<span class="pill ok">已验证</span>`
    : `<span class="pill warn">未验证</span>`;

  return `<tr data-hay="${esc(hay)}">
    <td class="mono">${u.id}</td>
    <td><b>${esc(u.username)}</b></td>
    <td class="muted">${esc(u.email)}</td>
    <td>${isOwner
      ? `<select class="input" data-role="${u.id}" style="padding:6px 8px;width:110px">
          <option value="user" ${u.role === "user" ? "selected" : ""}>用户</option>
          <option value="admin" ${u.role === "admin" ? "selected" : ""}>管理员</option>
          <option value="owner" ${u.role === "owner" ? "selected" : ""}>持有者</option>
        </select>`
      : `<span class="role-tag ${u.role}">${u.role === "owner" ? "持有者" : u.role === "admin" ? "管理员" : "用户"}</span>`}</td>
    <td>${verify}</td>
    <td>${status}</td>
    <td style="white-space:nowrap">
      <button class="btn sm ${u.banned_at ? "" : "danger"}" data-ban="${u.id}" data-banned="${u.banned_at ? 1 : 0}">${u.banned_at ? "解封" : "封禁"}</button>
      <button class="btn sm" data-mute="${u.id}" data-muted="${u.muted_at ? 1 : 0}">${u.muted_at ? "解除禁言" : "禁言"}</button>
      <button class="btn sm" data-verify="${u.id}" data-verified="${u.email_verified ? 1 : 0}">${u.email_verified ? "取消验证" : "标记已验证"}</button>
    </td>
  </tr>`;
}

function bindUserActions() {
  document.querySelectorAll("[data-ban]").forEach((btn) => {
    btn.onclick = async () => {
      const id = Number(btn.dataset.ban);
      const banned = btn.dataset.banned === "1";
      let reason = "";
      if (!banned) {
        reason = prompt("封禁原因（可留空）：", "") ?? null;
        if (reason === null) return;
      }
      try {
        await api(`/admin/users/${id}`, { method: "PATCH", body: { banned: !banned, ban_reason: reason } });
        toast(banned ? "已解封" : "已封禁");
        renderAdminBody();
      } catch (e) { toast(e.message, "err"); }
    };
  });

  document.querySelectorAll("[data-mute]").forEach((btn) => {
    btn.onclick = async () => {
      const id = Number(btn.dataset.mute);
      const muted = btn.dataset.muted === "1";
      let reason = "";
      if (!muted) {
        reason = prompt("禁言原因（可留空）：", "") ?? null;
        if (reason === null) return;
      }
      try {
        await api(`/admin/users/${id}`, { method: "PATCH", body: { muted: !muted, mute_reason: reason } });
        toast(muted ? "已解除禁言" : "已禁言");
        renderAdminBody();
      } catch (e) { toast(e.message, "err"); }
    };
  });

  document.querySelectorAll("[data-verify]").forEach((btn) => {
    btn.onclick = async () => {
      const id = Number(btn.dataset.verify);
      const verified = btn.dataset.verified === "1";
      try {
        await api(`/admin/users/${id}`, { method: "PATCH", body: { email_verified: !verified } });
        toast(verified ? "已取消验证" : "已标记为已验证");
        renderAdminBody();
      } catch (e) { toast(e.message, "err"); }
    };
  });

  document.querySelectorAll("[data-role]").forEach((sel) => {
    sel.onchange = async () => {
      try {
        await api(`/admin/users/${sel.dataset.role}`, { method: "PATCH", body: { role: sel.value } });
        toast("角色已更新");
        renderAdminBody();
      } catch (e) { toast(e.message, "err"); renderAdminBody(); }
    };
  });
}

boot();
