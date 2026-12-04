// Cloudflare Pages Functions —— 黄埔军校 网站 API
// 路由：/api/*
// 需要 D1 绑定：DB；环境变量：SESSION_SECRET（可选，用于 cookie 签名之外的附加盐）

const SESSION_COOKIE = "hp_sid";
const SESSION_DAYS = 30;
const PBKDF2_ITER = 100000;  // Workers WebCrypto 上限 100000

/* ---------------- 基础工具 ---------------- */

const enc = new TextEncoder();

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

function b64url(bytes) {
  let s = "";
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function pbkdf2(password, salt, iterations = PBKDF2_ITER) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256
  );
  return new Uint8Array(bits);
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt);
  return `pbkdf2$${PBKDF2_ITER}$${b64url(salt)}$${b64url(hash)}`;
}

async function verifyPassword(password, stored) {
  try {
    const [scheme, iter, saltB64, hashB64] = String(stored).split("$");
    if (scheme !== "pbkdf2") return false;
    const salt = fromB64url(saltB64);
    const expected = fromB64url(hashB64);
    const actual = await pbkdf2(password, salt, Number(iter) || PBKDF2_ITER);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

function parseCookies(request) {
  const out = {};
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function sessionCookie(token, maxAge = SESSION_DAYS * 86400) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function clearCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

/* ---------------- 认证 ---------------- */

async function currentUser(request, env) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.username, u.role, u.avatar, u.email_verified, u.created_at, u.banned_at, u.ban_reason, u.muted_at, u.mute_reason, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`
  ).bind(tokenHash).first();

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }
  delete row.expires_at;
  return row;
}

async function createSession(env, userId) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(tokenHash, userId, expires).run();
  return token;
}

function requireLogin(user) {
  if (!user) throw httpError(401, "请先登录");
  if (user.banned_at) throw httpError(403, "账号已被封禁" + (user.ban_reason ? `：${user.ban_reason}` : ""));
  return user;
}

function requireStaff(user) {
  requireLogin(user);
  if (user.role !== "admin" && user.role !== "owner") throw httpError(403, "需要管理员权限");
  return user;
}

function requireOwner(user) {
  requireLogin(user);
  if (user.role !== "owner") throw httpError(403, "仅持有者可执行该操作");
  return user;
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/* ---------------- 第三方登录（OAuth） ---------------- */

function oauthConfig(env, provider) {
  const map = {
    github: {
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
      authorize: "https://github.com/login/oauth/authorize",
      tokenUrl: "https://github.com/login/oauth/access_token",
      scope: "read:user user:email",
    },
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      authorize: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      scope: "openid email profile",
    },
  };
  const cfg = map[provider];
  if (!cfg || !cfg.clientId || !cfg.clientSecret) return null;
  return cfg;
}

function oauthStateCookie(state) {
  return `hp_oauth_state=${encodeURIComponent(state)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=900`;
}

function clearOAuthStateCookie() {
  return `hp_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

async function oauthProfile(provider, code, redirectUri, cfg) {
  if (provider === "github") {
    const tokenRes = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) throw new Error("GitHub 授权失败");

    const headers = { authorization: `Bearer ${tokenData.access_token}`, "user-agent": "huangpu-site" };
    const user = await (await fetch("https://api.github.com/user", { headers })).json();

    let email = user.email;
    if (!email) {
      const emails = await (await fetch("https://api.github.com/user/emails", { headers })).json();
      const primary = Array.isArray(emails) ? emails.find((e) => e.primary) || emails[0] : null;
      email = primary?.email || null;
    }

    return {
      sub: String(user.id),
      username: user.login || user.name || `github_${user.id}`,
      email: email || null,
      display: user.name || user.login || `github_${user.id}`,
    };
  }

  if (provider === "google") {
    const body = new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });
    const tokenRes = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) throw new Error("Google 授权失败");

    const info = await (await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { authorization: `Bearer ${tokenData.access_token}` },
    })).json();

    return {
      sub: String(info.sub),
      username: info.name || info.email || `google_${info.sub}`,
      email: info.email || null,
      display: info.name || info.email || `google_${info.sub}`,
    };
  }

  throw new Error("不支持的登录方式");
}

async function uniqueUsername(env, base) {
  let name = String(base || "user")
    .replace(/[^\w\u4e00-\u9fa5.\- ]/g, "")
    .trim()
    .slice(0, 16) || "user";

  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? name : `${name}${i + 1}`;
    const hit = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(candidate).first();
    if (!hit) return candidate;
  }
  return `${name}${Date.now().toString(36).slice(-4)}`;
}

async function loginOrCreateOAuthUser(env, provider, profile) {
  const linked = await env.DB.prepare(
    "SELECT user_id FROM oauth_accounts WHERE provider = ? AND sub = ?"
  ).bind(provider, profile.sub).first();

  if (linked) {
    return await env.DB.prepare(
      "SELECT id, email, username, role, avatar, email_verified, created_at, banned_at, ban_reason, muted_at, mute_reason FROM users WHERE id = ?"
    ).bind(linked.user_id).first();
  }

  let user = null;
  if (profile.email) {
    user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(profile.email.toLowerCase()).first();
  }

  if (!user) {
    const username = await uniqueUsername(env, profile.username);
    const email = (profile.email || `${provider}_${profile.sub}@oauth.local`).toLowerCase();
    const owners = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'").first();
    const role = (owners?.n || 0) === 0 ? "owner" : "user";

    const inserted = await env.DB.prepare(
      "INSERT INTO users (email, username, password_hash, role, email_verified, oauth_provider, oauth_sub) " +
      "VALUES (?, ?, ?, ?, 1, ?, ?) RETURNING id"
    ).bind(email, username, `oauth$${provider}`, role, provider, profile.sub).first();

    user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(inserted.id).first();
  }

  await env.DB.prepare(
    "INSERT OR IGNORE INTO oauth_accounts (user_id, provider, sub) VALUES (?, ?, ?)"
  ).bind(user.id, provider, profile.sub).run();

  return user;
}

