import { compileWat } from '/lib/wat-compiler.js';
import {
  compareDomTraces,
  createFastJsRaceRunner,
  DOM_BATCHED_COMMAND_BUFFER_WAT,
  estimateMetrics,
  generateWatFromSpec,
  getPreset,
  injectDomOnlyBug,
  injectSemanticBug,
  runJsReference,
  WAT_PRESETS,
} from '/lib/wat-presets.js';
import { highlightElement } from '/lib/syntax-highlight.js';

/** @typedef {import('/lib/wat-compiler.js').WasmCompileResult} WasmCompileResult */
/** @typedef {import('/lib/wat-compiler.js').WasmSectionInfo} WasmSectionInfo */
/** @typedef {import('/lib/wat-presets.js').DomPaintEvent} DomPaintEvent */
/** @typedef {import('/lib/wat-presets.js').WatPreset} WatPreset */
/** @typedef {import('/lib/wat-presets.js').SynthesizedWatItem} SynthesizedWatItem */
/** @typedef {import('/lib/wat-presets.js').WatSpecConfig} WatSpecConfig */

/** @type {Record<number, string>} */
const SECTION_CLASS_MAP = {
  0: 'sec-0',
  1: 'sec-1',
  2: 'sec-2',
  3: 'sec-3',
  5: 'sec-5',
  7: 'sec-7',
  10: 'sec-10',
  11: 'sec-11',
};

/**
 * @template T
 * @param {string} id
 * @param {{ new (...args: any[]): T }} ctor
 * @returns {T}
 */
function requireEl(id, ctor) {
  const el = document.getElementById(id);
  if (!(el instanceof ctor)) {
    throw new Error(`Missing required element #${id}`);
  }
  return el;
}

/**
 * @param {Uint8Array} bytes
 * @param {WebAssembly.Imports} [imports]
 * @returns {Promise<WebAssembly.Instance>}
 */
async function instantiateWasmBytes(bytes, imports) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const res = /** @type {unknown} */ (await WebAssembly.instantiate(copy.buffer, imports));
  if (res && typeof res === 'object' && 'instance' in res) {
    return /** @type {{ instance: WebAssembly.Instance }} */ (res).instance;
  }
  return /** @type {WebAssembly.Instance} */ (res);
}

const els = {
  explainerTrigger: document.getElementById('explainer-trigger'),
  explainerPopover: document.getElementById('wat-explainer-popover'),
  presetTabs: requireEl('preset-tabs', HTMLElement),
  synthForm: requireEl('synth-form', HTMLFormElement),
  specAlgorithm: requireEl('spec-algorithm', HTMLSelectElement),
  specFactor: requireEl('spec-factor', HTMLInputElement),
  specModulo: requireEl('spec-modulo', HTMLInputElement),
  activeQuestion: requireEl('active-question', HTMLElement),
  activeSummary: requireEl('active-summary', HTMLElement),
  metricWatSize: requireEl('metric-wat-size', HTMLElement),
  metricWatTokens: requireEl('metric-wat-tokens', HTMLElement),
  metricJsSize: requireEl('metric-js-size', HTMLElement),
  metricJsTokens: requireEl('metric-js-tokens', HTMLElement),
  metricWasmBytes: requireEl('metric-wasm-bytes', HTMLElement),
  metricCompileMs: requireEl('metric-compile-ms', HTMLElement),
  gateCard: requireEl('gate-card', HTMLElement),
  metricGateStatus: requireEl('metric-gate-status', HTMLElement),
  metricGateSub: requireEl('metric-gate-sub', HTMLElement),
  watEditor: requireEl('wat-editor', HTMLTextAreaElement),
  compileBtn: requireEl('compile-btn', HTMLButtonElement),
  injectBugBtn: requireEl('inject-bug-btn', HTMLButtonElement),
  injectDomBugBtn: requireEl('inject-dom-bug-btn', HTMLButtonElement),
  resetBtn: requireEl('reset-btn', HTMLButtonElement),
  compileStatus: requireEl('compile-status', HTMLElement),
  exportPill: requireEl('export-pill', HTMLElement),
  jsOracleCode: requireEl('js-oracle-code', HTMLElement),
  gateCountPill: requireEl('gate-count-pill', HTMLElement),
  equivTbody: requireEl('equiv-tbody', HTMLElement),
  raceBtn: requireEl('race-btn', HTMLButtonElement),
  raceBars: requireEl('race-bars', HTMLElement),
  raceSummary: requireEl('race-summary', HTMLElement),
  domStage: requireEl('dom-bridge-stage', HTMLElement),
  domCalls: requireEl('dom-bridge-calls', HTMLElement),
  domBars: requireEl('dom-bridge-bars', HTMLElement),
  hexMeta: requireEl('hex-meta', HTMLElement),
  sectionPills: requireEl('section-pills', HTMLElement),
  hexDump: requireEl('hex-dump', HTMLElement),
  edgeMeta: requireEl('edge-meta', HTMLElement),
  edgeJsonCode: requireEl('edge-json-code', HTMLElement),
};

