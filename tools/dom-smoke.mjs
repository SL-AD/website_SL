// 轻量 DOM 打桩：验证 app.js 能完整启动并渲染（无浏览器环境）
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

const nodes = new Map();
function makeNode(id) {
  if (!nodes.has(id)) {
    nodes.set(id, {
      id, innerHTML: '', textContent: '', value: '', dataset: {},
      style: { setProperty(){} }, classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
      appendChild(){}, remove(){}, querySelector: () => null, querySelectorAll: () => [],
      addEventListener(){}, onclick: null, outerHTML: '',
    });
  }
  return nodes.get(id);
}

const ctx = {
  console, URLSearchParams, TextDecoder,
  document: {
    getElementById: (id) => makeNode(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => makeNode(Math.random().toString(36)),
    body: { appendChild(){}, style: {} },
    documentElement: { style: { setProperty(){} } },
    addEventListener(){},
  },
  window: { addEventListener(){}, location: { hash: '', href: '' } },
  location: { hash: '', href: '' },
  navigator: { clipboard: { writeText: async () => {} } },
  fetch: async (url) => {
    const u = String(url);
    let data = {};
    if (u.includes('/auth/me')) data = { user: null };
    else if (u.includes('/auth/providers')) data = { github: true, google: false };
    else if (u.includes('/announcements')) data = { announcements: [
      { id: 1, title: '测试公告', body: '<color=#0ff>富文本</color>\\n第二行', kind: 'normal', pinned: 1, created_at: '2026-12-01 10:00:00' },
    ] };
    else if (u.includes('/stats')) data = { users: 1, posts: 1, comments: 1, announcements: 1, servers: 1 };
    else if (u.includes('/settings')) data = { settings: {} };
    else if (u.includes('/posts')) data = { posts: [{ slug: 'a', title: '更新', excerpt: '摘要', created_at: '2026-12-01 10:00:00' }] };
    else if (u.includes('/servers')) data = { servers: [{ slug: 'huangpu', name: '黄埔', address: '1.2.3.4', port: 7777, tags: 'a,b', description: '<size=15>小字</size>', accent: '#0ff' }] };
    return { ok: true, json: async () => data };
  },
  setInterval: () => 0,
  setTimeout: (fn) => { try { fn(); } catch {} return 0; },
  confirm: () => true,
  prompt: () => '',
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
};
ctx.globalThis = ctx;
vm.createContext(ctx);

try {
  vm.runInContext(code, ctx, { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 500));
  const html = nodes.get('app')?.innerHTML || '';
  console.log('render length:', html.length);
  console.log('has hero:', html.includes('黄埔军校'));
  console.log('has reveal:', html.includes('reveal'));
  console.log('has progress:', html.includes('grid-layer'));
} catch (e) {
  console.error('EVAL ERROR:', e.message);
  process.exit(1);
}