/* ---------------- 邮箱验证 ---------------- */

function mailConfigured(env) {
  return !!(env && env.MAIL_PROVIDER && env.MAIL_API_KEY && env.MAIL_FROM);
}

async function sendMail(env, to, subject, html) {
  const provider = String(env.MAIL_PROVIDER || "").toLowerCase();

  if (provider === "resend") {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.MAIL_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, html }),
    });
    if (!res.ok) throw new Error("Resend 发送失败: " + (await res.text()).slice(0, 200));
    return true;
  }

  if (provider === "brevo") {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": env.MAIL_API_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: { email: env.MAIL_FROM, name: env.MAIL_FROM_NAME || "黄埔军校测试服" },
        to: [{ email: to }],
        subject,
        htmlContent: html,
      }),
    });
    if (!res.ok) throw new Error("Brevo 发送失败: " + (await res.text()).slice(0, 200));
    return true;
  }

  throw new Error("未配置邮件服务商");
}

async function sendVerifyMail(env, origin, user, token) {
  const link = `${origin}/#/verify?token=${encodeURIComponent(token)}`;
  const html = `
    <div style="font-family:system-ui,-apple-system,'PingFang SC',sans-serif;background:#0b0e17;padding:32px">
      <div style="max-width:520px;margin:0 auto;background:#121623;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:28px;color:#e8ecf6">
        <h2 style="margin:0 0 12px;font-size:20px">验证你的邮箱</h2>
        <p style="color:#94a0b8;line-height:1.8;margin:0 0 20px">
          你好，${user.username}。点击下面的按钮完成『CN』黄埔军校测试服网站注册邮箱验证，链接 24 小时内有效。
        </p>
        <a href="${link}" style="display:inline-block;background:linear-gradient(135deg,#00e5ff,#8b5cf6);color:#041018;font-weight:700;padding:12px 22px;border-radius:10px;text-decoration:none">验证邮箱</a>
        <p style="color:#67718a;font-size:12px;margin:22px 0 0;word-break:break-all">如果按钮无法点击，复制链接到浏览器：<br/>${link}</p>
      </div>
    </div>`;
  await sendMail(env, user.email, "【黄埔军校测试服】验证你的邮箱", html);
}

function randomToken() {
  return b64url(crypto.getRandomValues(new Uint8Array(24)));
}

/* ---------------- 校验 ---------------- */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_RE = /^[\w\u4e00-\u9fa5.\- ]{2,20}$/;

function cleanText(value, max) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function cleanAvatar(value) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  if (/^https?:\/\/[^\s]+$/i.test(s) && s.length <= 500) return s;
  if (s.length <= 8) return s;
  throw httpError(400, "头像需为图片链接（https://…）或 1-8 个字符（如 emoji）");
}

function cleanIcon(value) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  if (!/^https?:\/\/[^\s]+$/i.test(s) || s.length > 500) {
    throw httpError(400, "图标需为图片链接（https://…）");
  }
  return s;
}

function slugify(input) {
  const base = String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "post-" + Date.now().toString(36);
}

/* ---------------- 服务器列表查询（仿 servers.scpslgame.cn） ---------------- */

const SCPLIST_BASE = "https://scplist-backend.scpslgame.cn/api/servers";

async function scplistToken() {
  const minute = Math.floor(Date.now() / 60000);
  return sha256Hex(`pR0fA3fR0zF6iW0iF4cB2eM0zP6zZ8gO-${minute}`);
}

function stripRich(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function decodeInfo(b64) {
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return "";
  }
}

async function queryServers(q) {
  const token = await scplistToken();
  const res = await fetch(SCPLIST_BASE, {
    headers: { "x-frontend-token": token, "user-agent": "Mozilla/5.0 (compatible; HuangpuSite/1.0)" },
    cf: { cacheTtl: 30, cacheEverything: true },
  });
  if (!res.ok) throw httpError(502, "上游服务器列表不可用");
  const data = await res.json();
  const all = Array.isArray(data.servers) ? data.servers : [];

  const keyword = String(q || "").trim().toLowerCase();
  const items = all
    .map((s) => {
      const plain = stripRich(decodeInfo(s.info || ""));
      return {
        serverId: s.serverId,
        ip: s.ip,
        port: s.port,
        players: s.players,
        version: s.version,
        modded: !!s.modded,
        whitelist: !!s.whitelist,
        isoCode: s.isoCode,
        pastebin: s.pastebin,
        info: plain,
        infoHtml: decodeInfo(s.info || ""),
      };
    })
    .filter((s) => {
      if (!keyword) return true;
      const hay = `${s.ip}:${s.port} ${s.info} ${s.serverId}`.toLowerCase();
      return hay.includes(keyword);
    })
    .sort((a, b) => {
      const pa = parseInt(String(a.players).split("/")[0], 10) || 0;
      const pb = parseInt(String(b.players).split("/")[0], 10) || 0;
      return pb - pa;
    });

  return { total: items.length, results: items.slice(0, 60) };
}

/* ---------------- 主路由 ---------------- */