/**
 * @type {{
 *   mode: 'preset' | 'synth',
 *   activeItem: WatPreset | SynthesizedWatItem,
 *   spec: WatSpecConfig,
 *   verifySeq: number,
 *   lastVerified: { watSource: string, compiled: WasmCompileResult } | null
 * }}
 */
const state = {
  mode: 'preset',
  activeItem: WAT_PRESETS[0],
  spec: { algorithm: 'sum-squares', factor: 7, modulo: 97 },
  verifySeq: 0,
  lastVerified: null,
};

/**
 * Embed mode (?embed=1) + rAF-throttled ResizeObserver height bridge.
 */
function initEmbedBridge() {
  const params = new URLSearchParams(window.location.search);
  const isEmbed = params.get('embed') === '1';
  if (isEmbed) {
    document.documentElement.dataset.embed = '1';
  }
  if (!isEmbed && window.self === window.top) return;

  let rafId = 0;
  let lastHeight = 0;

  const postHeight = () => {
    rafId = 0;
    const height = Math.ceil(document.documentElement.scrollHeight);
    if (height > 0 && height !== lastHeight) {
      lastHeight = height;
      try {
        window.parent.postMessage({ type: 'aifocus:lab-height', height }, '*');
      } catch {
        // Ignore cross-origin messaging errors when parent is inaccessible
      }
    }
  };

  const scheduleMeasure = () => {
    if (!rafId) {
      rafId = window.requestAnimationFrame(postHeight);
    }
  };

  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(document.documentElement);
    if (document.body) observer.observe(document.body);
  }
  window.addEventListener('load', scheduleMeasure);
  scheduleMeasure();
}

// Progressive fallback for Popover API ONLY when native popovertarget is unsupported.
// Avoids Safari/Firefox double-toggle when popovertarget works natively without commandfor.
if (
  els.explainerTrigger instanceof HTMLButtonElement &&
  els.explainerPopover instanceof HTMLElement &&
  !('popoverTargetElement' in HTMLButtonElement.prototype)
) {
  els.explainerTrigger.addEventListener('click', () => {
    if (typeof els.explainerPopover?.togglePopover === 'function') {
      els.explainerPopover.togglePopover();
    } else if (els.explainerPopover) {
      els.explainerPopover.hidden = !els.explainerPopover.hidden;
    }
  });
}

/**
 * @param {string} tag
 * @param {string} [className]
 * @param {string | number} [text]
 * @returns {HTMLElement}
 */
function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

/** @param {Node} node */
function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function highlightStaticCodeBlocks() {
  const blocks = document.querySelectorAll('pre.blueprint-code code');
  for (const codeEl of blocks) {
    if (codeEl instanceof HTMLElement) {
      const lang = /** @type {import('/lib/syntax-highlight.js').HighlightLanguage} */ (
        codeEl.dataset.lang || 'auto'
      );
      highlightElement(codeEl, codeEl.textContent || '', lang);
    }
  }
}

/** @param {string | null} presetId */
function setActiveTabButton(presetId) {
  const buttons = els.presetTabs.querySelectorAll('.tab-btn');
  for (const btn of buttons) {
    if (!(btn instanceof HTMLElement)) continue;
    const match = btn.dataset.presetId === presetId && state.mode === 'preset';
    btn.classList.toggle('is-active', match);
    btn.setAttribute('aria-pressed', String(match));
  }
}

function syncDomBugButtonVisibility() {
  els.injectDomBugBtn.hidden = state.activeItem.id !== 'dom-bridge';
}

/** @param {string} presetId */
function loadPreset(presetId) {
  const preset = getPreset(presetId) || WAT_PRESETS[0];
  state.mode = 'preset';
  state.activeItem = preset;
  state.lastVerified = null;
  setActiveTabButton(preset.id);
  syncDomBugButtonVisibility();
  els.activeQuestion.textContent = preset.question;
  els.activeSummary.textContent = preset.summary;
  els.watEditor.value = preset.wat;
  highlightElement(els.jsOracleCode, preset.jsDisplay, 'js');
  els.exportPill.textContent = `export "${preset.exportName}"`;
  void compileAndVerifyAll();
}

function loadSynthesizedSpec() {
  const rawAlg = els.specAlgorithm.value;
  /** @type {WatSpecConfig['algorithm']} */
  const algorithm =
    rawAlg === 'xor-checksum' || rawAlg === 'threshold-count' || rawAlg === 'collatz-steps'
      ? rawAlg
      : 'sum-squares';
  state.spec = {
    algorithm,
    factor: Number.parseInt(els.specFactor.value, 10) || 7,
    modulo: Number.parseInt(els.specModulo.value, 10) || 97,
  };
  const synth = generateWatFromSpec(state.spec);
  state.mode = 'synth';
  state.activeItem = synth;
  state.lastVerified = null;
  setActiveTabButton(null);
  syncDomBugButtonVisibility();
  els.activeQuestion.textContent =
    'Can a parameterized .wat template compile at runtime and pass an automated JS equivalence gate?';
  els.activeSummary.textContent = `Generated \`${synth.spec.algorithm}\` (factor=${synth.spec.factor}, modulo=${synth.spec.modulo}) as raw S-expressions, compiled live to binary .wasm, and verified against the reference JS implementation.`;
  els.watEditor.value = synth.wat;
  highlightElement(els.jsOracleCode, synth.jsDisplay, 'js');
  els.exportPill.textContent = `export "${synth.exportName}"`;
  void compileAndVerifyAll();
}

