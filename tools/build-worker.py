#!/usr/bin/env python3
"""把 public/ 与 functions/api 打包成单文件 worker.js（无需 wrangler）。

用法:
  python3 tools/build-worker.py
产物:
  worker.js（可直接用 Workers API 上传）
"""
import base64
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent


def b64(path: pathlib.Path) -> str:
    return base64.b64encode(path.read_bytes()).decode()


index_b64 = b64(ROOT / "public/index.html")
css_b64 = b64(ROOT / "public/styles.css")
js_b64 = b64(ROOT / "public/app.js")

api = (ROOT / "functions/api/[[path]].js").read_text(encoding="utf-8")
api = api.replace("export async function onRequest(context)", "async function handleApi(context)")

worker = f"""// 黄埔军校官网 —— 单文件 Worker（静态资源内嵌 + API + D1）
const ASSETS = {{ index: "{index_b64}", css: "{css_b64}", js: "{js_b64}" }};

function decodeB64(b64) {{
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}}

const INDEX_HTML = decodeB64(ASSETS.index);
const STYLES_CSS = decodeB64(ASSETS.css);
const APP_JS = decodeB64(ASSETS.js);

{api}

function asset(body, type) {{
  return new Response(body, {{
    headers: {{ "content-type": type, "cache-control": "public, max-age=60" }},
  }});
}}

export default {{
  async fetch(request, env, ctx) {{
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname.startsWith("/api/")) {{
      const segments = pathname.slice(5).split("/").filter(Boolean).map((part) => {{
        try {{ return decodeURIComponent(part); }}
        catch {{ return part; }}
      }});
      return handleApi({{ request, env, params: {{ path: segments }} }});
    }}

    if (pathname === "/" || pathname === "/index.html") return asset(INDEX_HTML, "text/html; charset=utf-8");
    if (pathname === "/styles.css") return asset(STYLES_CSS, "text/css; charset=utf-8");
    if (pathname === "/app.js") return asset(APP_JS, "application/javascript; charset=utf-8");
    if (pathname === "/favicon.ico") return new Response(null, {{ status: 204 }});

    return asset(INDEX_HTML, "text/html; charset=utf-8");
  }},
}};
"""

(ROOT / "worker.js").write_text(worker, encoding="utf-8")
print(f"worker.js 生成完毕：{(ROOT / 'worker.js').stat().st_size} bytes")
