import { compileWat, WatCompileError } from '../public/lib/wat-compiler.js';
import { getPreset, WAT_PRESETS } from '../public/lib/wat-presets.js';

interface Env {
  ASSETS: Fetcher;
}

const MAX_WAT_BYTES = 32 * 1024;

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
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

export function renderHtml(): string {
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
  <title>Live .wat-to-.wasm Compiler &amp; Equivalence Gate — zero-js-wat-web</title>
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
          <span class="kicker">Web &times; AI Architecture Lab · Local Compute</span>
          <h1>Live <code>.wat</code>-to-<code>.wasm</code> Compiler &amp; Equivalence Gate</h1>
          <p class="subtitle">
            Companion experiment for <a href="https://aifoc.us/wat-the-heck/" target="_blank" rel="noopener">WAT the heck?</a> — compiles compact WebAssembly Text (<code>.wat</code>) S-expressions to binary <code>.wasm</code> at runtime in the browser and on a Cloudflare Worker, enforces a fail-closed <code>Wasm(x) === JS(x)</code> equivalence gate, races cold compilation against warm loops, and isolates DOM updates behind explicit host imports.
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
        <h3>Why compile raw <code>.wat</code> at runtime?</h3>
        <p>Instead of shipping a precompiled static binary, this page runs a zero-dependency S-expression compiler in JavaScript that parses any <code>(module ...)</code> text on demand in both your browser and the Cloudflare Worker (<code>POST /api/compile-wat</code>), then checks every test vector against a JS reference oracle before allowing execution or benchmarking.</p>
        <p class="popover-note"><strong>Three measurements exposed below:</strong> (1) Estimated token count of <code>.wat</code> vs. equivalent JS. (2) Fail-closed detection of semantic mismatches without manual stack-code review. (3) Cold compile + instantiate latency vs. warm Wasm and JS JIT loops, including DOM host-import crossings.</p>
      </div>

      <div class="pipeline-card">
        <template shadowrootmode="open">
          <style>
            :host { display: block; }
            .card {
              background: #ffffff;
              border: 1px solid #e4ded2;
              border-radius: 10px;
              padding: 14px 16px;
              box-shadow: 0 1px 2px rgba(24, 24, 27, 0.04);
            }
            .hdr {
              display: flex;
              justify-content: space-between;
              align-items: baseline;
              gap: 10px;
              margin-bottom: 10px;
              flex-wrap: wrap;
            }
            .title {
              font-family: 'Inter', system-ui, sans-serif;
              font-size: 11.5px;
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
              <span class="title">Execution Model: Spec &rarr; Raw .wat &rarr; Binary .wasm &rarr; Fail-Closed Equivalence Gate</span>
              <span class="badge">Declarative Shadow DOM · Zero External Compiler</span>
            </div>
            <svg viewBox="0 0 920 112" role="img" aria-label="Pipeline diagram from spec to wat text, live S-expression compiler, binary wasm, fail-closed equivalence test oracle, and JS race or DOM host bridge">
              <defs>
                <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#71717a" />
                </marker>
              </defs>
              <rect x="8" y="16" width="152" height="78" rx="8" fill="#f6f3ec" stroke="#d6d0c4" />
              <text x="84" y="42" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#18181b">1. Spec / Edit</text>
              <text x="84" y="60" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#52525b">algorithm, factor,</text>
              <text x="84" y="75" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#52525b">modulo or raw edit</text>

              <line x1="162" y1="55" x2="188" y2="55" stroke="#71717a" stroke-width="1.6" marker-end="url(#arrow)" />

              <rect x="192" y="16" width="160" height="78" rx="8" fill="#faf8f3" stroke="#d6d0c4" />
              <text x="272" y="42" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#18181b">2. Raw .wat</text>
              <text x="272" y="60" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#0f766e">(module (func ...))</text>
              <text x="272" y="75" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#52525b">S-expr stack IR</text>

              <line x1="354" y1="55" x2="380" y2="55" stroke="#71717a" stroke-width="1.6" marker-end="url(#arrow)" />

              <rect x="384" y="16" width="166" height="78" rx="8" fill="#f0fdfa" stroke="#5eead4" />
              <text x="467" y="42" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#0f766e">3. Runtime Compiler</text>
              <text x="467" y="60" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#115e59">Type + Code + LEB128</text>
              <text x="467" y="75" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#115e59">Browser &amp; CF Worker</text>

              <line x1="552" y1="55" x2="578" y2="55" stroke="#71717a" stroke-width="1.6" marker-end="url(#arrow)" />

              <rect x="582" y="16" width="150" height="78" rx="8" fill="#18181b" stroke="#27272a" />
              <text x="657" y="42" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#fafafa">4. Binary .wasm</text>
              <text x="657" y="60" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#a7f3d0">00 61 73 6d ...</text>
              <text x="657" y="75" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#d4d4d8">Typed host imports</text>

              <line x1="734" y1="55" x2="760" y2="55" stroke="#71717a" stroke-width="1.6" marker-end="url(#arrow)" />

              <rect x="764" y="16" width="148" height="78" rx="8" fill="#fffbeb" stroke="#fcd34d" />
              <text x="838" y="40" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="700" fill="#92400e">5. Gate &amp; Race</text>
              <text x="838" y="57" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#78350f">Wasm(x) === JS(x)</text>
              <text x="838" y="72" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10" fill="#78350f">Fail-closed on diff</text>
              <text x="838" y="86" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="9.5" fill="#92400e">+ DOM Import Sink</text>
            </svg>
          </div>
        </template>
      </div>
    </header>

    <main class="workspace">
      <section class="why-callout" aria-label="Hypothesis and experiment guide">
        <div class="why-callout-grid">
          <div class="why-callout-item">
            <span class="why-label">Hypothesis</span>
            <p>
              Compiling compact <code>.wat</code> directly to <code>.wasm</code> at runtime, gated by an automated
              <code>Wasm(x) === JS(x)</code> oracle, lets unreviewed stack instructions fail closed on semantic bugs
              without external compiler toolchains.
            </p>
          </div>
          <div class="why-callout-item">
            <span class="why-label">Confirm / Falsify Signals</span>
            <p>
              <strong>Confirm:</strong> live compilation emits valid <code>.wasm</code>, mismatches block execution and
              DOM rendering, and pure CPU loops outrun JS. <strong>Falsify:</strong> cold compile latency, token
              verbosity, or DOM host-import crossings outweigh pure compute gains.
            </p>
          </div>
          <div class="why-callout-item">
            <span class="why-label">What to Try</span>
            <p>
              1. Click <strong>Inject Bug</strong> to trigger the fail-closed equivalence gate.
              2. Synthesize a new spec via <strong>Synthesize &amp; Compile .wat</strong>.
              3. Open <strong>DOM Host-Import Boundary</strong> to inspect <code>dom.paint_bar</code> crossings.
            </p>
          </div>
        </div>
      </section>

      <nav class="lab-jump-bar" aria-label="Quick section navigation">
        <a class="jump-pill jump-pill-demo" href="#live-demo">&#9654; Live Interactive Workbench</a>
        <a class="jump-pill jump-pill-code" href="#developer-code">&lt;/&gt; How This Is Set Up</a>
      </nav>

      <div id="live-demo" class="live-demo-anchor" tabindex="-1"></div>

      <section class="controls-bar" aria-label="Preset and Spec Controls">
        <div class="preset-group">
          <div class="section-label">Curated Explorations</div>
          <div class="tab-row" id="preset-tabs">${presetTabs}</div>
        </div>

        <form class="synth-bar" id="synth-form">
          <div class="section-label">Runtime Spec-to-WAT Synthesizer</div>
          <div class="synth-fields">
            <div class="synth-field">
              <label for="spec-algorithm">Algorithm</label>
              <select id="spec-algorithm" name="algorithm">
                <option value="sum-squares">sum-squares</option>
                <option value="xor-checksum">xor-checksum</option>
                <option value="threshold-count">threshold-count</option>
                <option value="collatz-steps">collatz-steps</option>
              </select>
            </div>
            <div class="synth-field">
              <label for="spec-factor">Factor</label>
              <input id="spec-factor" name="factor" type="number" min="1" max="97" value="7" />
            </div>
            <div class="synth-field">
              <label for="spec-modulo">Modulo</label>
              <input id="spec-modulo" name="modulo" type="number" min="3" max="499" value="97" />
            </div>
            <button type="submit" class="primary-btn" id="synth-btn">Synthesize &amp; Compile .wat</button>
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
          <span class="metric-sub" id="metric-wat-tokens">Est. tokens: —</span>
        </article>
        <article class="metric-card">
          <span class="metric-label">JS Reference Size</span>
          <strong class="metric-value" id="metric-js-size">—</strong>
          <span class="metric-sub" id="metric-js-tokens">Est. tokens: —</span>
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
              <button type="button" class="danger-btn-sm" id="inject-bug-btn">Inject Bug</button>
              <button type="button" class="ghost-btn-sm" id="reset-btn">Reset</button>
            </div>
          </div>
          <label class="sr-only" for="wat-editor">WebAssembly Text (.wat) source code</label>
          <textarea id="wat-editor" class="code-editor" spellcheck="false">${escapeHtml(initialPreset.wat)}</textarea>
          <div id="compile-status" class="status-line" role="status" aria-live="polite">Ready.</div>
        </div>

        <div class="panel">
          <div class="panel-hdr">
            <div>
              <h2>Equivalent JavaScript Oracle</h2>
              <span class="panel-sub">Reference implementation used for semantic verification &amp; speed racing</span>
            </div>
            <span class="mono-pill" id="export-pill">export "${escapeHtml(initialPreset.exportName)}"</span>
          </div>
          <pre id="js-oracle" class="code-readonly" tabindex="0"><code id="js-oracle-code" data-lang="js">${escapeHtml(initialPreset.jsDisplay)}</code></pre>
        </div>
      </section>

      <section class="arena-grid" aria-label="Equivalence Verification and Benchmark Arena">
        <div class="panel">
          <div class="panel-hdr">
            <div>
              <h2>Equivalence Gate Results</h2>
              <span class="panel-sub">Fail-closed behavior check: blocks execution if any test vector diverges</span>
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
          <div id="race-summary" class="race-summary" aria-live="polite"></div>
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
            <pre id="hex-dump" class="hex-dump" tabindex="0" aria-label="Compiled WebAssembly binary hex dump"></pre>
          </div>
        </details>

        <details name="wat-inspector">
          <summary>
            <span>02 · Edge Worker Compiler Verification (<code>POST /api/compile-wat</code>)</span>
            <span class="summary-meta" id="edge-meta">Click Compile &amp; Verify to compare browser vs. edge output</span>
          </summary>
          <div class="inspector-body">
            <p class="inspector-note">Every compile action sends the current <code>.wat</code> source to the Cloudflare Worker at <code>POST /api/compile-wat</code> to verify identical section offsets and binary byte length outside the browser, alongside live-compiled <code>application/wasm</code> endpoints at <code>/wasm/preset/&lt;id&gt;.wasm</code>.</p>
            <pre id="edge-json" class="edge-json" tabindex="0"><code id="edge-json-code" data-lang="json">Pending verification...</code></pre>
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

      <section id="developer-code" class="dev-blueprint" aria-label="How this lab is set up">
        <div class="blueprint-header">
          <span class="blueprint-eyebrow">How This Is Set Up</span>
          <h2>Compilation, Fail-Closed Gate &amp; Host-Import Boundary</h2>
          <p class="blueprint-intro">
            Generated JavaScript executes with ambient access to <code>window</code>, <code>document</code>, and <code>fetch</code>. Compiling WebAssembly Text (<code>.wat</code>) to <code>.wasm</code> at runtime restricts the module to linear memory and explicitly declared host imports, while an automated <code>Wasm(x) === JS(x)</code> equivalence check fails closed on semantic divergence.
          </p>
          <div class="blueprint-files" aria-label="Implementation source files">
            <span class="blueprint-files-label">Source files:</span>
            <a class="blueprint-file-link" href="https://github.com/PaulKinlan/zero-js-wat-web/blob/main/src/worker.ts" target="_blank" rel="noopener noreferrer">src/worker.ts</a>
            <a class="blueprint-file-link" href="https://github.com/PaulKinlan/zero-js-wat-web/blob/main/public/lib/wat-compiler.js" target="_blank" rel="noopener noreferrer">public/lib/wat-compiler.js</a>
            <a class="blueprint-file-link" href="https://github.com/PaulKinlan/zero-js-wat-web/blob/main/public/lib/wat-presets.js" target="_blank" rel="noopener noreferrer">public/lib/wat-presets.js</a>
            <a class="blueprint-file-link" href="https://github.com/PaulKinlan/zero-js-wat-web/blob/main/public/app.js" target="_blank" rel="noopener noreferrer">public/app.js</a>
          </div>
        </div>
        <div class="blueprint-compare">
          <div class="blueprint-col">
            <span class="blueprint-col-label blueprint-label-today">Ambient JavaScript DOM mutation</span>
            <pre class="code-view blueprint-code" tabindex="0"><code data-lang="js">// Generated JS runs with ambient DOM and network authority
export function renderWidgetBars(count, seed) {
  const out = document.getElementById("chart"); // Ambient global DOM access
  for (let i = 0; i &lt; count; i++) {
    const h = 16 + ((i * 29 + seed * 17) % 84);
    const bar = document.createElement("div");
    bar.textContent = String(h);
    out.appendChild(bar); // Direct DOM mutation without declared capability
  }
}</code></pre>
          </div>
          <div class="blueprint-col">
            <span class="blueprint-col-label blueprint-label-future">Capability-imported .wat module</span>
            <pre class="code-view blueprint-code" tabindex="0"><code data-lang="wat">;; public/lib/wat-presets.js — .wat bounded by explicit host import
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
        <details class="blueprint-details blueprint-setup">
          <summary>Complete Page Setup: HTML Controls, Fail-Closed Gate &amp; Worker Parity Route</summary>
          <p class="blueprint-setup-note">
            Matches the live markup in <code>renderHtml()</code> (<code>src/worker.ts</code>), <code>generateWatFromSpec()</code> (<code>public/lib/wat-presets.js</code>), and the fail-closed verification loop in <code>public/app.js</code>.
          </p>
          <pre class="code-view blueprint-code" tabindex="0"><code data-lang="js">&lt;!-- 1. Page HTML Setup (src/worker.ts) --&gt;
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

// 2. Runtime Compilation + Fail-Closed Equivalence Gate (public/app.js)
const compiled = compileWat(els.watEditor.value);
const { instance } = await WebAssembly.instantiate(compiled.wasm, {
  dom: {
    paint_bar(index, heightPx, band) {
      domEvents.push({ index, heightPx, band });
    }
  }
});

let passed = 0;
for (const input of state.activeItem.testInputs) {
  const jsOut = runJsReference(state.activeItem.id, input, { ...state.spec, seed: 7 });
  const wasmOut = invokeTarget(state.activeItem, instance.exports, input, state.spec, domEvents);
  if (wasmOut === jsOut) passed += 1;
}

if (passed !== state.activeItem.testInputs.length) {
  // Fail closed: block DOM host-import commit and benchmark execution
  renderFailClosedGate(passed, state.activeItem.testInputs.length);
  return;
}

// 3. Edge Worker Parity Route (src/worker.ts -> POST /api/compile-wat)
const res = await fetch("/api/compile-wat", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ wat: els.watEditor.value })
});</code></pre>
        </details>
        <div class="blueprint-shifts">
          <div class="blueprint-shift-card">
            <span class="blueprint-shift-label">What is removed</span>
            <p>External C/Rust compiler toolchains for small generated routines and ambient <code>window</code>/<code>document</code>/<code>fetch</code> access inside pure compute logic.</p>
          </div>
          <div class="blueprint-shift-card">
            <span class="blueprint-shift-label">What becomes explicit</span>
            <p>Declared <code>(import "dom" "paint_bar")</code> host capabilities, fail-closed <code>Wasm(x) === JS(x)</code> equivalence checks, and deterministic binary sections.</p>
          </div>
          <div class="blueprint-shift-card">
            <span class="blueprint-shift-label">Remaining trade-offs</span>
            <p>Raw <code>.wat</code> often uses more tokens than equivalent JS, cold compile latency must amortize across warm iterations, and DOM/string marshaling still crosses linear memory or JS host imports.</p>
          </div>
        </div>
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
          'Cache-Control': 'no-cache',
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
            'Cache-Control': 'no-cache',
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
          'Cache-Control': 'no-cache',
          'X-Wat-Preset': preset.id,
          'X-Wat-Bytes': String(compiled.byteLength),
          'X-Wat-Compile-Ms': String(compiled.compileMs),
          ...SECURITY_HEADERS,
        },
      });
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const wrapped = new Response(assetResponse.body, assetResponse);
    wrapped.headers.set('Cache-Control', 'no-cache');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
      if (!wrapped.headers.has(k)) {
        wrapped.headers.set(k, v);
      }
    }
    return wrapped;
  },
};