/**
 * @param {string} watSource
 * @param {WasmCompileResult | null} compiled
 */
function updateSourceMetrics(watSource, compiled) {
  const metrics = estimateMetrics(watSource, state.activeItem.jsDisplay);
  const ratio =
    metrics.jsEstTokens > 0 ? (metrics.watEstTokens / metrics.jsEstTokens).toFixed(2) : '—';
  els.metricWatSize.textContent = `${metrics.watBytes} B`;
  els.metricWatTokens.textContent = `Est. tokens: ${metrics.watEstTokens} (${ratio}x JS overhead)`;
  els.metricJsSize.textContent = `${metrics.jsBytes} B`;
  els.metricJsTokens.textContent = `Est. tokens: ${metrics.jsEstTokens} (comments stripped)`;
  if (compiled) {
    els.metricWasmBytes.textContent = `${compiled.byteLength} B`;
    els.metricCompileMs.textContent = `Compiled locally in ${compiled.compileMs} ms`;
  }
}

/**
 * @param {WebAssembly.Exports} exportsObj
 * @param {string} preferredName
 * @returns {((...args: number[]) => number) | null}
 */
function resolvePrimaryExport(exportsObj, preferredName) {
  const preferred = exportsObj[preferredName];
  if (typeof preferred === 'function') {
    return /** @type {(...args: number[]) => number} */ (preferred);
  }
  for (const key of Object.keys(exportsObj)) {
    const candidate = exportsObj[key];
    if (typeof candidate === 'function') {
      return /** @type {(...args: number[]) => number} */ (candidate);
    }
  }
  return null;
}

/**
 * @param {WatPreset | SynthesizedWatItem} item
 * @param {WebAssembly.Exports} wasmExports
 * @param {number | string} input
 * @param {DomPaintEvent[] | null} domSink
 * @returns {number}
 */
function invokeTarget(item, wasmExports, input, domSink) {
  const fn = resolvePrimaryExport(wasmExports, item.exportName);
  if (!fn) throw new Error(`No exported function \`${item.exportName}\` found`);

  if (item.id === 'utf8-hash') {
    const memory = wasmExports.memory;
    if (!(memory instanceof WebAssembly.Memory)) {
      throw new Error('Expected exported `memory` for UTF-8 hash');
    }
    const bytes = new TextEncoder().encode(String(input));
    const memView = new Uint8Array(memory.buffer, 0, bytes.length);
    memView.set(bytes);
    return fn(0, bytes.length);
  }

  if (item.id === 'dot-product') {
    const memory = wasmExports.memory;
    if (!(memory instanceof WebAssembly.Memory)) {
      throw new Error('Expected exported `memory` for vector dot product');
    }
    const len = Number(input);
    const neededBytes = len * 16;
    if (memory.buffer.byteLength < neededBytes) {
      const missingPages = Math.ceil((neededBytes - memory.buffer.byteLength) / 65536);
      memory.grow(missingPages);
    }
    const viewA = new Float64Array(memory.buffer, 0, len);
    const viewB = new Float64Array(memory.buffer, len * 8, len);
    for (let i = 0; i < len; i++) {
      viewA[i] = ((i % 13) + 1) * 0.25;
      viewB[i] = ((i % 7) + 1) * 0.5;
    }
    return fn(0, len * 8, len);
  }

  if (item.id === 'dom-bridge') {
    if (domSink) domSink.length = 0;
    return fn(Number(input), 7);
  }

  return fn(Number(input));
}

/** @param {unknown} v */
function formatValue(v) {
  if (typeof v === 'number' && !Number.isInteger(v)) {
    return Number(v.toFixed(4)).toString();
  }
  return String(v);
}

/**
 * @param {number} passed
 * @param {number} total
 * @param {string | null} [detail]
 */
function renderFailClosedGate(passed, total, detail) {
  clearNode(els.raceBars);
  const banner = createEl('div', 'fail-closed-banner');
  banner.appendChild(
    createEl(
      'strong',
      '',
      `Fail-closed gate blocked execution (${passed}/${total} test vectors matched)`
    )
  );
  banner.appendChild(
    createEl(
      'p',
      '',
      detail ||
        'The .wat compiled to valid WebAssembly bytes, but scalar output or host-import side effects diverged from the JS oracle. Benchmark execution and DOM host-import commits stay blocked until all vectors match or you click Reset.'
    )
  );
  els.raceBars.appendChild(banner);
  els.raceSummary.textContent = '';

  if (state.activeItem.id === 'dom-bridge') {
    els.domStage.hidden = false;
    clearNode(els.domBars);
    els.domBars.appendChild(
      createEl(
        'div',
        'dom-blocked-note',
        'DOM commit blocked: dom.paint_bar events were discarded because scalar or side-effect trace verification failed closed.'
      )
    );
    els.domCalls.textContent = '0 host commits (blocked)';
  } else {
    els.domStage.hidden = true;
  }
}

