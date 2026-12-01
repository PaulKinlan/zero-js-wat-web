import { compileWat, WatCompileError } from '../public/lib/wat-compiler.js';
import { getPreset, WAT_PRESETS } from '../public/lib/wat-presets.js';

interface Env {
  ASSETS: Fetcher;
}

const MAX_WAT_BYTES = 32 * 1024;

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*",
  ].join('; '),
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderHtml(): string {
  const initialPreset = WAT_PRESETS[0];
  const initialCompile = compileWat(initialPreset.wat);
  const presetTabs = WAT_PRESETS.map(
    (p, idx) =>
      `<button type="button" class="tab-btn${idx === 0 ? ' is-active' : ''}" data-preset-id="${escapeHtml(p.id)}" aria-pressed="${idx === 0 ? 'true' : 'false'}">${escapeHtml(p.title)}</button>`
  ).join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Live .wat-to-.wasm Compiler &amp; Equivalence Lab — zero-js-wat-web</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <div class="page-shell">
    <header class="masthead">
      <div class="masthead-top">
        <div class="brand-lockup">
          <span class="kicker">Web &times; AI Architecture Lab · 05</span>
          <h1>Live <code>.wat</code>-to-<code>.wasm</code> On-the-Fly Compiler &amp; Equivalence Gate</h1>
          <p class="subtitle">
            Companion workbench for <a href="https://aifoc.us/wat-the-heck/" target="_blank" rel="noopener">WAT the heck?</a> — investigating what happens when an AI model emits compact WebAssembly Text (<code>.wat</code>) instead of JavaScript: live compilation from S-expressions, equivalence test gates as a trust boundary, cold-start vs. warm-loop speedups, and the host-import boundary required to touch the DOM.
          </p>
        </div>
        <div class="masthead-actions">
          <button
            type="button"
            class="ghost-btn"
            id="explainer-trigger"
            commandfor="wat-explainer-popover"
            command="toggle-popover"
            popovertarget="wat-explainer-popover"
          >
            How this differs from static Wasm &rarr;
          </button>
          <a class="ghost-btn" href="https://github.com/PaulKinlan/zero-js-wat-web" target="_blank" rel="noopener">GitHub Source</a>
        </div>
      </div>

      <div id="wat-explainer-popover" popover="auto" class="explainer-popover">
        <h3>Why compile raw <code>.wat</code> live here?</h3>
        <p>Earlier versions shipped a static precompiled binary. This workbench implements a zero-dependency S-expression compiler in JavaScript that parses any <code>(module ...)</code> text on the fly — both in your browser and on the Cloudflare Worker (<code>POST /api/compile-wat</code>) — then automatically checks every test vector against JS before racing execution speed.</p>
        <p class="popover-note"><strong>Three claims tested directly below:</strong> (1) Does <code>.wat</code> take fewer LLM tokens than readable JS? (2) Can automated equivalence gates substitute for humans reading raw stack-machine code? (3) How quickly does cold compilation pay off vs. V8/SpiderMonkey JS JIT?</p>
      </div>

      <div class="pipeline-card">
        <template shadowrootmode="open">
          <style>
            :host { display: block; }
            .card {
              background: #ffffff;
              border: 1px solid #e4ded2;
              border-radius: 10px;
              padding: 16px 18px;
              box-shadow: 0 1px 2px rgba(24, 24, 27, 0.04);
            }
            .hdr {
              display: flex;
              justify-content: space-between;
              align-items: baseline;
              gap: 12px;
              margin-bottom: 10px;
              flex-wrap: wrap;
            }
            .title {
              font-family: 'Inter', system-ui, sans-serif;
              font-size: 12px;
              font-weight: 700;
              text-transform: uppercase;
              letter-spacing: 0.06em;
              color: #52525b;
            }
            .badge {
              font-family: 'JetBrains Mono', monospace;
              font-size: 11px;
              color: #0f766e;
              background: #f0fdfa;
              border: 1px solid #99f6e4;
              border-radius: 999px;
              padding: 2px 9px;
            }
            svg { width: 100%; height: auto; display: block; }
          </style>
          <div class="card">
            <div class="hdr">
              <span class="title">Execution Model: Prompt / Spec &rarr; Raw .wat &rarr; Binary .wasm &rarr; Automated Trust Gate</span>
              <span class="badge">Declarative Shadow DOM · Zero Third-Party Bundler</span>
            </div>
            <svg viewBox="0 0 920 112" role="img" aria-label="Pipeline diagram from model prompt to wat text, live S-expression compiler, binary wasm, equivalence test oracle, and JS race or DOM host bridge">
              <defs>
                <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#71717a" />
                </marker>
              </defs>
              <rect x="8" y="16" width="152" height="78" rx="8" fill="#f6f3ec" stroke="#d6d0c4" />
              <text x="84" y="42" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#18181b">1. Prompt / Spec</text>
              <text x="84" y="60" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#52525b">algorithm, factor,</text>
              <text x="84" y="75" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#52525b">modulo or raw edit</text>

              <line x1="162" y1="55" x2="188" y2="55" stroke="#71717a" stroke-width="1.6" marker-end="url(#arrow)" />

              <rect x="192" y="16" width="160" height="78" rx="8" fill="#faf8f3" stroke="#d6d0c4" />
              <text x="272" y="42" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#18181b">2. Generated .wat</text>
              <text x="272" y="60" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#0f766e">(module (func ...))</text>
              <text x="272" y="75" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#52525b">S-expr stack IR</text>

              <line x1="354" y1="55" x2="380" y2="55" stroke="#71717a" stroke-width="1.6" marker-end="url(#arrow)" />

              <rect x="384" y="16" width="166" height="78" rx="8" fill="#f0fdfa" stroke="#5eead4" />
              <text x="467" y="42" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#0f766e">3. On-the-Fly Compiler</text>
              <text x="467" y="60" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#115e59">Type + Code + LEB128</text>
              <text x="467" y="75" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#115e59">Browser &amp; CF Worker</text>

              <line x1="552" y1="55" x2="578" y2="55" stroke="#71717a" stroke-width="1.6" marker-end="url(#arrow)" />

              <rect x="582" y="16" width="150" height="78" rx="8" fill="#18181b" stroke="#27272a" />
              <text x="657" y="42" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#fafafa">4. Binary .wasm</text>
              <text x="657" y="60" text-anchor="middle" font-family="JetBrains+Mono,monospace" font-size="10" fill="#a7f3d0">00 61 73 6d ...</text>
              <text x="657" y="75" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#d4d4d8">Typed host imports</text>

              <line x1="734" y1="55" x2="760" y2="55" stroke="#71717a" stroke-width="1.6" marker-end="url(#arrow)" />

              <rect x="764" y="16" width="148" height="78" rx="8" fill="#fffbeb" stroke="#fcd34d" />
              <text x="838" y="40" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#92400e">5. Trust &amp; Race</text>
              <text x="838" y="57" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#78350f">Wasm(x) === JS(x)</text>
              <text x="838" y="72" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#78350f">Cold vs Warm latency</text>
              <text x="838" y="86" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="9.5" fill="#92400e">+ DOM Import Sink</text>
            </svg>
          </div>
        </template>
      </div>

      <section class="walkthrough-strip" aria-label="Three things to try">
        <div class="walkthrough-item">
          <span class="step-num">01</span>
          <div>
            <strong>Synthesize fresh <code>.wat</code> from a spec</strong>
            <p>Change algorithm, factor, or modulo below and click <em>Synthesize &amp; Compile</em> to emit brand-new WebAssembly text and binary bytes on the spot.</p>
          </div>
        </div>
        <div class="walkthrough-item">
          <span class="step-num">02</span>
          <div>
            <strong>Break the Equivalence Gate on purpose</strong>
            <p>Edit a constant or instruction in the <code>.wat</code> editor and hit <em>Compile &amp; Verify</em> — watch the automated oracle catch semantic divergence even when the module still compiles cleanly.</p>
          </div>
        </div>
        <div class="walkthrough-item">
          <span class="step-num">03</span>
          <div>
            <strong>Inspect the Wasm-to-DOM Host Boundary</strong>
            <p>Switch to <em>DOM Host-Import Boundary</em> to watch compiled Wasm push bar updates across an explicit <code>(import "dom" "paint_bar")</code> capability gate.</p>
          </div>
        </div>
      </section>
    </header>

    <main class="workspace">
      <section class="why-callout" aria-label="Why this lab exists and what it is useful for">
        <div class="why-callout-grid">
          <div class="why-callout-item">
            <span class="why-label">Why this exists</span>
            <p>
              Generating WebAssembly Text (<code>.wat</code>) directly raises practical engineering questions: token cost,
              verifying unreviewed stack code via property checks, compilation overhead, and strict host-import DOM boundaries.
            </p>
          </div>
          <div class="why-callout-item">
            <span class="why-label">What it is good for</span>
            <p>
              Compiling editable <code>.wat</code> into live <code>.wasm</code> bytes inside the browser, testing
              <code>Wasm(x) === JS(x)</code> equivalence gates, benchmarking cold vs warm loops, and inspecting a
              <code>dom.paint_bar</code> host-import boundary.
            </p>
          </div>
          <div class="why-callout-item">
            <span class="why-label">What to try first</span>
            <p>
              Click <strong>Synthesize &amp; Compile Fresh .wat</strong>, change a constant in the <code>.wat</code> editor
              and click <strong>Compile &amp; Verify</strong> to watch the equivalence gate fail, then open the
              <strong>DOM Host-Import Boundary</strong> tab.
            </p>
          </div>
        </div>
      </section>
      <nav class="lab-jump-bar" aria-label="Quick section navigation">
        <a class="jump-pill jump-pill-code" href="#developer-code">&lt;/&gt; Code &amp; Page Setup</a>
        <a class="jump-pill jump-pill-demo" href="#live-demo">&#9654; Skip to Live Interactive Demo</a>
      </nav>
      <section id="developer-code" class="dev-blueprint" aria-label="Developer code and future of web development blueprint">
        <div class="blueprint-header">
          <span class="blueprint-eyebrow">Developer Code &amp; Future of Web Development</span>
          <h2>What You Actually Write With This Pattern</h2>
          <p class="blueprint-intro">
            Shipping generated JavaScript bundles forces human code review to guard against implicit global state and DOM side effects. Authoring or synthesizing compact WebAssembly Text (<code>.wat</code>) S-expressions lets the browser and Worker compile modules live to <code>.wasm</code>, gate semantic correctness via <code>Wasm(x) === JS(x)</code> property checks, and confine side effects to explicit host imports.
          </p>
          <div class="blueprint-files" aria-label="Real implementation source files">
            <span class="blueprint-files-label">Real source files:</span>
            <a class="blueprint-file-link" href="https://github.com/PaulKinlan/zero-js-wat-web/blob/main/src/worker.ts" target="_blank" rel="noopener noreferrer">src/worker.ts</a>
            <a class="blueprint-file-link" href="https://github.com/PaulKinlan/zero-js-wat-web/blob/main/public/lib/wat-presets.js" target="_blank" rel="noopener noreferrer">public/lib/wat-presets.js</a>
            <a class="blueprint-file-link" href="https://github.com/PaulKinlan/zero-js-wat-web/blob/main/public/lib/wat-compiler.js" target="_blank" rel="noopener noreferrer">public/lib/wat-compiler.js</a>
            <a class="blueprint-file-link" href="https://github.com/PaulKinlan/zero-js-wat-web/blob/main/public/app.js" target="_blank" rel="noopener noreferrer">public/app.js</a>
          </div>
        </div>
        <div class="blueprint-compare">
          <div class="blueprint-col">
            <span class="blueprint-col-label blueprint-label-today">Today's pattern (the friction)</span>
            <pre class="code-view blueprint-code" tabindex="0"><code>// Generated JS bundle requires line-by-line review for ambient DOM access
export function renderWidgetBars(count, seed) {
  const out = document.getElementById("chart"); // Implicit global DOM access
  for (let i = 0; i &lt; count; i++) {
    const h = 16 + ((i * 29 + seed * 17) % 84);
    const bar = document.createElement("div");
    bar.textContent = String(h);
    out.appendChild(bar); // Unbounded DOM mutation + ambient host capability
  }
}</code></pre>
          </div>
          <div class="blueprint-col">
            <span class="blueprint-col-label blueprint-label-future">With this pattern (what you author)</span>
            <pre class="code-view blueprint-code" tabindex="0"><code>;; public/lib/wat-presets.js — .wat bounded by explicit host import
(module
  (import "dom" "paint_bar" (func $paint_bar (param i32 i32 i32)))
  (func (export "render_bars") (param $count i32) (param $seed i32) (result i32)
    ;; Pure stack arithmetic over i32 locals; zero ambient DOM or fetch access
    (call $paint_bar (local.get $i) (local.get $h) (i32.rem_u (local.get $i) (i32.const 3)))
    (local.get $sum)
  )
)</code></pre>
          </div>
        </div>
        <details class="blueprint-details blueprint-setup" open>
          <summary>Complete Page Setup: Real Definition, HTML Markup &amp; Wiring</summary>
          <p class="blueprint-setup-note">
            Verbatim server-rendered HTML controls in <code>renderHtml()</code>, the complete <code>dom-bridge</code> <code>.wat</code> preset and <code>generateWatFromSpec()</code> configuration from <code>public/lib/wat-presets.js</code>, live <code>compileWat()</code> + equivalence checks in <code>public/app.js</code>, and <code>POST /api/compile-wat</code> in <code>src/worker.ts</code>.
          </p>
          <pre class="code-view blueprint-code" tabindex="0"><code>&lt;!-- 1. Page HTML Setup (rendered by renderHtml() in src/worker.ts) --&gt;
&lt;form class="synth-bar" id="synth-form"&gt;
  &lt;select id="spec-algorithm" name="algorithm"&gt;
    &lt;option value="sum-squares"&gt;sum-squares&lt;/option&gt;
    &lt;option value="xor-checksum"&gt;xor-checksum&lt;/option&gt;
    &lt;option value="threshold-count"&gt;threshold-count&lt;/option&gt;
    &lt;option value="collatz-steps"&gt;collatz-steps&lt;/option&gt;
  &lt;/select&gt;
  &lt;input id="spec-factor" name="factor" type="number" min="1" max="97" value="7" /&gt;
  &lt;input id="spec-modulo" name="modulo" type="number" min="3" max="499" value="97" /&gt;
&lt;/form&gt;
&lt;textarea id="wat-editor" class="code-editor"&gt;&lt;/textarea&gt;
&lt;tbody id="equiv-tbody"&gt;&lt;/tbody&gt;
&lt;div id="dom-bridge-bars" class="dom-bars"&gt;&lt;/div&gt;
&lt;script type="module" src="/app.js"&gt;&lt;/script&gt;

// 2. Concrete .wat Preset &amp; Spec-to-WAT Parameter Definition (public/lib/wat-presets.js)
const DOM_BRIDGE_WAT = \`(module
  (import "dom" "paint_bar" (func $paint_bar (param i32 i32 i32)))
  (func (export "render_bars") (param $count i32) (param $seed i32) (result i32)
    (local $i i32) (local $h i32) (local $sum i32)
    (local.set $i (i32.const 0)) (local.set $sum (i32.const 0))
    (block $done
      (loop $step
        (br_if $done (i32.ge_s (local.get $i) (local.get $count)))
        (local.set $h (i32.add (i32.const 16) (i32.rem_u (i32.add (i32.mul (local.get $i) (i32.const 29)) (i32.mul (local.get $seed) (i32.const 17))) (i32.const 84))))
        (call $paint_bar (local.get $i) (local.get $h) (i32.rem_u (local.get $i) (i32.const 3)))
        (local.set $sum (i32.add (local.get $sum) (local.get $h)))
        (local.set $i (i32.add (local.get $i) (i32.const 1))) (br $step)
      )
    )
    (local.get $sum)
  )
)\`;
const synth = generateWatFromSpec({ algorithm: "sum-squares", factor: 7, modulo: 97 });
// Returns { id: "synth-sum-squares", exportName: "evaluate", wat, jsDisplay, testInputs: [0, 1, 5, 17, 64, 250], spec: { algorithm, factor, modulo } }

// 3. Page Bootstrap, Live Equivalence Gate &amp; Worker Parity Route (public/app.js + src/worker.ts)
const compiled = compileWat(els.watEditor.value);
const { instance } = await WebAssembly.instantiate(compiled.wasm, {
  dom: { paint_bar(index, heightPx, band) { domEvents.push({ index, heightPx, band }); } }
});
for (const input of state.activeItem.testInputs) {
  const jsOut = runJsReference(state.activeItem.id, input, { ...state.spec, seed: 7 });
  const wasmOut = invokeTarget(state.activeItem, instance.exports, input, state.spec, domEvents);
  const match = wasmOut === jsOut;
}
// Edge parity check: POST /api/compile-wat in src/worker.ts compiles body.wat via compileWat(watSource)
const res = await fetch("/api/compile-wat", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ wat: els.watEditor.value })
});</code></pre>
        </details>
        <details class="blueprint-details">
          <summary>Core Plumbing Required Today (Browser + Edge / Protocol Contract)</summary>
          <pre class="code-view blueprint-code" tabindex="0"><code>// public/lib/wat-compiler.js, public/app.js &amp; src/worker.ts (POST /api/compile-wat)
const synth = generateWatFromSpec({ algorithm: "sum-squares", factor: 7, modulo: 97 });
const compiled = compileWat(synth.wat); // S-expr -&gt; .wasm (Type, Func, Code, Export sections)
const { instance } = await WebAssembly.instantiate(compiled.wasm, {
  dom: { paint_bar: (index, heightPx, band) =&gt; domEvents.push({ index, heightPx, band }) }
});
// Automated property oracle verifies Wasm(x) === JS(x) before trusting execution:
const gateOk = testInputs.every((x) =&gt; instance.exports.evaluate(x) === runJsReference("synth", x));
// Edge parity endpoint POST /api/compile-wat emits { byteLength, sections, imports, exports, wasmBase64 }</code></pre>
        </details>
        <div class="blueprint-shifts">
          <div class="blueprint-shift-card">
            <span class="blueprint-shift-label">What disappears</span>
            <p>Unbounded generated JS bundles that mix arithmetic with ambient <code>window</code>/<code>document</code>/<code>fetch</code> access and require manual line-by-line security review.</p>
          </div>
          <div class="blueprint-shift-card">
            <span class="blueprint-shift-label">What becomes explicit</span>
            <p>Declared <code>(import "dom" "paint_bar")</code> host capabilities, verifiable <code>Wasm(x) === JS(x)</code> property test gates, and deterministic binary section layouts.</p>
          </div>
          <div class="blueprint-shift-card">
            <span class="blueprint-shift-label">Platform gaps remaining</span>
            <p>Passing strings and structured DOM payloads across Wasm linear memory still requires manual <code>TextEncoder</code> offsets until Component Model canonical ABI bindings ship natively.</p>
          </div>
        </div>
      </section>
      <div id="live-demo" class="live-demo-anchor" tabindex="-1"></div>

      <section class="controls-bar" aria-label="Preset and Spec Controls">
        <div class="preset-group">
          <div class="section-label">Curated Explorations</div>
          <div class="tab-row" id="preset-tabs">${presetTabs}</div>
        </div>

        <form class="synth-bar" id="synth-form">
          <div class="section-label">On-the-Fly Spec-to-WAT Synthesizer</div>
          <div class="synth-fields">
            <label>
              <span>Algorithm</span>
              <select id="spec-algorithm" name="algorithm">
                <option value="sum-squares">sum-squares</option>
                <option value="xor-checksum">xor-checksum</option>
                <option value="threshold-count">threshold-count</option>
                <option value="collatz-steps">collatz-steps</option>
              </select>
            </label>
            <label>
              <span>Factor</span>
              <input id="spec-factor" name="factor" type="number" min="1" max="97" value="7" />
            </label>
            <label>
              <span>Modulo</span>
              <input id="spec-modulo" name="modulo" type="number" min="3" max="499" value="97" />
            </label>
            <button type="submit" class="primary-btn" id="synth-btn">Synthesize &amp; Compile Fresh .wat</button>
          </div>
        </form>
      </section>

      <section class="question-banner" id="question-banner">
        <strong id="active-question">${escapeHtml(initialPreset.question)}</strong>
        <p id="active-summary">${escapeHtml(initialPreset.summary)}</p>
      </section>

      <section class="metrics-strip" aria-label="Compilation and Token Metrics">
        <article class="metric-card">
          <span class="metric-label">Raw .wat Size</span>
          <strong class="metric-value" id="metric-wat-size">—</strong>
          <span class="metric-sub" id="metric-wat-tokens">Est. LLM tokens: —</span>
        </article>
        <article class="metric-card">
          <span class="metric-label">JS Reference Size</span>
          <strong class="metric-value" id="metric-js-size">—</strong>
          <span class="metric-sub" id="metric-js-tokens">Est. LLM tokens: —</span>
        </article>
        <article class="metric-card">
          <span class="metric-label">Compiled .wasm Binary</span>
          <strong class="metric-value" id="metric-wasm-bytes">${initialCompile.byteLength} B</strong>
          <span class="metric-sub" id="metric-compile-ms">Compiled in ${initialCompile.compileMs} ms</span>
        </article>
        <article class="metric-card" id="gate-card">
          <span class="metric-label">Equivalence Test Gate</span>
          <strong class="metric-value" id="metric-gate-status">Pending</strong>
          <span class="metric-sub" id="metric-gate-sub">Checks Wasm(x) === JS(x)</span>
        </article>
      </section>

      <section class="editor-grid" aria-label="Source Workbench">
        <div class="panel">
          <div class="panel-hdr">
            <div>
              <h2>Live WebAssembly Text (<code>.wat</code>)</h2>
              <span class="panel-sub">Editable S-expression source compiled locally &amp; on Cloudflare Workers</span>
            </div>
            <div class="panel-actions">
              <button type="button" class="secondary-btn" id="compile-btn">Compile &amp; Verify</button>
              <button type="button" class="ghost-btn-sm" id="reset-btn">Reset</button>
            </div>
          </div>
          <textarea id="wat-editor" class="code-editor" spellcheck="false" aria-label="WAT source editor">${escapeHtml(initialPreset.wat)}</textarea>
          <div id="compile-status" class="status-line" role="status" aria-live="polite">Ready.</div>
        </div>

        <div class="panel">
          <div class="panel-hdr">
            <div>
              <h2>Equivalent JavaScript Oracle</h2>
              <span class="panel-sub">Baseline implementation used for semantic verification &amp; speed racing</span>
            </div>
            <span class="mono-pill" id="export-pill">export "${escapeHtml(initialPreset.exportName)}"</span>
          </div>
          <pre id="js-oracle" class="code-readonly"><code>${escapeHtml(initialPreset.jsDisplay)}</code></pre>
        </div>
      </section>

      <section class="arena-grid" aria-label="Equivalence Verification and Benchmark Arena">
        <div class="panel">
          <div class="panel-hdr">
            <div>
              <h2>Equivalence Gate Results</h2>
              <span class="panel-sub">Automated behavior check: catch subtle WAT bugs without reading stack code by eye</span>
            </div>
            <span class="mono-pill" id="gate-count-pill">0 / 0 passed</span>
          </div>
          <div class="table-wrap">
            <table class="equiv-table">
              <thead>
                <tr>
                  <th>Test Input</th>
                  <th>JS Oracle Output</th>
                  <th>Compiled .wasm Output</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody id="equiv-tbody"></tbody>
            </table>
          </div>
        </div>

        <div class="panel">
          <div class="panel-hdr">
            <div>
              <h2>Cold vs. Warm Race &amp; Host DOM Bridge</h2>
              <span class="panel-sub">Compares first-call compile+instantiate cost against warm loop throughput</span>
            </div>
            <button type="button" class="secondary-btn" id="race-btn">Re-run Race</button>
          </div>
          <div id="race-bars" class="race-bars"></div>
          <div id="dom-bridge-stage" class="dom-stage" hidden>
            <div class="dom-stage-hdr">
              <span>Live Wasm Host-Import Output (<code>dom.paint_bar</code>)</span>
              <span id="dom-bridge-calls" class="mono-pill">0 host crossings</span>
            </div>
            <div id="dom-bridge-bars" class="dom-bars"></div>
          </div>
        </div>
      </section>

      <section class="inspector-accordion" aria-label="Low-Level Binary and Worker Inspectors">
        <details name="wat-inspector" open>
          <summary>
            <span>01 · Compiled <code>.wasm</code> Section Map &amp; Binary Hex Dump</span>
            <span class="summary-meta" id="hex-meta">${initialCompile.byteLength} bytes</span>
          </summary>
          <div class="inspector-body">
            <div id="section-pills" class="section-pills"></div>
            <pre id="hex-dump" class="hex-dump" aria-label="Compiled WebAssembly binary hex dump"></pre>
          </div>
        </details>

        <details name="wat-inspector">
          <summary>
            <span>02 · Edge Worker Compiler Verification (<code>POST /api/compile-wat</code>)</span>
            <span class="summary-meta" id="edge-meta">Click Compile &amp; Verify to compare browser vs. edge output</span>
          </summary>
          <div class="inspector-body">
            <p class="inspector-note">Every compile action sends the current <code>.wat</code> text to the Cloudflare Worker at <code>POST /api/compile-wat</code> to confirm identical section offsets and binary byte length outside the browser, plus serves compiled <code>application/wasm</code> from <code>/wasm/preset/&lt;id&gt;.wasm</code>.</p>
            <pre id="edge-json" class="edge-json">Pending verification...</pre>
          </div>
        </details>

        <details name="wat-inspector">
          <summary>
            <span>03 · Supported S-Expression Grammar &amp; Opcodes</span>
            <span class="summary-meta">Zero-dependency compiler subset</span>
          </summary>
          <div class="inspector-body grammar-grid">
            <div>
              <h4>Module &amp; Structure</h4>
              <ul>
                <li><code>(module ...)</code> with optional <code>$id</code></li>
                <li><code>(type ...)</code>, <code>(import "mod" "name" (func|memory ...))</code></li>
                <li><code>(func $id? (export "...")? (param ...)* (result ...)? (local ...)* ...)</code></li>
                <li><code>(memory (export "memory")? min max?)</code> and <code>(data ...)</code></li>
              </ul>
            </div>
            <div>
              <h4>Control Flow &amp; Instructions</h4>
              <ul>
                <li>Folded S-expressions <code>(op (arg1) (arg2))</code> and flat linear opcodes</li>
                <li><code>block</code>, <code>loop</code>, <code>if</code> / <code>then</code> / <code>else</code>, <code>br</code>, <code>br_if</code>, <code>call</code>, <code>return</code></li>
                <li><code>i32</code> &amp; <code>f64</code> arithmetic, bitwise, comparison, conversions, <code>load</code>/<code>store</code> with <code>offset=</code>/<code>align=</code></li>
              </ul>
            </div>
          </div>
        </details>
      </section>
    </main>
  </div>
  <script type="module" src="/app.js"></script>
</body>
</html>`;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      return new Response(renderHtml(), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        },
      });
    }

    if (request.method === 'POST' && url.pathname === '/api/compile-wat') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: 'Request body must be valid JSON `{ "wat": "..." }`' }, 400);
      }

      const watSource =
        body && typeof body === 'object' && 'wat' in body && typeof (body as { wat: unknown }).wat === 'string'
          ? (body as { wat: string }).wat
          : '';

      if (!watSource.trim()) {
        return jsonResponse({ ok: false, error: 'Field `wat` must be a non-empty string' }, 400);
      }
      if (new TextEncoder().encode(watSource).length > MAX_WAT_BYTES) {
        return jsonResponse({ ok: false, error: `WAT payload exceeds ${MAX_WAT_BYTES} byte limit` }, 413);
      }

      try {
        const compiled = compileWat(watSource);
        return jsonResponse({
          ok: true,
          byteLength: compiled.byteLength,
          compileMs: compiled.compileMs,
          sections: compiled.sections,
          imports: compiled.imports,
          exports: compiled.exports,
          wasmBase64: bytesToBase64(compiled.wasm),
        });
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        const line = err instanceof WatCompileError ? err.line : undefined;
        const col = err instanceof WatCompileError ? err.col : undefined;
        return jsonResponse({ ok: false, error: errorMessage, line, col }, 400);
      }
    }

    const wasmMatch = url.pathname.match(/^\/wasm\/preset\/([a-z0-9-]+)\.(wasm|wat)$/);
    if (request.method === 'GET' && wasmMatch) {
      const preset = getPreset(wasmMatch[1]);
      if (!preset) {
        return jsonResponse({ ok: false, error: `Unknown preset: ${wasmMatch[1]}` }, 404);
      }
      if (wasmMatch[2] === 'wat') {
        return new Response(preset.wat, {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
            ...SECURITY_HEADERS,
          },
        });
      }
      const compiled = compileWat(preset.wat);
      const buffer = new ArrayBuffer(compiled.wasm.byteLength);
      new Uint8Array(buffer).set(compiled.wasm);
      return new Response(buffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/wasm',
          'Cache-Control': 'no-store',
          'X-Wat-Preset': preset.id,
          'X-Wat-Bytes': String(compiled.byteLength),
          'X-Wat-Compile-Ms': String(compiled.compileMs),
          ...SECURITY_HEADERS,
        },
      });
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const wrapped = new Response(assetResponse.body, assetResponse);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
      if (!wrapped.headers.has(k)) {
        wrapped.headers.set(k, v);
      }
    }
    return wrapped;
  },
};
