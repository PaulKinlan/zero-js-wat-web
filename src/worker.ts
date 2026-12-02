import { compileWat, WatCompileError } from '../public/lib/wat-compiler.js';
import { getPreset, WAT_PRESETS } from '../public/lib/wat-presets.js';

const MAX_WAT_BYTES = 32 * 1024;

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' https://fonts.googleapis.com",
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
  const presetTabs = WAT_PRESETS.map(
    (p, idx) =>
      `<button type="button" class="tab-btn${idx === 0 ? ' is-active' : ''}" data-preset-id="${escapeHtml(p.id)}" aria-pressed="${idx === 0 ? 'true' : 'false'}">${escapeHtml(p.title)}</button>`
  ).join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Live .wat-to-.wasm Compiler &amp; Equivalence Gate</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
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
            When AI models generate code directly in <a href="https://webassembly.github.io/spec/core/text/index.html" target="_blank" rel="noopener noreferrer">WebAssembly Text (<code>.wat</code>)</a> instead of JavaScript, nobody has to read stack instructions by hand if an automated test gate checks every output first. This lab compiles <code>.wat</code> to binary <code>.wasm</code> live in your browser and on a Cloudflare Worker, blocks bugs before anything runs, and measures whether runtime Wasm actually beats JavaScript. (Companion to <a href="https://aifoc.us/wat-the-heck/" target="_blank" rel="noopener noreferrer">WAT the heck?</a>)
          </p>
        </div>
        <div class="masthead-actions">
          <button
            type="button"
            class="ghost-btn"
            id="explainer-trigger"
            popovertarget="wat-explainer-popover"
          >
            How this differs from static Wasm &rarr;
          </button>
          <a class="ghost-btn" href="https://github.com/PaulKinlan/zero-js-wat-web" target="_blank" rel="noopener noreferrer">GitHub Source</a>
        </div>
      </div>

      <div id="wat-explainer-popover" popover="auto" class="explainer-popover">
        <h3>Why compile raw <code>.wat</code> at runtime?</h3>
        <p>Instead of shipping a precompiled static binary, this page runs a zero-dependency S-expression compiler in JavaScript that parses any <code>(module ...)</code> text on demand in both your browser and the Cloudflare Worker (<code>POST /api/compile-wat</code>), then checks every test vector—and every <code>dom.paint_bar</code> side-effect call—against a JS reference oracle before allowing execution or benchmarking.</p>
        <p class="popover-note"><strong>Three measurements exposed below:</strong> (1) Estimated token count of <code>.wat</code> vs. equivalent JS (both stripped of comments). (2) Fail-closed detection of scalar and side-effect divergences without manual stack-code review. (3) Cold compile + instantiate latency vs. warm Wasm, fair allocation-free JS JIT loops, and batched linear-memory DOM command buffers.</p>
      </div>
    </header>

    <main class="workspace">
      <section class="why-callout" aria-label="Why this matters, what it opens up, and how the tests work">
        <div class="why-callout-grid">
          <div class="why-callout-item">
            <span class="why-label">Why this matters</span>
            <p>
              Generated JavaScript gets automatic access to <code>window</code>, <code>document</code>, and <code>fetch</code>.
              WebAssembly modules get none of that unless the host explicitly passes an import—making <code>.wat</code> a
              tight sandbox if we can compile and verify it safely on the fly.
            </p>
          </div>
          <div class="why-callout-item">
            <span class="why-label">What this opens up</span>
            <p>
              Generated <code>.wat</code> safety checks without a C or Rust build step: an automated oracle verifies both
              return values (<code>Wasm(x) === JS(x)</code>) and DOM host-call traces before committing UI updates, while
              exposing real token-cost and compile-time trade-offs against JS.
            </p>
          </div>
          <div class="why-callout-item">
            <span class="why-label">How the tests work</span>
            <p>
              Pick a preset or generate a custom <code>.wat</code> module, click <strong>Inject Bug</strong> to see the
              gate fail closed, open <strong>DOM Host-Import Boundary</strong> to inject a DOM-only bug, and compare
              per-call host imports against the batched <a href="https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/JavaScript_interface/Memory" target="_blank" rel="noopener noreferrer">linear-memory</a> command buffer.
            </p>
          </div>
        </div>
      </section>

      <nav class="lab-jump-bar" aria-label="Quick section navigation">
        <a class="jump-pill jump-pill-demo" href="#live-demo">&#9654; Live Interactive Workbench</a>
        <a class="jump-pill jump-pill-code" href="#architecture-diagram">&#9635; Architecture</a>
        <a class="jump-pill jump-pill-code" href="#developer-code">&lt;/&gt; How This Is Set Up</a>
      </nav>

      <div id="live-demo" class="live-demo-anchor" tabindex="-1"></div>

      <section class="controls-bar" aria-label="Preset and Spec Controls">
        <div class="preset-group">
          <div class="section-label">Curated Explorations</div>
          <div class="tab-row" id="preset-tabs">${presetTabs}</div>
        </div>

        <form class="synth-bar" id="synth-form">
          <div class="section-label">Parameterized Spec-to-WAT Templates</div>
          <div class="synth-fields">
            <div class="synth-field">
              <label for="spec-algorithm">Template</label>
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
            <button type="submit" class="primary-btn" id="synth-btn">Generate &amp; Compile .wat</button>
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
          <strong class="metric-value" id="metric-wasm-bytes">—</strong>
          <span class="metric-sub" id="metric-compile-ms">Compiling locally...</span>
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
              <button type="button" class="danger-btn-sm" id="inject-dom-bug-btn" hidden>Inject DOM-Only Bug</button>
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
              <span class="panel-sub">Fail-closed check: verifies scalar output and host-import call traces</span>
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
              <span class="panel-sub">Fair allocation-free JS vs. Wasm race plus batched linear-memory DOM comparison</span>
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

      <figure id="architecture-diagram" class="diagram-card" aria-labelledby="arch-title">
        <div class="arch-head">
          <span class="arch-kicker">Architecture</span>
          <span id="arch-title" class="arch-heading">Runtime .wat compilation, fail-closed scalar + trace gate &amp; host-import boundary</span>
        </div>

        <div class="arch-origin-zone">
          <div class="arch-zone-label">Browser &amp; Edge Parity Pipeline · Zero External Compiler Toolchain</div>
          <div class="arch-flow">
            <section class="arch-node arch-node-input" aria-label="Spec and raw WAT source">
              <span class="arch-node-tag">1. Source</span>
              <h3 class="arch-node-title">Parameterized Template or Raw <code>.wat</code></h3>
              <code class="arch-code-pill">(module (func ...))</code>
              <ul class="arch-bullets">
                <li>Editable S-expression stack IR</li>
                <li>Comment-stripped token ratio vs. JS oracle</li>
              </ul>
            </section>

            <div class="arch-connector" aria-hidden="true">
              <span class="arch-edge-label">Parse</span>
              <svg class="arch-arrow" viewBox="0 0 24 24" width="20" height="20" fill="none">
                <path d="M12 4v14m0 0-5-5m5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>

            <section class="arch-node arch-node-compiler" aria-label="Runtime S-expression compiler">
              <span class="arch-node-tag">2. Compiler</span>
              <h3 class="arch-node-title">Zero-Dep Compiler <code class="arch-inline-file">public/lib/wat-compiler.js</code></h3>
              <ol class="arch-steps">
                <li>Tokenize &amp; parse folded or flat opcodes</li>
                <li>Resolve <code>(type $t)</code> params &amp; validate <code>end $label</code></li>
                <li>Encode LEB128 sections (<code>00 61 73 6d</code>)</li>
                <li>Instantiate with explicit import table only</li>
              </ol>
            </section>

            <div class="arch-connector" aria-hidden="true">
              <span class="arch-edge-label">Verify</span>
              <svg class="arch-arrow" viewBox="0 0 24 24" width="20" height="20" fill="none">
                <path d="M12 4v14m0 0-5-5m5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>

            <div class="arch-outcomes" aria-label="Equivalence gate outcomes">
              <section class="arch-node arch-node-allow" aria-label="Equivalence gate pass">
                <span class="arch-status arch-status-allow">PASS · COMMIT</span>
                <h3 class="arch-node-title">Race &amp; DOM Boundary</h3>
                <code class="arch-code-pill arch-code-allow">Wasm(x) === JS(x) &amp; trace match</code>
                <div class="arch-chip-row" aria-label="Execution modes">
                  <span class="arch-chip">Per-bar import</span>
                  <span class="arch-chip">Batched Int32Array</span>
                </div>
              </section>

              <section class="arch-node arch-node-deny" aria-label="Equivalence gate fail-closed">
                <span class="arch-status arch-status-deny">FAIL-CLOSED</span>
                <h3 class="arch-node-title">Execution &amp; DOM Blocked</h3>
                <code class="arch-code-pill arch-code-deny">Scalar or paint_bar diff</code>
                <p class="arch-note">Blocks race execution and discards DOM host-import commits on any mismatch.</p>
              </section>
            </div>
          </div>
        </div>

        <section class="arch-worker-bar" aria-label="Cloudflare Edge Worker parity">
          <div class="arch-worker-head">
            <h3 class="arch-worker-title">Cloudflare Edge Worker <code class="arch-inline-file">src/worker.ts</code></h3>
            <span class="arch-worker-badge">Binary Parity Check</span>
          </div>
          <p class="arch-worker-desc">
            Runs the same <code>wat-compiler.js</code> module on <code>POST /api/compile-wat</code> and serves live <code>application/wasm</code> binaries at <code>/wasm/preset/&lt;id&gt;.wasm</code>. Reports clock clamping honestly when Cloudflare Workers freezes <code>performance.now()</code> during synchronous compilation without I/O.
          </p>
        </section>

        <figcaption>
          Both browser and Worker compile identical binary sections. No external C/Rust toolchain is required; host capabilities stay restricted to linear memory and declared imports.
        </figcaption>
      </figure>

      <section class="inspector-accordion" aria-label="Low-Level Binary and Worker Inspectors">
        <details name="wat-inspector" open>
          <summary>
            <span>01 · Compiled <code>.wasm</code> Section Map &amp; Binary Hex Dump</span>
            <span class="summary-meta" id="hex-meta">Pending compilation</span>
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
                <li><code>(func $id? (export "...")? (type $t)? (param ...)* (result ...)? (local ...)* ...)</code></li>
                <li><code>(memory (export "memory")? min max?)</code> and <code>(data ...)</code></li>
              </ul>
            </div>
            <div>
              <h4>Control Flow &amp; Instructions</h4>
              <ul>
                <li>Folded S-expressions <code>(op (arg1) (arg2))</code> and flat linear opcodes with checked <code>end $label</code></li>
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
            Generated JavaScript executes with ambient access to <code>window</code>, <code>document</code>, and <code>fetch</code>. Compiling WebAssembly Text (<code>.wat</code>) to <code>.wasm</code> at runtime restricts the module to linear memory and explicitly declared host imports, while an automated <code>Wasm(x) === JS(x)</code> scalar and side-effect trace check fails closed on semantic divergence.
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
          <summary>Complete Page Setup: Fail-Closed Trace Gate, Batched Command Buffer &amp; Worker Parity</summary>
          <p class="blueprint-setup-note">
            Matches the live markup in <code>renderHtml()</code> (<code>src/worker.ts</code>), <code>DOM_BATCHED_COMMAND_BUFFER_WAT</code> / <code>compareDomTraces()</code> (<code>public/lib/wat-presets.js</code>), and the fail-closed verification loop in <code>public/app.js</code>.
          </p>
          <pre class="code-view blueprint-code" tabindex="0"><code data-lang="js">// 1. Side-Effect Trace + Scalar Equivalence Gate (public/app.js)