async function compileAndVerifyAll() {
  const watSource = els.watEditor.value;
  state.lastVerified = null;
  /** @type {WasmCompileResult} */
  let compiled;
  try {
    compiled = compileWat(watSource);
  } catch (err) {
    updateSourceMetrics(watSource, null);
    els.compileStatus.className = 'status-line is-err';
    els.compileStatus.textContent = err instanceof Error ? err.message : String(err);
    els.gateCard.className = 'metric-card is-fail';
    els.metricGateStatus.textContent = 'Compile Error';
    els.metricGateSub.textContent = 'Fix syntax before executing Wasm';
    els.gateCountPill.textContent = '0 / 0 passed';
    clearNode(els.equivTbody);
    clearNode(els.raceBars);
    els.raceSummary.textContent = '';
    els.domStage.hidden = true;
    void verifyOnWorker(watSource, null);
    return;
  }

  updateSourceMetrics(watSource, compiled);
  renderHexInspector(compiled);

  /** @type {DomPaintEvent[]} */
  const wasmDomEvents = [];
  /** @type {WebAssembly.Instance} */
  let instance;
  try {
    instance = await instantiateWasmBytes(compiled.wasm, {
      dom: {
        /**
         * @param {number} index
         * @param {number} heightPx
         * @param {number} band
         */
        paint_bar(index, heightPx, band) {
          wasmDomEvents.push({ index, heightPx, band });
        },
      },
    });
  } catch (err) {
    els.compileStatus.className = 'status-line is-err';
    els.compileStatus.textContent = `WebAssembly validation error: ${err instanceof Error ? err.message : String(err)}`;
    els.gateCard.className = 'metric-card is-fail';
    els.metricGateStatus.textContent = 'Validation Failed';
    els.metricGateSub.textContent = 'Rejected by browser Wasm verifier';
    els.gateCountPill.textContent = '0 / 0 passed';
    clearNode(els.equivTbody);
    clearNode(els.raceBars);
    els.raceSummary.textContent = '';
    els.domStage.hidden = true;
    void verifyOnWorker(watSource, compiled);
    return;
  }

  els.compileStatus.className = 'status-line is-ok';
  els.compileStatus.textContent = `Compiled locally in ${compiled.compileMs} ms (${compiled.byteLength} bytes, ${compiled.sections.length} sections).`;

  // Run Equivalence Test Gate (scalar + side-effect trace verification)
  clearNode(els.equivTbody);
  let passed = 0;
  const total = state.activeItem.testInputs.length;
  /** @type {DomPaintEvent[]} */
  let finalDomEvents = [];
  /** @type {string | null} */
  let firstTraceMismatch = null;

  for (const input of state.activeItem.testInputs) {
    /** @type {DomPaintEvent[]} */
    const jsDomEvents = [];
    const jsOut = runJsReference(state.activeItem.id, input, {
      ...state.spec,
      seed: 7,
      paintBar:
        state.activeItem.id === 'dom-bridge'
          ? (index, heightPx, band) => {
              jsDomEvents.push({ index, heightPx, band });
            }
          : undefined,
    });

    /** @type {number | undefined} */
    let wasmOut;
    /** @type {string | null} */
    let runtimeErr = null;
    try {
      wasmOut = invokeTarget(state.activeItem, instance.exports, input, wasmDomEvents);
    } catch (err) {
      runtimeErr = err instanceof Error ? err.message : String(err);
    }

    const scalarMatch =
      runtimeErr === null &&
      typeof wasmOut === 'number' &&
      (typeof jsOut === 'number' && !Number.isInteger(jsOut)
        ? Math.abs(wasmOut - jsOut) < 1e-6
        : wasmOut === jsOut);

    let traceMatch = true;
    let traceNote = '';
    if (state.activeItem.id === 'dom-bridge' && runtimeErr === null) {
      const traceCmp = compareDomTraces(jsDomEvents, wasmDomEvents);
      traceMatch = traceCmp.matched;
      if (traceCmp.matched) {
        traceNote = ` · ${traceCmp.actualCount}/${traceCmp.expectedCount} paint_bar calls`;
        finalDomEvents = wasmDomEvents.slice();
      } else {
        traceNote = ` · TRACE DIFF (${traceCmp.firstMismatch})`;
        if (!firstTraceMismatch) {
          firstTraceMismatch = `Scalar sum matched (${wasmOut}), but dom.paint_bar side-effect trace diverged on input=${input}: ${traceCmp.firstMismatch}.`;
        }
      }
    }

    const match = scalarMatch && traceMatch;
    if (match) passed++;

    const tr = createEl('tr');
    const labelText = typeof input === 'string' ? JSON.stringify(input) : String(input);
    tr.appendChild(createEl('td', '', labelText));
    const jsCellText =
      state.activeItem.id === 'dom-bridge'
        ? `${formatValue(jsOut)} (${jsDomEvents.length} calls)`
        : formatValue(jsOut);
    tr.appendChild(createEl('td', '', jsCellText));
    const wasmCellText = runtimeErr
      ? `Err: ${runtimeErr}`
      : `${formatValue(wasmOut)}${traceNote}`;
    tr.appendChild(createEl('td', '', wasmCellText));
    const tdStatus = createEl('td');
    const badgeLabel = match
      ? state.activeItem.id === 'dom-bridge'
        ? 'MATCH + TRACE'
        : 'MATCH'
      : scalarMatch && !traceMatch
        ? 'TRACE DIFF'
        : 'DIVERGES';
    tdStatus.appendChild(createEl('span', `equiv-badge ${match ? 'is-pass' : 'is-fail'}`, badgeLabel));
    tr.appendChild(tdStatus);
    els.equivTbody.appendChild(tr);
  }

  const allPassed = passed === total;
  els.gateCountPill.textContent = `${passed} / ${total} passed`;
  els.gateCard.className = `metric-card ${allPassed ? 'is-pass' : 'is-fail'}`;
  els.metricGateStatus.textContent = allPassed
    ? `PASS (${passed}/${total})`
    : `FAIL-CLOSED (${passed}/${total})`;
  els.metricGateSub.textContent = allPassed
    ? state.activeItem.id === 'dom-bridge'
      ? 'Scalar sum + every dom.paint_bar (idx, h, band) matched'
      : 'Compiled .wasm matches JS oracle on all vectors'
    : firstTraceMismatch
      ? 'Blocked: dom.paint_bar side-effect trace diverged'
      : 'Execution and DOM commit blocked on divergence';

  if (!allPassed) {
    renderFailClosedGate(passed, total, firstTraceMismatch);
    void verifyOnWorker(watSource, compiled);
    return;
  }

  state.lastVerified = { watSource, compiled };

  if (state.activeItem.id === 'dom-bridge') {
    renderDomBars(finalDomEvents);
  } else {
    els.domStage.hidden = true;
  }

  await runRace(watSource, compiled);
  void verifyOnWorker(watSource, compiled);
}

