import { WAT_SOURCE, buildStreamCoreWasm } from "./wasm-core.ts";

let cachedWasm: Uint8Array | null = null;
function getWasmBytes(): Uint8Array {
  if (!cachedWasm) cachedWasm = buildStreamCoreWasm();
  return cachedWasm;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === "/wasm/stream-core.wasm") {
      const wasm = getWasmBytes();
      return new Response(wasm as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": "application/wasm",
          "Cache-Control": "no-store",
        },
      });
    }

    if (pathname === "/wasm/stream-core.wat") {
      return new Response(WAT_SOURCE, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    if (pathname === "/" || pathname === "/index.html") {
      const wasm = getWasmBytes();
      return new Response(buildIndexHtml(wasm.byteLength), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    return env.ASSETS.fetch(request);
  },
};

function buildIndexHtml(wasmByteLength: number): string {
  const escapedWat = WAT_SOURCE
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Zero-Framework .wat Streaming UI — Minimal Wasm + Native HTML/CSS</title>
  <meta name="description" content="Sub-4KiB compiled WebAssembly (.wat) streaming parser + Declarative Shadow DOM, Popover API, Invoker Commands (commandfor), and CSS Anchor Positioning without client UI frameworks.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Newsreader:opsz,wght@6..72,500;6..72,600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="eyebrow-row">
        <div class="breadcrumb-links">
          <span>Platform Probe 05</span>
          <a href="https://aifoc.us/wat-the-heck/" target="_blank" rel="noopener">Essay: Why Ship JavaScript At All?</a>
          <a href="https://github.com/PaulKinlan/zero-js-wat-web" target="_blank" rel="noopener">GitHub Source</a>
          <a href="/wasm/stream-core.wat" target="_blank" rel="noopener">/wasm/stream-core.wat</a>
          <a href="/wasm/stream-core.wasm" target="_blank" rel="noopener">/wasm/stream-core.wasm (${wasmByteLength} B)</a>
        </div>
        <div class="pill">.wasm Binary: ${wasmByteLength} bytes</div>
      </div>
      <h1>Zero-Framework .wat Streaming UI</h1>
      <p class="hero-thesis">
        <strong>What this explores:</strong> If tools generate code dynamically, why ship megabytes of JS framework runtime just for streaming diffs, scoped cards, overlays, and dialogs? Here a <strong>${wasmByteLength}-byte Wasm module</strong> pairs with native <code>shadowrootmode="open"</code>, <code>popover</code>, <code>commandfor</code> Invoker Commands, and CSS Anchor Positioning.
      </p>
    </div>
  </header>

  <main>
    <div class="guide-band">
      <div class="panel" style="margin-bottom:0">
        <h2>How This Works &amp; 3 Things To Try</h2>
        <p class="lead">The Cloudflare Worker compiles raw WebAssembly opcodes directly into <code>/wasm/stream-core.wasm</code> (${wasmByteLength} bytes). The browser instantiates it, writes UTF-8 tokens into linear memory at <code>0x0100</code>, and reads 5 computed integers out of <code>0x00..0x13</code>.</p>
        <ol class="experiments-list">
          <li><strong>Stream text into Wasm memory:</strong> Click <em>Simulate Token Stream</em> to watch each word stream into Wasm linear memory while the Declarative Shadow DOM counters and hex dump update live.</li>
          <li><strong>Diff prefixes at machine speed:</strong> Edit Text B in <em>Linear Prefix Diff</em> to watch <code>diff_prefix()</code> compute the exact first differing byte index (or <code>-1</code> when identical).</li>
          <li><strong>Inspect native zero-JS overlays:</strong> Click <em>Toggle Anchored Popover</em> (CSS Anchor Positioning + <code>commandfor="toggle-popover"</code>) and <em>Byte Budget Modal</em> (native <code>&lt;dialog&gt;</code>).</li>
        </ol>
      </div>

      <div class="panel" style="margin-bottom:0">
        <h2>Native Browser Stack (No Framework Runtime)</h2>
        <div class="diagram-wrap">
          <svg viewBox="0 0 560 165" width="100%" aria-label="Wasm and native HTML architecture">
            <rect x="10" y="16" width="166" height="132" rx="6" fill="#eff6ff" stroke="#1d4ed8" />
            <text x="93" y="40" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" font-weight="700" fill="#1e3a8a">stream-core.wasm (${wasmByteLength} B)</text>
            <text x="93" y="64" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" fill="#1d4ed8">mem[0x00..0x13]: metrics</text>
            <text x="93" y="82" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" fill="#1d4ed8">mem[0x0100+]: UTF-8 text</text>
            <text x="93" y="102" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" fill="#57534e">analyze_utf8() · diff_prefix()</text>

            <line x1="178" y1="82" x2="210" y2="82" stroke="#78716c" stroke-width="1.5" />

            <rect x="212" y="16" width="156" height="132" rx="6" fill="#ffffff" stroke="#cfc8b8" />
            <text x="290" y="40" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" font-weight="700" fill="#161614">Minimal JS Bridge</text>
            <text x="290" y="64" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" fill="#57534e">instantiateStreaming()</text>
            <text x="290" y="82" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" fill="#57534e">TextEncoder -> mem</text>
            <text x="290" y="100" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" fill="#57534e">Int32Array -> &lt;slot&gt;</text>

            <line x1="370" y1="82" x2="402" y2="82" stroke="#78716c" stroke-width="1.5" />

            <rect x="404" y="16" width="146" height="132" rx="6" fill="#dcfce7" stroke="#15803d" />
            <text x="477" y="40" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" font-weight="700" fill="#14532d">Native Platform UI</text>
            <text x="477" y="64" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" fill="#15803d">shadowrootmode="open"</text>
            <text x="477" y="82" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" fill="#15803d">commandfor + popover</text>
            <text x="477" y="100" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" fill="#15803d">position-anchor CSS</text>
          </svg>
        </div>
      </div>
    </div>

    <div class="workspace-split">
      <div>
        <div class="panel">
          <h2>1. Declarative Shadow DOM Live Wasm Metrics</h2>
          <p class="lead">Each metric card below is isolated with HTML-parsed <code>&lt;template shadowrootmode="open"&gt;</code>. Even before JS runs, Shadow DOM encapsulation is active.</p>
          <div class="dsd-grid">
            <div class="dsd-host">
              <template shadowrootmode="open">
                <style>
                  :host { display: block; border: 1px solid #cfc8b8; border-radius: 6px; padding: 10px 12px; background: #faf8f4; }
                  .lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #57534e; margin-bottom: 4px; }
                  .val { font-family: ui-monospace, monospace; font-size: 20px; font-weight: 700; color: #1d4ed8; }
                </style>
                <div class="lbl">UTF-8 Bytes</div>
                <div class="val"><slot name="value">0</slot></div>
              </template>
              <span slot="value" id="m-bytes">0</span>
            </div>

            <div class="dsd-host">
              <template shadowrootmode="open">
                <style>
                  :host { display: block; border: 1px solid #cfc8b8; border-radius: 6px; padding: 10px 12px; background: #faf8f4; }
                  .lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #57534e; margin-bottom: 4px; }
                  .val { font-family: ui-monospace, monospace; font-size: 20px; font-weight: 700; color: #161614; }
                </style>
                <div class="lbl">Words</div>
                <div class="val"><slot name="value">0</slot></div>
              </template>
              <span slot="value" id="m-words">0</span>
            </div>

            <div class="dsd-host">
              <template shadowrootmode="open">
                <style>
                  :host { display: block; border: 1px solid #cfc8b8; border-radius: 6px; padding: 10px 12px; background: #faf8f4; }
                  .lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #57534e; margin-bottom: 4px; }
                  .val { font-family: ui-monospace, monospace; font-size: 20px; font-weight: 700; color: #15803d; }
                </style>
                <div class="lbl">Lines / Headings</div>
                <div class="val"><slot name="value">0 / 0</slot></div>
              </template>
              <span slot="value" id="m-lines">0 / 0</span>
            </div>

            <div class="dsd-host">
              <template shadowrootmode="open">
                <style>
                  :host { display: block; border: 1px solid #cfc8b8; border-radius: 6px; padding: 10px 12px; background: #faf8f4; }
                  .lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #57534e; margin-bottom: 4px; }
                  .val { font-family: ui-monospace, monospace; font-size: 16px; font-weight: 700; color: #b45309; }
                </style>
                <div class="lbl">FNV-1a Hash</div>
                <div class="val"><slot name="value">0x00000000</slot></div>
              </template>
              <span slot="value" id="m-hash">0x00000000</span>
            </div>
          </div>

          <div class="controls" style="margin-top:14px">
            <button type="button" id="btn-stream" class="action">Simulate Token Stream</button>
            <button type="button" id="btn-anchor-popover" class="secondary anchor-btn" commandfor="budget-popover" command="toggle-popover">
              Toggle Anchored Popover (Invoker)
            </button>
            <button type="button" id="btn-open-modal" class="secondary" commandfor="wat-modal" command="show-modal">
              Byte Budget Modal (Dialog)
            </button>
          </div>

          <div id="budget-popover" popover class="anchored-popover">
            <strong>CSS Anchor Positioned Popover</strong>
            <p class="lead" style="margin:6px 0">Pinned to its trigger button using CSS <code>anchor-name</code> + <code>position-anchor</code> and toggled natively via <code>commandfor</code> / <code>command="toggle-popover"</code>.</p>
            <code id="popover-budget-text">Wasm: ${wasmByteLength} B | Glue JS: calculating...</code>
          </div>

          <label for="stream-input"><strong>Markdown Stream Buffer (evaluated directly in Wasm linear memory):</strong></label>
          <textarea id="stream-input" rows="6"># Web Platform Without Client Frameworks
When an application needs streaming diffing, scoped cards, overlays, and dialogs, modern browsers already ship those primitives in HTML and CSS.
# Byte Budget Comparison
- stream-core.wasm: ${wasmByteLength} bytes raw linear-memory state + hash scanner
- Declarative Shadow DOM + Popover + Invoker Commands: 0 framework bytes</textarea>
        </div>

        <div class="panel">
          <h2>2. Wasm <code>diff_prefix()</code> First-Byte Mismatch Scanner</h2>
          <p class="lead">Compares two strings directly in linear memory via <code>diff_prefix(ptrA, lenA, ptrB, lenB)</code> without allocating intermediate JS arrays.</p>
          <div class="split-2">
            <div>
              <label for="diff-a">Buffer A (offset 0x0400)</label>
              <input type="text" id="diff-a" value="https://aifoc.us/wat-the-heck/">
            </div>
            <div>
              <label for="diff-b">Buffer B (offset 0x0600)</label>
              <input type="text" id="diff-b" value="https://aifoc.us/hypermedia/">
            </div>
          </div>
          <div class="controls" style="margin-top:10px;margin-bottom:0">
            <span id="diff-result" class="badge badge-warn">Waiting for Wasm...</span>
          </div>
        </div>
      </div>

      <aside class="inspector-pane" aria-label="Wasm linear memory and .wat inspector">
        <h2>Wasm Memory &amp; Bytecode Inspector</h2>
        <p class="inspector-sub">Live hex dump of the 64 KiB Wasm linear memory alongside the hand-authored <code>.wat</code> source compiled by <a style="color:#93c5fd" href="https://github.com/PaulKinlan/zero-js-wat-web/blob/main/src/wasm-core.ts" target="_blank" rel="noopener">src/wasm-core.ts</a>.</p>

        <details class="wire-section" name="wat-inspector" open>
          <summary>1. Live Linear Memory Hex Dump (0x0000 Metrics &amp; 0x0100 UTF-8)</summary>
          <pre id="mem-hex-pre" class="code-view">Loading /wasm/stream-core.wasm...</pre>
        </details>

        <details class="wire-section" name="wat-inspector">
          <summary>2. Annotated Hand-Authored .wat Module</summary>
          <pre class="code-view">${escapedWat}</pre>
        </details>

        <details class="wire-section" name="wat-inspector">
          <summary>3. Byte Budget Breakdown</summary>
          <pre id="budget-pre" class="code-view">Measuring asset sizes...</pre>
        </details>
      </aside>
    </div>

    <dialog id="wat-modal">
      <h2 style="font-family:var(--serif);margin:0 0 8px">Byte Budget vs. Framework Runtime</h2>
      <p class="lead">Compiled <code>stream-core.wasm</code> measures exact binary size vs. standard client UI framework bundles:</p>
      <ul style="font-family:var(--mono);font-size:0.82rem;padding-left:18px;margin-bottom:14px">
        <li>Compiled <code>/wasm/stream-core.wasm</code>: <strong>${wasmByteLength} bytes</strong></li>
        <li>Thin glue bridge (<code>/app.js</code>): <strong>~3.2 KiB</strong></li>
        <li>Declarative Shadow DOM / Popover / Dialog / Invoker Commands: <strong>0 bytes</strong></li>
        <li>Typical React + ReactDOM minified bundle baseline: <strong>~140,000+ bytes</strong></li>
      </ul>
      <div class="controls" style="justify-content:flex-end;margin:0">
        <button type="button" id="btn-close-modal" commandfor="wat-modal" command="close" class="action">Close Modal</button>
      </div>
    </dialog>
  </main>

  <footer>
    Total Wasm binary compiled in <a href="/wasm/stream-core.wat" target="_blank" rel="noopener">/wasm/stream-core.wat</a>: ${wasmByteLength} bytes.
  </footer>

  <script type="module" src="/app.js"></script>
</body>
</html>`;
}