const jsEvents = [];
const wasmEvents = [];
const jsOut = runJsReference("dom-bridge", count, {
  seed: 7,
  paintBar(index, heightPx, band) { jsEvents.push({ index, heightPx, band }); }
});
const wasmOut = instance.exports.render_bars(count, 7);
const trace = compareDomTraces(jsEvents, wasmEvents);
if (wasmOut !== jsOut || !trace.matched) {
  renderFailClosedGate(); // Blocks benchmark &amp; discards DOM commits
}

// 2. Batched Linear-Memory Command Buffer (1 boundary crossing per frame)
const sum = batchedExports.render_bars_batched(count, 7, 0);
const cmds = new Int32Array(batchedExports.memory.buffer, 0, count * 3);
for (let i = 0; i &lt; count; i++) {
  applyBar(cmds[i * 3], cmds[i * 3 + 1], cmds[i * 3 + 2]);
}</code></pre>
        </details>
        <div class="blueprint-shifts">
          <div class="blueprint-shift-card">
            <span class="blueprint-shift-label">What is removed</span>
            <p>External C/Rust compiler toolchains for small generated routines and ambient <code>window</code>/<code>document</code>/<code>fetch</code> access inside pure compute logic.</p>
          </div>
          <div class="blueprint-shift-card">
            <span class="blueprint-shift-label">What becomes explicit</span>
            <p>Declared <code>(import "dom" "paint_bar")</code> host capabilities, fail-closed scalar + trace equivalence checks, and batched linear-memory command buffers.</p>
          </div>
          <div class="blueprint-shift-card">
            <span class="blueprint-shift-label">Remaining trade-offs</span>
            <p>Raw <code>.wat</code> uses more tokens than equivalent JS, cold compile latency must amortize across warm iterations, and per-element host crossings still add overhead unless batched.</p>
          </div>
        </div>
      </section>

      <details class="glossary-panel">
        <summary>Key terms &amp; further reading</summary>
        <dl class="glossary-list">
          <dt><a href="https://webassembly.github.io/spec/core/text/index.html" target="_blank" rel="noopener noreferrer">WebAssembly Text Format (<code>.wat</code>) &#8599;</a></dt>
          <dd>The human-readable S-expression text syntax for WebAssembly modules that compiles directly into binary <code>.wasm</code> bytes.</dd>
          <dt><a href="https://developer.mozilla.org/en-US/docs/WebAssembly" target="_blank" rel="noopener noreferrer">WebAssembly (<code>.wasm</code>) Sandbox &#8599;</a></dt>
          <dd>A portable binary instruction format that runs in an isolated linear memory with zero access to the DOM or network unless explicitly imported.</dd>
          <dt><a href="https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/JavaScript_interface/Memory" target="_blank" rel="noopener noreferrer">Linear Memory Command Buffer &#8599;</a></dt>
          <dd>A shared <code>Int32Array</code> buffer where Wasm writes UI commands in one pass so JavaScript reads and renders them in a single boundary crossing.</dd>
          <dt><a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src" target="_blank" rel="noopener noreferrer">CSP <code>wasm-unsafe-eval</code> &#8599;</a></dt>
          <dd>A strict Content Security Policy keyword that permits compiling WebAssembly binaries without enabling dynamic JavaScript code execution from strings.</dd>
          <dt><a href="https://aifoc.us/wat-the-heck/" target="_blank" rel="noopener noreferrer">Equivalence &amp; Trace Oracle &#8599;</a></dt>
          <dd>An automated check comparing both scalar outputs (<code>Wasm(x) === JS(x)</code>) and recorded host-import calls before committing results.</dd>
        </dl>
      </details>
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
        const clockClamped = compiled.compileMs === 0;
        return jsonResponse({
          ok: true,
          byteLength: compiled.byteLength,
          compileMs: compiled.compileMs,
          clockClamped,
          timingNote: clockClamped
            ? 'Cloudflare Workers clamps performance.now() during synchronous JS execution without I/O (reported as 0ms).'
            : 'Measured synchronous compilation duration in milliseconds.',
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
          'X-Wat-Compile-Ms': compiled.compileMs === 0 ? '0 (clamped)' : String(compiled.compileMs),
          ...SECURITY_HEADERS,
        },
      });
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const wrapped = new Response(assetResponse.body, assetResponse);
    wrapped.headers.set('Cache-Control', 'no-cache');
    wrapped.headers.delete('X-Frame-Options');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
      wrapped.headers.set(k, v);
    }
    return wrapped;
  },
} satisfies ExportedHandler<Env>;