/** @param {DomPaintEvent[]} events */
function renderDomBars(events) {
  els.domStage.hidden = false;
  clearNode(els.domBars);
  let rendered = 0;
  for (const ev of events) {
    const bar = createEl('div', `wat-bar band-${Math.abs(ev.band) % 3}`);
    const clampedH = Math.max(8, Math.min(100, ev.heightPx));
    bar.style.height = `${clampedH}%`;
    bar.title = `bar #${ev.index}: height=${ev.heightPx}`;
    els.domBars.appendChild(bar);
    rendered++;
  }
  els.domCalls.textContent = `${rendered} verified host crossings (final vector n=${events.length})`;
}

/**
 * Create a reusable pool of DOM bar elements for fair DOM update benchmarking.
 * @param {number} count
 * @returns {HTMLDivElement[]}
 */
function ensureDomBarPool(count) {
  els.domStage.hidden = false;
  const existing = els.domBars.querySelectorAll('.wat-bar');
  if (existing.length === count) {
    return /** @type {HTMLDivElement[]} */ (Array.from(existing));
  }
  clearNode(els.domBars);
  /** @type {HTMLDivElement[]} */
  const pool = [];
  for (let i = 0; i < count; i++) {
    const bar = /** @type {HTMLDivElement} */ (createEl('div', 'wat-bar band-0'));
    els.domBars.appendChild(bar);
    pool.push(bar);
  }
  return pool;
}

/**
 * @param {string} watSource
 * @param {WasmCompileResult} precompiled
 */