export async function onRequest(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  const segments = Array.isArray(params.path) ? params.path : String(params.path || "").split("/").filter(Boolean);
  const path = "/" + segments.join("/");
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": url.origin,
        "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
        "access-control-allow-headers": "content-type",
        "access-control-allow-credentials": "true",
      },
    });
  }

  try {
    const user = await currentUser(request, env);

    /* ---- 第三方登录 ---- */
    if (segments[0] === "auth" && segments[1] === "oauth" && segments[2]) {
      const provider = String(segments[2]).toLowerCase();
      const cfg = oauthConfig(env, provider);
      const isCallback = segments[3] === "callback";

      if (!cfg) {
        return json({ error: "该登录方式暂未配置（缺少 Client ID/Secret）" }, 503);
      }

      const redirectUri = `${url.origin}/api/auth/oauth/${provider}/callback`;

      if (!isCallback) {
        const state = randomToken();
        const bind = url.searchParams.get("bind") === "1";
        let mode = "login";
        let uid = 0;
        if (bind) {
          const me = requireLogin(user);
          mode = "bind";
          uid = me.id;
        }

        const authorize = new URL(cfg.authorize);
        authorize.searchParams.set("client_id", cfg.clientId);
        authorize.searchParams.set("redirect_uri", redirectUri);
        authorize.searchParams.set("response_type", "code");
        authorize.searchParams.set("scope", cfg.scope);
        authorize.searchParams.set("state", state);
        if (provider === "google") {
          authorize.searchParams.set("access_type", "online");
          authorize.searchParams.set("prompt", "select_account");
        }
        return new Response(null, {
          status: 302,
          headers: { location: authorize.toString(), "set-cookie": oauthStateCookie(`${provider}|${state}|${mode}|${uid}`) },
        });
      }

      // callback
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state") || "";
      const cookieRaw = parseCookies(request).hp_oauth_state || "";
      if (!code) throw httpError(400, "缺少授权码");

      const parts = decodeURIComponent(cookieRaw).split("|");
      const [cookieProvider, cookieState, mode = "login", uidRaw = "0"] = parts;
      if (cookieProvider !== provider || cookieState !== state) {
        throw httpError(400, "登录状态校验失败，请重新发起登录");
      }

      const profile = await oauthProfile(provider, code, redirectUri, cfg);

      if (mode === "bind") {
        const me = requireLogin(user);
        if (me.id !== Number(uidRaw)) throw httpError(400, "绑定状态失效，请重试");

        const linked = await env.DB.prepare(
          "SELECT user_id FROM oauth_accounts WHERE provider = ? AND sub = ?"
        ).bind(provider, profile.sub).first();
        if (linked && linked.user_id !== me.id) throw httpError(409, "该第三方账号已绑定到其他用户");

        await env.DB.prepare(
          "INSERT OR IGNORE INTO oauth_accounts (user_id, provider, sub) VALUES (?, ?, ?)"
        ).bind(me.id, provider, profile.sub).run();

        return new Response(null, {
          status: 302,
          headers: { location: "/#/account?bind=ok", "set-cookie": clearOAuthStateCookie() },
        });
      }

      const account = await loginOrCreateOAuthUser(env, provider, profile);

      if (account.banned_at) {
        return new Response("<h3>该账号已被封禁</h3>", { status: 403, headers: { "content-type": "text/html; charset=utf-8" } });
      }

      const token = await createSession(env, account.id);
      return new Response(null, {
        status: 302,
        headers: {
          location: "/#/account?login=ok",
          "set-cookie": sessionCookie(token),
        },
      });
    }

    if (path === "/auth/bindings" && method === "GET") {
      const me = requireLogin(user);
      const rows = await env.DB.prepare(
        "SELECT provider, created_at FROM oauth_accounts WHERE user_id = ? ORDER BY provider"
      ).bind(me.id).all();
      return json({ bindings: rows.results || [] });
    }

    if (segments[0] === "auth" && segments[1] === "oauth" && segments[2] && method === "DELETE") {
      const me = requireLogin(user);
      const provider = String(segments[2]).toLowerCase();

      const row = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(me.id).first();
      const hasPassword = row && !String(row.password_hash).startsWith("oauth$");

      const countRow = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM oauth_accounts WHERE user_id = ?"
      ).bind(me.id).first();

      if (!hasPassword && (countRow?.n || 0) <= 1) {
        throw httpError(400, "至少需要保留一种登录方式（密码或其它第三方账号）");
      }

      await env.DB.prepare("DELETE FROM oauth_accounts WHERE user_id = ? AND provider = ?")
        .bind(me.id, provider).run();
      return json({ ok: true });
    }

    if (path === "/auth/providers" && method === "GET") {
      return json({
        github: !!oauthConfig(env, "github"),
        google: !!oauthConfig(env, "google"),
      });
    }

    /* ---- 认证 ---- */
    if (path === "/auth/me" && method === "GET") {
      return json({ user });
    }

    if (path === "/auth/register" && method === "POST") {
      const body = await request.json();
      const email = cleanText(body.email, 120).toLowerCase();
      const username = cleanText(body.username, 20);
      const password = String(body.password || "");

      if (!EMAIL_RE.test(email)) throw httpError(400, "邮箱格式不正确");
      if (!USERNAME_RE.test(username)) throw httpError(400, "用户名 2-20 位，可含中文/字母/数字/._-");
      if (password.length < 6) throw httpError(400, "密码至少 6 位");

      const exists = await env.DB.prepare("SELECT id FROM users WHERE email = ? OR username = ?")
        .bind(email, username).first();
      if (exists) throw httpError(409, "邮箱或用户名已被使用");

      const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
      const owners = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'").first();
      const role = (total?.n || 0) === 0 || (owners?.n || 0) === 0 ? "owner" : "user";

      const needVerify = false; // 2026-12-03：改用第三方登录，邮箱不再强制验证
      const verifyToken = needVerify ? randomToken() : null;
      const verifyExpires = needVerify ? new Date(Date.now() + 24 * 3600 * 1000).toISOString() : null;

      const hash = await hashPassword(password);
      const inserted = await env.DB.prepare(
        "INSERT INTO users (email, username, password_hash, role, email_verified, verify_token, verify_expires) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id"
      ).bind(email, username, hash, role, needVerify ? 0 : 1, verifyToken, verifyExpires).first();

      if (needVerify) {
        try {
          await sendVerifyMail(env, url.origin, { email, username }, verifyToken);
        } catch (e) {
          console.error("[mail]", e);
        }
      }

      const token = await createSession(env, inserted.id);
      const fresh = await env.DB.prepare(
        "SELECT id, email, username, role, avatar, email_verified, created_at, banned_at, ban_reason, muted_at, mute_reason FROM users WHERE id = ?"
      ).bind(inserted.id).first();

      return json({ user: fresh, needsVerification: needVerify }, 200, { "set-cookie": sessionCookie(token) });
    }

    if (path === "/auth/login" && method === "POST") {
      const body = await request.json();
      const email = cleanText(body.email, 120).toLowerCase();
      const password = String(body.password || "");

      const row = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
      if (!row || !(await verifyPassword(password, row.password_hash))) {
        throw httpError(401, "邮箱或密码错误");
      }
      if (row.banned_at) throw httpError(403, "账号已被封禁" + (row.ban_reason ? `：${row.ban_reason}` : ""));

      const token = await createSession(env, row.id);
      const user2 = await env.DB.prepare(
        "SELECT id, email, username, role, avatar, email_verified, created_at, banned_at, ban_reason, muted_at, mute_reason FROM users WHERE id = ?"
      ).bind(row.id).first();
      return json({ user: user2 }, 200, { "set-cookie": sessionCookie(token) });
    }

    if (path === "/auth/logout" && method === "POST") {
      const token = parseCookies(request)[SESSION_COOKIE];
      if (token) {
        const tokenHash = await sha256Hex(token);
        await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
      }
      return json({ ok: true }, 200, { "set-cookie": clearCookie() });
    }

    if (path === "/auth/me" && method === "PATCH") {
      requireLogin(user);
      const body = await request.json();
      const updates = [];
      const binds = [];

      if (body.username !== undefined) {
        const username = cleanText(body.username, 20);
        if (!USERNAME_RE.test(username)) throw httpError(400, "用户名 2-20 位，可含中文/字母/数字/._-");
        const taken = await env.DB.prepare("SELECT id FROM users WHERE username = ? AND id <> ?")
          .bind(username, user.id).first();
        if (taken) throw httpError(409, "用户名已被使用");
        updates.push("username = ?");
        binds.push(username);
      }

      if (body.avatar !== undefined) {
        updates.push("avatar = ?");
        binds.push(cleanAvatar(body.avatar));
      }

      if (body.newPassword) {
        const current = String(body.currentPassword || "");
        const row = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(user.id).first();
        if (!(await verifyPassword(current, row.password_hash))) throw httpError(400, "当前密码不正确");
        const np = String(body.newPassword);
        if (np.length < 6) throw httpError(400, "新密码至少 6 位");
        updates.push("password_hash = ?");
        binds.push(await hashPassword(np));
      }

      if (!updates.length) return json({ user });

      binds.push(user.id);
      await env.DB.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).bind(...binds).run();
      const fresh = await env.DB.prepare(
        "SELECT id, email, username, role, avatar, email_verified, created_at, banned_at, ban_reason, muted_at, mute_reason FROM users WHERE id = ?"
      ).bind(user.id).first();
      return json({ user: fresh });
    }

    /* ---- 邮箱验证 ---- */
    if (path === "/auth/verify" && method === "GET") {
      const token = url.searchParams.get("token") || "";
      if (!token) throw httpError(400, "缺少验证令牌");

      const row = await env.DB.prepare(
        "SELECT id, email, username, verify_expires FROM users WHERE verify_token = ?"
      ).bind(token).first();

      if (!row) throw httpError(400, "验证链接无效或已被使用");
      if (row.verify_expires && new Date(row.verify_expires).getTime() < Date.now()) {
        throw httpError(410, "验证链接已过期，请在账号页重新发送");
      }

      await env.DB.prepare(
        "UPDATE users SET email_verified = 1, verify_token = NULL, verify_expires = NULL WHERE id = ?"
      ).bind(row.id).run();

      return json({ ok: true, email: row.email, username: row.username });
    }

    if (path === "/auth/resend" && method === "POST") {
      if (!mailConfigured(env)) throw httpError(503, "邮件服务未配置，请联系管理员");

      let target = user;
      let email = "";
      if (!target) {
        const body = await request.json().catch(() => ({}));
        email = cleanText(body.email, 120).toLowerCase();
        if (!email) throw httpError(400, "请输入邮箱");
        const row = await env.DB.prepare("SELECT id, email, username, email_verified FROM users WHERE email = ?")
          .bind(email).first();
        if (!row) throw httpError(404, "该邮箱未注册");
        if (row.email_verified) return json({ ok: true, alreadyVerified: true });
        target = row;
        email = row.email;
      } else {
        email = target.email;
        if (target.email_verified) return json({ ok: true, alreadyVerified: true });
      }

      const token = randomToken();
      const expires = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      await env.DB.prepare("UPDATE users SET verify_token = ?, verify_expires = ? WHERE id = ?")
        .bind(token, expires, target.id).run();

      try {
        await sendVerifyMail(env, url.origin, { email, username: target.username }, token);
      } catch (e) {
        console.error("[mail]", e);
        throw httpError(502, "验证邮件发送失败，请稍后再试");
      }

      return json({ ok: true });
    }

    /* ---- 站点设置（外观） ---- */
    if (path === "/settings" && method === "GET") {
      const rows = await env.DB.prepare("SELECT key, value FROM settings").all();
      const map = {};
      for (const r of rows.results || []) map[r.key] = r.value;
      return json({ settings: map });
    }

    if (path === "/settings" && method === "PUT") {
      requireStaff(user);
      const body = await request.json();
      const allowed = [
        "background_type", "background_value", "background_dim",
        "background_blur", "glass_blur", "glass_alpha", "background_preset",
      ];
      const stmts = [];
      for (const key of allowed) {
        if (body[key] === undefined) continue;
        const value = String(body[key]).slice(0, 500);
        stmts.push(env.DB.prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now')) " +
          "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
        ).bind(key, value));
      }
      if (!stmts.length) throw httpError(400, "没有可保存的设置");
      await env.DB.batch(stmts);
      return json({ ok: true });
    }

    /* ---- 公告 ---- */
    if (path === "/announcements" && method === "GET") {
      const kind = url.searchParams.get("kind") || "all";
      const rows = kind === "all"
        ? await env.DB.prepare("SELECT * FROM announcements ORDER BY pinned DESC, created_at DESC LIMIT 100").all()
        : await env.DB.prepare("SELECT * FROM announcements WHERE kind = ? ORDER BY pinned DESC, created_at DESC LIMIT 100").bind(kind).all();
      return json({ announcements: rows.results || [] });
    }

    if (path === "/announcements" && method === "POST") {
      requireStaff(user);
      const body = await request.json();
      const title = cleanText(body.title, 100);
      const text = cleanText(body.body, 8000);
      const kind = body.kind === "emergency" ? "emergency" : "normal";
      if (!title || !text) throw httpError(400, "标题和内容不能为空");
      const row = await env.DB.prepare(
        "INSERT INTO announcements (title, body, kind, pinned, author_id) VALUES (?, ?, ?, ?, ?) RETURNING *"
      ).bind(title, text, kind, body.pinned ? 1 : 0, user.id).first();
      return json({ announcement: row }, 201);
    }

    if (segments[0] === "announcements" && segments[1] && (method === "PATCH" || method === "DELETE")) {
      requireStaff(user);
      const id = Number(segments[1]);
      if (method === "DELETE") {
        await env.DB.prepare("DELETE FROM announcements WHERE id = ?").bind(id).run();
        return json({ ok: true });
      }
      const body = await request.json();
      const title = body.title !== undefined ? cleanText(body.title, 100) : undefined;
      const text = body.body !== undefined ? cleanText(body.body, 8000) : undefined;
      const kind = body.kind !== undefined ? (body.kind === "emergency" ? "emergency" : "normal") : undefined;
      const pinned = body.pinned !== undefined ? (body.pinned ? 1 : 0) : undefined;

      const sets = [];
      const binds = [];
      if (title !== undefined) { sets.push("title = ?"); binds.push(title); }
      if (text !== undefined) { sets.push("body = ?"); binds.push(text); }
      if (kind !== undefined) { sets.push("kind = ?"); binds.push(kind); }
      if (pinned !== undefined) { sets.push("pinned = ?"); binds.push(pinned); }
      sets.push("updated_at = datetime('now')");
      binds.push(id);
      await env.DB.prepare(`UPDATE announcements SET ${sets.join(", ")} WHERE id = ?`).bind(...binds).run();
      const row = await env.DB.prepare("SELECT * FROM announcements WHERE id = ?").bind(id).first();
      return json({ announcement: row });
    }

    /* ---- 更新内容（帖子） ---- */
    if (path === "/posts" && method === "GET") {
      const rows = await env.DB.prepare(
        "SELECT id, slug, title, substr(body, 1, 260) AS excerpt, created_at, updated_at FROM posts ORDER BY created_at DESC LIMIT 100"
      ).all();
      return json({ posts: rows.results || [] });
    }

    if (segments[0] === "posts" && segments[1] && method === "GET" && !segments[2]) {
      const row = await env.DB.prepare("SELECT * FROM posts WHERE slug = ?").bind(segments[1]).first();
      if (!row) throw httpError(404, "文章不存在");
      return json({ post: row });
    }

    if (path === "/posts" && method === "POST") {
      requireStaff(user);
      const body = await request.json();
      const title = cleanText(body.title, 120);
      const text = cleanText(body.body, 20000);
      if (!title || !text) throw httpError(400, "标题和内容不能为空");
      const slug = cleanText(body.slug, 80) ? slugify(body.slug) : slugify(title) + "-" + Date.now().toString(36).slice(-4);
      const row = await env.DB.prepare(
        "INSERT INTO posts (slug, title, body, author_id) VALUES (?, ?, ?, ?) RETURNING *"
      ).bind(slug, title, text, user.id).first();
      return json({ post: row }, 201);
    }

    if (segments[0] === "posts" && segments[1] && (method === "PATCH" || method === "DELETE")) {
      requireStaff(user);
      const row = await env.DB.prepare("SELECT * FROM posts WHERE slug = ?").bind(segments[1]).first();
      if (!row) throw httpError(404, "文章不存在");

      if (method === "DELETE") {
        await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(row.id).run();
        return json({ ok: true });
      }

      const body = await request.json();
      const title = body.title !== undefined ? cleanText(body.title, 120) : row.title;
      const text = body.body !== undefined ? cleanText(body.body, 20000) : row.body;
      await env.DB.prepare("UPDATE posts SET title = ?, body = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(title, text, row.id).run();
      const fresh = await env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(row.id).first();
      return json({ post: fresh });
    }

    /* ---- 评论 ---- */
    if (path === "/comments" && method === "GET") {
      const type = url.searchParams.get("target_type") || "";
      const id = Number(url.searchParams.get("target_id") || 0);
      if (!["post", "announcement", "server"].includes(type) || !id) throw httpError(400, "参数不正确");
      const rows = await env.DB.prepare(
        `SELECT c.id, c.body, c.created_at, c.user_id, u.username, u.role, u.avatar
           FROM comments c JOIN users u ON u.id = c.user_id
          WHERE c.target_type = ? AND c.target_id = ? AND c.deleted_at IS NULL
          ORDER BY c.created_at ASC LIMIT 300`
      ).bind(type, id).all();
      return json({ comments: rows.results || [] });
    }

    if (path === "/comments" && method === "POST") {
      const me = requireLogin(user);
      if (me.muted_at) throw httpError(403, "你已被禁言" + (me.mute_reason ? `：${me.mute_reason}` : ""));
      const body = await request.json();
      const type = body.target_type;
      const id = Number(body.target_id || 0);
      const text = cleanText(body.body, 1000);
      if (!["post", "announcement", "server"].includes(type) || !id) throw httpError(400, "参数不正确");
      if (!text) throw httpError(400, "评论不能为空");

      const row = await env.DB.prepare(
        "INSERT INTO comments (target_type, target_id, user_id, body) VALUES (?, ?, ?, ?) RETURNING *"
      ).bind(type, id, me.id, text).first();
      return json({ comment: { ...row, username: me.username, role: me.role } }, 201);
    }

    if (segments[0] === "comments" && segments[1] && method === "DELETE") {
      const me = requireLogin(user);
      const id = Number(segments[1]);
      const row = await env.DB.prepare("SELECT * FROM comments WHERE id = ?").bind(id).first();
      if (!row) throw httpError(404, "评论不存在");
      const staff = me.role === "admin" || me.role === "owner";
      if (row.user_id !== me.id && !staff) throw httpError(403, "无权限删除该评论");
      await env.DB.prepare("UPDATE comments SET deleted_at = datetime('now') WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    /* ---- 服务器 ---- */
    if (path === "/servers" && method === "GET") {
      const rows = await env.DB.prepare("SELECT * FROM servers ORDER BY id ASC").all();
      return json({ servers: rows.results || [] });
    }

    if (segments[0] === "servers" && segments[1] && method === "GET") {
      const row = await env.DB.prepare("SELECT * FROM servers WHERE slug = ?").bind(segments[1]).first();
      if (!row) throw httpError(404, "服务器不存在");
      return json({ server: row });
    }

    if (path === "/servers" && method === "POST") {
      requireStaff(user);
      const body = await request.json();
      const name = cleanText(body.name, 60);
      const address = cleanText(body.address, 80);
      const port = Number(body.port || 7777);
      if (!name || !address) throw httpError(400, "名称与地址必填");
      const slug = slugify(body.slug || name) + "-" + Date.now().toString(36).slice(-3);
      const row = await env.DB.prepare(
        "INSERT INTO servers (slug, name, address, port, description, tags, accent, icon) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *"
      ).bind(slug, name, address, port, cleanText(body.description, 2000), cleanText(body.tags, 200), cleanText(body.accent, 20) || "#00E5FF", cleanIcon(body.icon)).first();
      return json({ server: row }, 201);
    }

    if (segments[0] === "servers" && segments[1] && (method === "PATCH" || method === "DELETE")) {
      requireStaff(user);
      const row = await env.DB.prepare("SELECT * FROM servers WHERE slug = ?").bind(segments[1]).first();
      if (!row) throw httpError(404, "服务器不存在");
      if (method === "DELETE") {
        await env.DB.prepare("DELETE FROM servers WHERE id = ?").bind(row.id).run();
        return json({ ok: true });
      }
      const body = await request.json();
      await env.DB.prepare(
        "UPDATE servers SET name = ?, address = ?, port = ?, description = ?, tags = ?, accent = ?, icon = ? WHERE id = ?"
      ).bind(
        body.name !== undefined ? cleanText(body.name, 60) : row.name,
        body.address !== undefined ? cleanText(body.address, 80) : row.address,
        body.port !== undefined ? Number(body.port) : row.port,
        body.description !== undefined ? cleanText(body.description, 2000) : row.description,
        body.tags !== undefined ? cleanText(body.tags, 200) : row.tags,
        body.accent !== undefined ? cleanText(body.accent, 20) : row.accent,
        body.icon !== undefined ? cleanIcon(body.icon) : row.icon,
        row.id
      ).run();
      const fresh = await env.DB.prepare("SELECT * FROM servers WHERE id = ?").bind(row.id).first();
      return json({ server: fresh });
    }

    /* ---- 服务器查询（代理） ---- */
    if (path === "/query" && method === "GET") {
      const q = url.searchParams.get("q") || "";
      const data = await queryServers(q);
      return json(data);
    }

    /* ---- 管理员：用户管理 ---- */
    if (path === "/admin/users" && method === "GET") {
      requireStaff(user);
      const q = (url.searchParams.get("q") || "").trim();
      const like = `%${q}%`;
      const rows = await env.DB.prepare(
        `SELECT id, email, username, role, avatar, email_verified, created_at, banned_at, ban_reason, muted_at, mute_reason
           FROM users
          WHERE (? = '' OR username LIKE ? OR email LIKE ?)
          ORDER BY id ASC LIMIT 300`
      ).bind(q, like, like).all();
      return json({ users: rows.results || [] });
    }

    if (segments[0] === "admin" && segments[1] === "users" && segments[2] && method === "PATCH") {
      const me = requireStaff(user);
      const id = Number(segments[2]);
      const target = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
      if (!target) throw httpError(404, "用户不存在");

      const body = await request.json();

      // 角色变更仅持有者可用
      if (body.role !== undefined) {
        requireOwner(me);
        const role = body.role === "admin" ? "admin" : body.role === "owner" ? "owner" : "user";
        if (target.role === "owner" && role !== "owner") {
          const owners = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'").first();
          if ((owners?.n || 0) <= 1) throw httpError(400, "至少需要保留一名持有者");
        }
        await env.DB.prepare("UPDATE users SET role = ? WHERE id = ?").bind(role, id).run();
      }

      if (target.role === "owner" && me.role !== "owner") throw httpError(403, "不能操作持有者账号");

      if (body.banned !== undefined) {
        if (target.role === "owner") throw httpError(403, "不能封禁持有者");
        if (body.banned) {
          await env.DB.prepare("UPDATE users SET banned_at = datetime('now'), ban_reason = ? WHERE id = ?")
            .bind(cleanText(body.ban_reason, 200), id).run();
          await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
        } else {
          await env.DB.prepare("UPDATE users SET banned_at = NULL, ban_reason = NULL WHERE id = ?").bind(id).run();
        }
      }

      if (body.email_verified !== undefined) {
        await env.DB.prepare(
          "UPDATE users SET email_verified = ?, verify_token = NULL, verify_expires = NULL WHERE id = ?"
        ).bind(body.email_verified ? 1 : 0, id).run();
      }

      if (body.muted !== undefined) {
        const wasMuted = Boolean(target.muted_at);
        if (body.muted) {
          const reason = cleanText(body.mute_reason, 200);
          await env.DB.prepare("UPDATE users SET muted_at = datetime('now'), mute_reason = ? WHERE id = ?")
            .bind(reason, id).run();
          if (!wasMuted) {
            await env.DB.prepare(
              "INSERT INTO messages (user_id, kind, title, body) VALUES (?, 'mute', ?, ?)"
            ).bind(id, "您已被禁言", reason
              ? `禁言原因：${reason}\n禁言期间无法发表评论和发送私信。`
              : "管理员已对你的账号执行禁言。禁言期间无法发表评论和发送私信。").run();
          }
        } else {
          await env.DB.prepare("UPDATE users SET muted_at = NULL, mute_reason = NULL WHERE id = ?").bind(id).run();
          if (wasMuted) {
            await env.DB.prepare(
              "INSERT INTO messages (user_id, kind, title, body) VALUES (?, 'mute', ?, ?)"
            ).bind(id, "禁言已解除", "你的禁言已被解除，现在可以正常发表评论和发送私信。").run();
          }
        }
      }

      const fresh = await env.DB.prepare(
        "SELECT id, email, username, role, avatar, email_verified, created_at, banned_at, ban_reason, muted_at, mute_reason FROM users WHERE id = ?"
      ).bind(id).first();
      return json({ user: fresh });
    }

    /* ---- 私信 ---- */
    if (path === "/messages" && method === "GET") {
      const me = requireLogin(user);
      const rows = await env.DB.prepare(
        "SELECT id, kind, title, body, related_type, related_id, read_at, created_at FROM messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 200"
      ).bind(me.id).all();
      const unread = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND read_at IS NULL"
      ).bind(me.id).first();
      return json({ messages: rows.results || [], unread: unread?.n || 0 });
    }

    if (path === "/messages/unread" && method === "GET") {
      const me = requireLogin(user);
      const [sys, dm] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND read_at IS NULL")
          .bind(me.id).first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM dm_messages WHERE recipient_id = ? AND read_at IS NULL")
          .bind(me.id).first(),
      ]);
      return json({ unread: (sys?.n || 0) + (dm?.n || 0), system: sys?.n || 0, direct: dm?.n || 0 });
    }

    if (path === "/messages/read-all" && method === "POST") {
      const me = requireLogin(user);
      await env.DB.prepare("UPDATE messages SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL")
        .bind(me.id).run();
      return json({ ok: true });
    }

    if (segments[0] === "messages" && segments[1] && segments[2] === "read" && method === "POST") {
      const me = requireLogin(user);
      await env.DB.prepare("UPDATE messages SET read_at = datetime('now') WHERE id = ? AND user_id = ?")
        .bind(Number(segments[1]), me.id).run();
      return json({ ok: true });
    }

    /* ---- 用户私聊 ---- */
    if (path === "/users/search" && method === "GET") {
      const me = requireLogin(user);
      const q = cleanText(url.searchParams.get("q") || "", 40);
      if (!q) return json({ users: [] });
      const like = `%${q}%`;
      const rows = await env.DB.prepare(
        `SELECT id, username, avatar, role FROM users
          WHERE id <> ? AND banned_at IS NULL AND (username LIKE ? OR email LIKE ?)
          ORDER BY username LIMIT 20`
      ).bind(me.id, like, like).all();
      return json({ users: rows.results || [] });
    }

    if (path === "/dm/threads" && method === "GET") {
      const me = requireLogin(user);
      const rows = await env.DB.prepare(
        `WITH merged AS (
           SELECT * FROM dm_messages WHERE sender_id = ?1 OR recipient_id = ?1
         ), ranked AS (
           SELECT *,
             CASE WHEN sender_id = ?1 THEN recipient_id ELSE sender_id END AS other_id,
             SUM(CASE WHEN recipient_id = ?1 AND read_at IS NULL THEN 1 ELSE 0 END)
               OVER (PARTITION BY CASE WHEN sender_id = ?1 THEN recipient_id ELSE sender_id END) AS unread,
             ROW_NUMBER() OVER (
               PARTITION BY CASE WHEN sender_id = ?1 THEN recipient_id ELSE sender_id END
               ORDER BY created_at DESC, id DESC
             ) AS rn
           FROM merged
         )
         SELECT r.other_id, r.body, r.created_at, r.sender_id, r.unread,
                u.username, u.avatar, u.role
           FROM ranked r LEFT JOIN users u ON u.id = r.other_id
          WHERE r.rn = 1
          ORDER BY r.created_at DESC LIMIT 100`
      ).bind(me.id).all();
      return json({ threads: rows.results || [] });
    }

    if (segments[0] === "dm" && segments[1] && segments[1] !== "threads") {
      const me = requireLogin(user);
      const otherId = Number(segments[1]);
      if (!Number.isInteger(otherId) || otherId <= 0) throw httpError(400, "用户不存在");
      if (otherId === me.id) throw httpError(400, "不能和自己私聊");

      const other = await env.DB.prepare(
        "SELECT id, username, avatar, role, banned_at, muted_at FROM users WHERE id = ?"
      ).bind(otherId).first();
      if (!other) throw httpError(404, "用户不存在");

      if (method === "GET") {
        await env.DB.prepare(
          "UPDATE dm_messages SET read_at = datetime('now') WHERE sender_id = ? AND recipient_id = ? AND read_at IS NULL"
        ).bind(otherId, me.id).run();

        const rows = await env.DB.prepare(
          `SELECT id, sender_id, recipient_id, body, read_at, created_at FROM dm_messages
            WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
            ORDER BY created_at ASC, id ASC LIMIT 300`
        ).bind(me.id, otherId, otherId, me.id).all();

        return json({
          user: { id: other.id, username: other.username, avatar: other.avatar, role: other.role },
          messages: rows.results || [],
        });
      }

      if (method === "POST") {
        if (me.muted_at) throw httpError(403, "你已被禁言" + (me.mute_reason ? `：${me.mute_reason}` : ""));
        if (other.banned_at) throw httpError(403, "对方账号已被封禁");
        if (other.muted_at) {
          // 对方被禁言仍可接收，不阻断
        }

        const body = await request.json();
        const text = cleanText(body.body, 1000);
        if (!text) throw httpError(400, "消息不能为空");

        const row = await env.DB.prepare(
          "INSERT INTO dm_messages (sender_id, recipient_id, body) VALUES (?, ?, ?) RETURNING id"
        ).bind(me.id, otherId, text).first();

        return json({ ok: true, id: row?.id });
      }
    }

    /* ---- 意见投稿 ---- */
    if (path === "/submissions" && method === "POST") {
      const body = await request.json();
      const steamId = String(body.steam_id || "").replace(/\s/g, "");
      const title = cleanText(body.title, 120);
      const content = cleanText(body.content, 4000);

      if (!/^7656119\d{10}$/.test(steamId)) throw httpError(400, "请输入正确的 Steam64 ID（17 位，7656119 开头）");
      if (!title) throw httpError(400, "标题不能为空");
      if (!content) throw httpError(400, "投稿内容不能为空");

      const row = await env.DB.prepare(
        "INSERT INTO submissions (user_id, steam_id, title, content) VALUES (?, ?, ?, ?) RETURNING id"
      ).bind(user?.id ?? null, steamId, title, content).first();

      return json({ ok: true, id: row?.id });
    }

    if (path === "/submissions" && method === "GET") {
      requireStaff(user);
      const rows = await env.DB.prepare(
        "SELECT * FROM submissions ORDER BY created_at DESC LIMIT 300"
      ).all();
      return json({ submissions: rows.results || [] });
    }

    if (segments[0] === "submissions" && segments[1] && method === "PATCH") {
      requireStaff(user);
      const id = Number(segments[1]);
      const body = await request.json();
      const status = ["open", "replied", "closed"].includes(body.status) ? body.status : "open";
      await env.DB.prepare("UPDATE submissions SET status = ? WHERE id = ?").bind(status, id).run();
      return json({ ok: true });
    }

    /* ---- 意见反馈 ---- */
    if (path === "/feedback" && method === "POST") {
      const body = await request.json();
      const steamId = String(body.steam_id || "").replace(/\s/g, "");
      const content = cleanText(body.content, 2000);
      const contact = cleanText(body.contact, 120);
      const category = ["suggestion", "bug", "report", "other"].includes(body.category) ? body.category : "suggestion";

      if (!/^7656119\d{10}$/.test(steamId)) throw httpError(400, "请输入正确的 Steam64 ID（17 位，7656119 开头）");
      if (!content) throw httpError(400, "反馈内容不能为空");

      const row = await env.DB.prepare(
        "INSERT INTO feedback (user_id, steam_id, contact, category, content) VALUES (?, ?, ?, ?, ?) RETURNING id"
      ).bind(user?.id ?? null, steamId, contact, category, content).first();

      return json({ ok: true, id: row?.id });
    }

    if (path === "/feedback" && method === "GET") {
      requireStaff(user);
      const rows = await env.DB.prepare(
        "SELECT * FROM feedback ORDER BY created_at DESC LIMIT 300"
      ).all();
      return json({ feedback: rows.results || [] });
    }

    if (segments[0] === "feedback" && segments[1] && method === "PATCH") {
      requireStaff(user);
      const id = Number(segments[1]);
      const body = await request.json();
      const status = body.status === "resolved" ? "resolved" : "open";
      await env.DB.prepare("UPDATE feedback SET status = ? WHERE id = ?").bind(status, id).run();
      return json({ ok: true });
    }

    if (segments[0] === "feedback" && segments[1] && segments[2] === "reply" && method === "POST") {
      requireStaff(user);
      const id = Number(segments[1]);
      const body = await request.json();
      const text = cleanText(body.body, 2000);
      if (!text) throw httpError(400, "回复内容不能为空");

      const fb = await env.DB.prepare("SELECT * FROM feedback WHERE id = ?").bind(id).first();
      if (!fb) throw httpError(404, "反馈不存在");
      if (!fb.user_id) throw httpError(400, "该反馈是未登录提交的，无法私信回复");

      await env.DB.prepare(
        "INSERT INTO messages (user_id, kind, title, body, related_type, related_id) VALUES (?, 'feedback', ?, ?, 'feedback', ?)"
      ).bind(fb.user_id, "反馈回复", text, id).run();

      await env.DB.prepare("UPDATE feedback SET status = 'resolved' WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    if (segments[0] === "submissions" && segments[1] && segments[2] === "reply" && method === "POST") {
      requireStaff(user);
      const id = Number(segments[1]);
      const body = await request.json();
      const text = cleanText(body.body, 2000);
      if (!text) throw httpError(400, "回复内容不能为空");

      const sub = await env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(id).first();
      if (!sub) throw httpError(404, "投稿不存在");
      if (!sub.user_id) throw httpError(400, "该投稿是未登录提交的，无法私信回复");

      await env.DB.prepare(
        "INSERT INTO messages (user_id, kind, title, body, related_type, related_id) VALUES (?, 'submission', ?, ?, 'submission', ?)"
      ).bind(sub.user_id, "投稿回复", text, id).run();

      await env.DB.prepare("UPDATE submissions SET status = 'replied' WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    /* ---- 统计 ---- */
    if (path === "/stats" && method === "GET") {
      const [users, posts, comments, announcements, servers] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM users").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM posts").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM comments WHERE deleted_at IS NULL").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM announcements").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM servers").first(),
      ]);
      return json({
        mailConfigured: mailConfigured(env),
        users: users?.n || 0,
        posts: posts?.n || 0,
        comments: comments?.n || 0,
        announcements: announcements?.n || 0,
        servers: servers?.n || 0,
      });
    }

    throw httpError(404, "接口不存在");
  } catch (err) {
    const status = err?.status || 500;
    if (status >= 500) console.error("[api]", err?.stack || err);
    return json({ error: err?.message || "服务器内部错误" }, status);
  }
}