async function runRace(watSource, precompiled) {
  const item = state.activeItem;
  const iterations = item.raceIterations;
  const inputVal = item.raceInput;
  const spec = state.spec;
  const metrics = estimateMetrics(watSource, item.jsDisplay);
  const tokenRatio =
    metrics.jsEstTokens > 0 ? (metrics.watEstTokens / metrics.jsEstTokens).toFixed(2) : '—';

  /** @type {Uint8Array | null} */
  let utf8Bytes = null;
  /** @type {Float64Array | null} */
  let vecA = null;
  /** @type {Float64Array | null} */
  let vecB = null;
  if (item.id === 'utf8-hash') {
    utf8Bytes = new TextEncoder().encode(
      'WebAssembly-WAT-'.repeat(Math.ceil(inputVal / 16)).slice(0, inputVal)
    );
  } else if (item.id === 'dot-product') {
    vecA = new Float64Array(inputVal);
    vecB = new Float64Array(inputVal);
    for (let i = 0; i < inputVal; i++) {
      vecA[i] = ((i % 13) + 1) * 0.25;
      vecB[i] = ((i % 7) + 1) * 0.5;
    }
  }

  // Dedicated 3-way DOM host-import vs. batched linear-memory command buffer vs. direct JS race
  if (item.id === 'dom-bridge') {
    const barPool = ensureDomBarPool(inputVal);
    /**
     * @param {number} index
     * @param {number} heightPx
     * @param {number} band
     */
    const applyBarToDom = (index, heightPx, band) => {
      const bar = barPool[index];
      if (!bar) return;
      const clampedH = Math.max(8, Math.min(100, heightPx));
      bar.style.height = `${clampedH}%`;
      bar.className = `wat-bar band-${Math.abs(band) % 3}`;
    };

    // 1. Cold compile + instantiate + 1st call for per-bar import module
    const coldStart = performance.now();
    const coldCompiled = compileWat(watSource);
    const perBarInst = await instantiateWasmBytes(coldCompiled.wasm, {
      dom: { paint_bar: applyBarToDom },
    });
    const perBarFn = resolvePrimaryExport(perBarInst.exports, item.exportName);
    if (perBarFn) perBarFn(inputVal, 7);
    const coldMs = performance.now() - coldStart;

    // Compile batched linear-memory command buffer module
    const batchedCompiled = compileWat(DOM_BATCHED_COMMAND_BUFFER_WAT);
    const batchedInst = await instantiateWasmBytes(batchedCompiled.wasm);
    const batchedFn = resolvePrimaryExport(batchedInst.exports, 'render_bars_batched');
    const batchedMem = batchedInst.exports.memory;

    // 2. Warm Wasm per-bar host import (count boundary crossings per frame)
    let perBarSink = 0;
    const perBarStart = performance.now();
    for (let iter = 0; iter < iterations; iter++) {
      if (perBarFn) perBarSink += perBarFn(inputVal, 7);
    }
    const perBarMs = performance.now() - perBarStart;

    // 3. Warm Wasm batched linear-memory command buffer (1 boundary crossing per frame)
    let batchedSink = 0;
    const batchedStart = performance.now();
    if (batchedFn && batchedMem instanceof WebAssembly.Memory) {
      const cmdView = new Int32Array(batchedMem.buffer, 0, inputVal * 3);
      for (let iter = 0; iter < iterations; iter++) {
        batchedSink += batchedFn(inputVal, 7, 0);
        for (let i = 0; i < inputVal; i++) {
          const base = i * 3;
          applyBarToDom(cmdView[base], cmdView[base + 1], cmdView[base + 2]);
        }
      }
    }
    const batchedMs = performance.now() - batchedStart;

    // 4. Warm JS direct DOM update (fair: executes the exact same applyBarToDom callback)
    const fastJsDom = createFastJsRaceRunner('dom-bridge', {
      seed: 7,
      paintBar: applyBarToDom,
    });
    let jsSink = 0;
    const jsStart = performance.now();
    for (let iter = 0; iter < iterations; iter++) {
      jsSink += fastJsDom(inputVal);
    }
    const warmJsMs = performance.now() - jsStart;

    if (perBarSink !== batchedSink || batchedSink !== jsSink) {
      els.raceSummary.textContent = `Warning: race checksums diverged (perBar=${perBarSink}, batched=${batchedSink}, js=${jsSink}).`;
    } else {
      const crossingTotal = iterations * inputVal;
      const batchedVsPerBar = (Math.max(0.001, perBarMs) / Math.max(0.001, batchedMs)).toFixed(2);
      const jsVsBatched = (Math.max(0.001, batchedMs) / Math.max(0.001, warmJsMs)).toFixed(2);
      els.raceSummary.textContent = `Fair DOM mutation race (${iterations} frames x ${inputVal} bars, all paths update real DOM nodes): per-bar import crossed Wasm->JS ${crossingTotal} times (${perBarMs.toFixed(2)} ms) vs. batched Int32Array command buffer with ${iterations} crossings (${batchedMs.toFixed(2)} ms, ${batchedVsPerBar}x vs per-bar) vs. direct JS (${warmJsMs.toFixed(2)} ms, batched is ${jsVsBatched}x JS). Token overhead: ${tokenRatio}x JS.`;
    }

    renderRaceBars([
      {
        label: `Cold .wat -> .wasm + 1st DOM frame (n=${inputVal})`,
        ms: coldMs,
        cls: 'cold',
        note: `${coldMs.toFixed(2)} ms`,
      },
      {
        label: `Warm .wasm per-bar dom.paint_bar (${iterations * inputVal} crossings)`,
        ms: perBarMs,
        cls: 'wasm',
        note: `${perBarMs.toFixed(2)} ms`,
      },
      {
        label: `Warm .wasm batched linear-memory buffer (${iterations} crossings)`,
        ms: batchedMs,
        cls: 'batched',
        note: `${batchedMs.toFixed(2)} ms`,
      },
      {
        label: `Warm JS direct DOM updates (${iterations} frames, n=${inputVal})`,
        ms: warmJsMs,
        cls: 'js',
        note: `${warmJsMs.toFixed(2)} ms`,
      },
    ]);
    els.domCalls.textContent = `${inputVal} bars live · ${iterations * inputVal} per-bar vs. ${iterations} batched crossings`;
    return;
  }

  // 1. Cold Compile + Instantiate + 1st Execution
  const coldStart = performance.now();
  const coldCompiled = compileWat(watSource);
  const warmInst = await instantiateWasmBytes(coldCompiled.wasm, {
    dom: { paint_bar: () => {} },
  });
  const wasmFn = resolvePrimaryExport(warmInst.exports, item.exportName);

  const mem = warmInst.exports.memory;
  if (item.id === 'utf8-hash' && mem instanceof WebAssembly.Memory && utf8Bytes && wasmFn) {
    new Uint8Array(mem.buffer, 0, utf8Bytes.length).set(utf8Bytes);
    wasmFn(0, utf8Bytes.length);
  } else if (
    item.id === 'dot-product' &&
    mem instanceof WebAssembly.Memory &&
    vecA &&
    vecB &&
    wasmFn
  ) {
    const needed = inputVal * 16;
    if (mem.buffer.byteLength < needed) {
      mem.grow(Math.ceil((needed - mem.buffer.byteLength) / 65536));
    }
    new Float64Array(mem.buffer, 0, inputVal).set(vecA);
    new Float64Array(mem.buffer, inputVal * 8, inputVal).set(vecB);
    wasmFn(0, inputVal * 8, inputVal);
  } else if (wasmFn) {
    wasmFn(inputVal);
  }
  const coldMs = performance.now() - coldStart;

  // 2. Warm Wasm Loop (note: utf8-hash and dot-product operate on pre-staged linear memory)
  let wasmSink = 0;
  const wasmStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    if (!wasmFn) break;
    if (item.id === 'utf8-hash' && utf8Bytes) wasmSink ^= wasmFn(0, utf8Bytes.length);
    else if (item.id === 'dot-product') wasmSink += wasmFn(0, inputVal * 8, inputVal);
    else wasmSink += wasmFn(inputVal);
  }
  const warmWasmMs = performance.now() - wasmStart;

  // 3. Fair Warm JS Loop (allocation-free, no per-iteration dispatch or object spread)
  let jsSink = 0;
  const jsStart = performance.now();
  if (item.id === 'dot-product' && vecA && vecB) {
    for (let i = 0; i < iterations; i++) {
      let acc = 0;
      for (let k = 0; k < inputVal; k++) acc += vecA[k] * vecB[k];
      jsSink += acc;
    }
  } else {
    const fastJs = createFastJsRaceRunner(item.id, { ...spec, seed: 7 });
    if (item.id === 'utf8-hash' && utf8Bytes) {
      for (let i = 0; i < iterations; i++) {
        jsSink ^= fastJs(utf8Bytes);
      }
    } else {
      for (let i = 0; i < iterations; i++) {
        jsSink += fastJs(inputVal);
      }
    }
  }
  const warmJsMs = performance.now() - jsStart;

  if (Number.isNaN(wasmSink) && Number.isNaN(jsSink)) {
    console.debug(precompiled.byteLength);
  }

  const preStagedNote =
    item.id === 'utf8-hash' || item.id === 'dot-product'
      ? ' · pre-staged linear memory (copy excluded)'
      : '';

  renderRaceBars([
    {
      label: `Cold .wat -> .wasm + 1st call (n=${inputVal})`,
      ms: coldMs,
      cls: 'cold',
      note: `${coldMs.toFixed(2)} ms`,
    },
    {
      label: `Warm .wasm (${iterations} runs, n=${inputVal}${preStagedNote})`,
      ms: warmWasmMs,
      cls: 'wasm',
      note: `${warmWasmMs.toFixed(2)} ms`,
    },
    {
      label: `Warm JS JIT (${iterations} runs, n=${inputVal}, allocation-free)`,
      ms: warmJsMs,
      cls: 'js',
      note: `${warmJsMs.toFixed(2)} ms`,
    },
  ]);

  const safeWasm = Math.max(0.001, warmWasmMs);
  const safeJs = Math.max(0.001, warmJsMs);
  const perIterWasm = warmWasmMs / iterations;
  const perIterJs = warmJsMs / iterations;
  const savedPerIter = perIterJs - perIterWasm;
  const breakevenText =
    savedPerIter > 1e-6
      ? `Breakeven to amortize ${coldMs.toFixed(2)} ms cold compile: ~${Math.ceil(coldMs / savedPerIter)} calls.`
      : `Breakeven: N* = ∞ (warm JS stayed equal or faster; cold compile does not amortize).`;

  if (warmWasmMs < warmJsMs) {
    const speedup = (safeJs / safeWasm).toFixed(2);
    const totalWithCold = (coldMs + warmWasmMs).toFixed(2);
    els.raceSummary.textContent = `Warm Wasm ran ${speedup}x faster than allocation-free JS (${totalWithCold} ms including cold compile vs ${warmJsMs.toFixed(2)} ms JS). ${breakevenText} Token overhead: ${tokenRatio}x JS.`;
  } else {
    const ratio = (safeWasm / safeJs).toFixed(2);
    els.raceSummary.textContent = `Allocation-free JS matched or outran warm Wasm (${ratio}x) before adding ${coldMs.toFixed(2)} ms cold compile latency. ${breakevenText} Token overhead: ${tokenRatio}x JS.`;
  }
}

/**
 * @param {Array<{ label: string, ms: number, cls: string, note: string }>} rows
 */
function renderRaceBars(rows) {
  clearNode(els.raceBars);
  const maxMs = Math.max(0.05, ...rows.map((r) => r.ms));
  for (const r of rows) {
    const rowEl = createEl('div', 'race-row');
    const meta = createEl('div', 'race-meta');
    meta.appendChild(createEl('strong', '', r.label));
    meta.appendChild(createEl('span', '', r.note));
    const track = createEl('div', 'race-track');
    const fill = createEl('div', `race-fill ${r.cls}`);
    fill.style.width = `${Math.max(3, (r.ms / maxMs) * 100).toFixed(1)}%`;
    track.appendChild(fill);
    rowEl.appendChild(meta);
    rowEl.appendChild(track);
    els.raceBars.appendChild(rowEl);
  }
}

/**
 * @param {WasmSectionInfo[]} sections
 * @param {number} idx
 */
function sectionClassForOffset(sections, idx) {
  for (const sec of sections) {
    if (idx >= sec.start && idx < sec.end) {
      return SECTION_CLASS_MAP[sec.id] || 'sec-10';
    }
  }
  return 'sec-0';
}

/** @param {WasmCompileResult} compiled */
function renderHexInspector(compiled) {
  els.hexMeta.textContent = `${compiled.byteLength} bytes across ${compiled.sections.length} Wasm sections`;
  clearNode(els.sectionPills);
  for (const sec of compiled.sections) {
    const pill = createEl(
      'span',
      `sec-pill ${SECTION_CLASS_MAP[sec.id] || 'sec-10'}`,
      `${sec.name}: ${sec.length}B (0x${sec.start.toString(16)}..0x${(sec.end - 1).toString(16)})`
    );
    els.sectionPills.appendChild(pill);
  }

  clearNode(els.hexDump);
  const bytes = compiled.wasm;
  for (let rowStart = 0; rowStart < bytes.length; rowStart += 16) {
    const row = createEl('div', 'hex-row');
    row.appendChild(createEl('span', 'hex-offset', `${rowStart.toString(16).padStart(4, '0')}:`));
    const byteWrap = createEl('span', 'hex-bytes');
    let ascii = '';
    for (let i = 0; i < 16; i++) {
      const idx = rowStart + i;
      if (idx < bytes.length) {
        const b = bytes[idx];
        byteWrap.appendChild(
          createEl(
            'span',
            `hex-byte ${sectionClassForOffset(compiled.sections, idx)}`,
            b.toString(16).padStart(2, '0')
          )
        );
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
      } else {
        byteWrap.appendChild(createEl('span', 'hex-byte', '  '));
        ascii += ' ';
      }
    }
    row.appendChild(byteWrap);
    row.appendChild(createEl('span', 'hex-ascii', `|${ascii}|`));
    els.hexDump.appendChild(row);
  }
}

/**
 * @param {string} watSource
 * @param {WasmCompileResult | null} localCompiled
 */
async function verifyOnWorker(watSource, localCompiled) {
  const seq = ++state.verifySeq;
  els.edgeMeta.textContent = 'Sending to POST /api/compile-wat...';
  try {
    const res = await fetch('/api/compile-wat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wat: watSource }),
    });
    const payload = await res.json();
    if (seq !== state.verifySeq) return;
    const previewPayload = {
      ...payload,
      wasmBase64:
        typeof payload.wasmBase64 === 'string'
          ? `${payload.wasmBase64.slice(0, 48)}... (${payload.wasmBase64.length} chars)`
          : undefined,
    };
    highlightElement(els.edgeJsonCode, JSON.stringify(previewPayload, null, 2), 'json');
    const timingLabel =
      payload.clockClamped || payload.compileMs === 0
        ? '0ms — Worker clock clamped without I/O'
        : `${payload.compileMs}ms`;
    if (res.ok && localCompiled && payload.byteLength === localCompiled.byteLength) {
      els.edgeMeta.textContent = `Match: Browser ${localCompiled.byteLength}B === Worker ${payload.byteLength}B (${timingLabel})`;
    } else if (!res.ok) {
      els.edgeMeta.textContent = `Worker reported HTTP ${res.status}: ${payload.error}`;
    } else {
      els.edgeMeta.textContent = `Worker compiled ${payload.byteLength}B (${timingLabel})`;
    }
  } catch (err) {
    if (seq !== state.verifySeq) return;
    els.edgeMeta.textContent = 'Worker request failed';
    highlightElement(els.edgeJsonCode, String(err), 'plain');
  }
}

els.presetTabs.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const btn = event.target.closest('[data-preset-id]');
  if (!(btn instanceof HTMLElement) || !btn.dataset.presetId) return;
  loadPreset(btn.dataset.presetId);
});

els.synthForm.addEventListener('submit', (event) => {
  event.preventDefault();
  loadSynthesizedSpec();
});

els.compileBtn.addEventListener('click', () => {
  void compileAndVerifyAll();
});

els.injectBugBtn.addEventListener('click', () => {
  els.watEditor.value = injectSemanticBug(els.watEditor.value);
  void compileAndVerifyAll();
});

els.injectDomBugBtn.addEventListener('click', () => {
  els.watEditor.value = injectDomOnlyBug(els.watEditor.value);
  void compileAndVerifyAll();
});

els.resetBtn.addEventListener('click', () => {
  els.watEditor.value = state.activeItem.wat;
  void compileAndVerifyAll();
});

els.raceBtn.addEventListener('click', () => {
  const currentWat = els.watEditor.value;
  if (state.lastVerified && state.lastVerified.watSource === currentWat) {
    void runRace(currentWat, state.lastVerified.compiled);
  } else {
    void compileAndVerifyAll();
  }
});

initEmbedBridge();
highlightStaticCodeBlocks();
loadPreset(WAT_PRESETS[0].id);
