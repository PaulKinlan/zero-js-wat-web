import { compileWat } from '/lib/wat-compiler.js';
import {
  estimateMetrics,
  generateWatFromSpec,
  getPreset,
  injectSemanticBug,
  runJsReference,
  WAT_PRESETS,
} from '/lib/wat-presets.js';
import { highlightElement } from '/lib/syntax-highlight.js';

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

const els = {
  explainerTrigger: document.getElementById('explainer-trigger'),
  explainerPopover: document.getElementById('wat-explainer-popover'),
  presetTabs: document.getElementById('preset-tabs'),
  synthForm: document.getElementById('synth-form'),
  specAlgorithm: document.getElementById('spec-algorithm'),
  specFactor: document.getElementById('spec-factor'),
  specModulo: document.getElementById('spec-modulo'),
  activeQuestion: document.getElementById('active-question'),
  activeSummary: document.getElementById('active-summary'),
  metricWatSize: document.getElementById('metric-wat-size'),
  metricWatTokens: document.getElementById('metric-wat-tokens'),
  metricJsSize: document.getElementById('metric-js-size'),
  metricJsTokens: document.getElementById('metric-js-tokens'),
  metricWasmBytes: document.getElementById('metric-wasm-bytes'),
  metricCompileMs: document.getElementById('metric-compile-ms'),
  gateCard: document.getElementById('gate-card'),
  metricGateStatus: document.getElementById('metric-gate-status'),
  metricGateSub: document.getElementById('metric-gate-sub'),
  watEditor: document.getElementById('wat-editor'),
  compileBtn: document.getElementById('compile-btn'),
  injectBugBtn: document.getElementById('inject-bug-btn'),
  resetBtn: document.getElementById('reset-btn'),
  compileStatus: document.getElementById('compile-status'),
  exportPill: document.getElementById('export-pill'),
  jsOracleCode: document.getElementById('js-oracle-code'),
  gateCountPill: document.getElementById('gate-count-pill'),
  equivTbody: document.getElementById('equiv-tbody'),
  raceBtn: document.getElementById('race-btn'),
  raceBars: document.getElementById('race-bars'),
  raceSummary: document.getElementById('race-summary'),
  domStage: document.getElementById('dom-bridge-stage'),
  domCalls: document.getElementById('dom-bridge-calls'),
  domBars: document.getElementById('dom-bridge-bars'),
  hexMeta: document.getElementById('hex-meta'),
  sectionPills: document.getElementById('section-pills'),
  hexDump: document.getElementById('hex-dump'),
  edgeMeta: document.getElementById('edge-meta'),
  edgeJsonCode: document.getElementById('edge-json-code'),
};

const state = {
  mode: 'preset',
  activeItem: WAT_PRESETS[0],
  spec: { algorithm: 'sum-squares', factor: 7, modulo: 97 },
  verifySeq: 0,
};

// Progressive fallback for Invoker Commands (`commandfor`) in older browsers
if (
  els.explainerTrigger &&
  els.explainerPopover &&
  !('commandForElement' in HTMLButtonElement.prototype)
) {
  els.explainerTrigger.addEventListener('click', () => {
    if (typeof els.explainerPopover.togglePopover === 'function') {
      els.explainerPopover.togglePopover();
    } else {
      els.explainerPopover.hidden = !els.explainerPopover.hidden;
    }
  });
}

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function highlightStaticCodeBlocks() {
  const blocks = document.querySelectorAll('pre.blueprint-code code');
  for (const codeEl of blocks) {
    highlightElement(codeEl, codeEl.textContent, codeEl.dataset.lang || 'auto');
  }
}

function setActiveTabButton(presetId) {
  const buttons = els.presetTabs.querySelectorAll('.tab-btn');
  for (const btn of buttons) {
    const match = btn.dataset.presetId === presetId && state.mode === 'preset';
    btn.classList.toggle('is-active', match);
    btn.setAttribute('aria-pressed', String(match));
  }
}

function loadPreset(presetId) {
  const preset = getPreset(presetId) || WAT_PRESETS[0];
  state.mode = 'preset';
  state.activeItem = preset;
  setActiveTabButton(preset.id);
  els.activeQuestion.textContent = preset.question;
  els.activeSummary.textContent = preset.summary;
  els.watEditor.value = preset.wat;
  highlightElement(els.jsOracleCode, preset.jsDisplay, 'js');
  els.exportPill.textContent = `export "${preset.exportName}"`;
  compileAndVerifyAll();
}

function loadSynthesizedSpec() {
  state.spec = {
    algorithm: els.specAlgorithm.value,
    factor: Number.parseInt(els.specFactor.value, 10) || 7,
    modulo: Number.parseInt(els.specModulo.value, 10) || 97,
  };
  const synth = generateWatFromSpec(state.spec);
  state.mode = 'synth';
  state.activeItem = synth;
  setActiveTabButton(null);
  els.activeQuestion.textContent =
    'Can a parameterized spec synthesize .wat at runtime and pass an automated JS equivalence gate?';
  els.activeSummary.textContent =
    `Generated \`${synth.spec.algorithm}\` (factor=${synth.spec.factor}, modulo=${synth.spec.modulo}) as raw S-expressions, compiled live to binary .wasm, and verified against the reference JS implementation.`;
  els.watEditor.value = synth.wat;
  highlightElement(els.jsOracleCode, synth.jsDisplay, 'js');
  els.exportPill.textContent = `export "${synth.exportName}"`;
  compileAndVerifyAll();
}

function updateSourceMetrics(watSource, compiled) {
  const metrics = estimateMetrics(watSource, state.activeItem.jsDisplay);
  const ratio =
    metrics.jsEstTokens > 0
      ? (metrics.watEstTokens / metrics.jsEstTokens).toFixed(2)
      : '—';
  els.metricWatSize.textContent = `${metrics.watBytes} B`;
  els.metricWatTokens.textContent = `Est. tokens: ${metrics.watEstTokens} (${ratio}x JS)`;
  els.metricJsSize.textContent = `${metrics.jsBytes} B`;
  els.metricJsTokens.textContent = `Est. tokens: ${metrics.jsEstTokens}`;
  if (compiled) {
    els.metricWasmBytes.textContent = `${compiled.byteLength} B`;
    els.metricCompileMs.textContent = `Compiled in ${compiled.compileMs} ms`;
  }
}

function resolvePrimaryExport(exportsObj, preferredName) {
  if (typeof exportsObj[preferredName] === 'function') return exportsObj[preferredName];
  for (const key of Object.keys(exportsObj)) {
    if (typeof exportsObj[key] === 'function') return exportsObj[key];
  }
  return null;
}

function invokeTarget(item, wasmExports, input, _specConfig, domSink) {
  const fn = resolvePrimaryExport(wasmExports, item.exportName);
  if (!fn) throw new Error(`No exported function \`${item.exportName}\` found`);

  if (item.id === 'utf8-hash') {
    if (!wasmExports.memory) throw new Error('Expected exported `memory` for UTF-8 hash');
    const bytes = new TextEncoder().encode(String(input));
    const memView = new Uint8Array(wasmExports.memory.buffer, 0, bytes.length);
    memView.set(bytes);
    return fn(0, bytes.length);
  }

  if (item.id === 'dot-product') {
    if (!wasmExports.memory) throw new Error('Expected exported `memory` for vector dot product');
    const len = Number(input);
    const neededBytes = len * 16;
    if (wasmExports.memory.buffer.byteLength < neededBytes) {
      const missingPages = Math.ceil((neededBytes - wasmExports.memory.buffer.byteLength) / 65536);
      wasmExports.memory.grow(missingPages);
    }
    const viewA = new Float64Array(wasmExports.memory.buffer, 0, len);
    const viewB = new Float64Array(wasmExports.memory.buffer, len * 8, len);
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

function formatValue(v) {
  if (typeof v === 'number' && !Number.isInteger(v)) {
    return Number(v.toFixed(4)).toString();
  }
  return String(v);
}

function renderFailClosedGate(passed, total) {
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
      'The .wat compiled to valid WebAssembly bytes, but output diverged from the JS oracle. Benchmark execution and DOM host-import commits stay blocked until all vectors match or you click Reset.'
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
        'DOM commit blocked: dom.paint_bar events were discarded because the equivalence gate failed closed.'
      )
    );
    els.domCalls.textContent = '0 host commits (blocked)';
  } else {
    els.domStage.hidden = true;
  }
}

async function compileAndVerifyAll() {
  const watSource = els.watEditor.value;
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
    verifyOnWorker(watSource, null);
    return;
  }

  updateSourceMetrics(watSource, compiled);
  renderHexInspector(compiled);

  const domEvents = [];
  let instance;
  try {
    const { instance: inst } = await WebAssembly.instantiate(compiled.wasm, {
      dom: {
        paint_bar(index, heightPx, band) {
          domEvents.push({ index, heightPx, band });
        },
      },
    });
    instance = inst;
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
    verifyOnWorker(watSource, compiled);
    return;
  }

  els.compileStatus.className = 'status-line is-ok';
  els.compileStatus.textContent = `Compiled locally in ${compiled.compileMs} ms (${compiled.byteLength} bytes, ${compiled.sections.length} sections).`;

  // Run Equivalence Test Gate
  clearNode(els.equivTbody);
  let passed = 0;
  const total = state.activeItem.testInputs.length;

  for (const input of state.activeItem.testInputs) {
    const jsOut = runJsReference(state.activeItem.id, input, {
      ...state.spec,
      seed: 7,
    });
    let wasmOut;
    let runtimeErr = null;
    try {
      wasmOut = invokeTarget(state.activeItem, instance.exports, input, state.spec, domEvents);
    } catch (err) {
      runtimeErr = err instanceof Error ? err.message : String(err);
    }

    const match =
      runtimeErr === null &&
      (typeof jsOut === 'number' && !Number.isInteger(jsOut)
        ? Math.abs(wasmOut - jsOut) < 1e-6
        : wasmOut === jsOut);

    if (match) passed++;

    const tr = createEl('tr');
    const labelText = typeof input === 'string' ? JSON.stringify(input) : String(input);
    tr.appendChild(createEl('td', '', labelText));
    tr.appendChild(createEl('td', '', formatValue(jsOut)));
    tr.appendChild(createEl('td', '', runtimeErr ? `Err: ${runtimeErr}` : formatValue(wasmOut)));
    const tdStatus = createEl('td');
    tdStatus.appendChild(createEl('span', `equiv-badge ${match ? 'is-pass' : 'is-fail'}`, match ? 'MATCH' : 'DIVERGES'));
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
    ? 'Compiled .wasm matches JS oracle on all vectors'
    : 'Execution and DOM commit blocked on divergence';

  if (!allPassed) {
    renderFailClosedGate(passed, total);
    verifyOnWorker(watSource, compiled);
    return;
  }

  if (state.activeItem.id === 'dom-bridge') {
    renderDomBars(domEvents);
  } else {
    els.domStage.hidden = true;
  }

  await runRace(watSource, compiled);
  verifyOnWorker(watSource, compiled);
}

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
  els.domCalls.textContent = `${rendered} host crossings executed by Wasm`;
}

async function runRace(watSource, precompiled) {
  const item = state.activeItem;
  const iterations = item.raceIterations;
  const inputVal = item.raceInput;
  const spec = state.spec;

  let utf8Bytes = null;
  let vecA = null;
  let vecB = null;
  if (item.id === 'utf8-hash') {
    utf8Bytes = new TextEncoder().encode('WebAssembly-WAT-'.repeat(Math.ceil(inputVal / 16)).slice(0, inputVal));
  } else if (item.id === 'dot-product') {
    vecA = new Float64Array(inputVal);
    vecB = new Float64Array(inputVal);
    for (let i = 0; i < inputVal; i++) {
      vecA[i] = ((i % 13) + 1) * 0.25;
      vecB[i] = ((i % 7) + 1) * 0.5;
    }
  }

  const noopPaint = () => {};

  // 1. Cold Compile + Instantiate + 1st Execution
  const coldStart = performance.now();
  const coldCompiled = compileWat(watSource);
  const { instance: warmInst } = await WebAssembly.instantiate(coldCompiled.wasm, {
    dom: { paint_bar: noopPaint },
  });
  const wasmFn = resolvePrimaryExport(warmInst.exports, item.exportName);

  if (item.id === 'utf8-hash' && warmInst.exports.memory && utf8Bytes) {
    new Uint8Array(warmInst.exports.memory.buffer, 0, utf8Bytes.length).set(utf8Bytes);
    wasmFn(0, utf8Bytes.length);
  } else if (item.id === 'dot-product' && warmInst.exports.memory && vecA && vecB) {
    const needed = inputVal * 16;
    if (warmInst.exports.memory.buffer.byteLength < needed) {
      warmInst.exports.memory.grow(Math.ceil((needed - warmInst.exports.memory.buffer.byteLength) / 65536));
    }
    new Float64Array(warmInst.exports.memory.buffer, 0, inputVal).set(vecA);
    new Float64Array(warmInst.exports.memory.buffer, inputVal * 8, inputVal).set(vecB);
    wasmFn(0, inputVal * 8, inputVal);
  } else if (item.id === 'dom-bridge') {
    wasmFn(inputVal, 7);
  } else if (wasmFn) {
    wasmFn(inputVal);
  }
  const coldMs = performance.now() - coldStart;

  // 2. Warm Wasm Loop
  let wasmSink = 0;
  const wasmStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    if (item.id === 'utf8-hash') wasmSink ^= wasmFn(0, utf8Bytes.length);
    else if (item.id === 'dot-product') wasmSink += wasmFn(0, inputVal * 8, inputVal);
    else if (item.id === 'dom-bridge') wasmSink += wasmFn(inputVal, 7);
    else wasmSink += wasmFn(inputVal);
  }
  const warmWasmMs = performance.now() - wasmStart;

  // 3. Warm JS Oracle Loop
  let jsSink = 0;
  const jsStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    if (item.id === 'utf8-hash') jsSink ^= runJsReference('utf8-hash', utf8Bytes, spec);
    else if (item.id === 'dot-product') {
      let acc = 0;
      for (let k = 0; k < inputVal; k++) acc += vecA[k] * vecB[k];
      jsSink += acc;
    } else {
      jsSink += runJsReference(item.id, inputVal, { ...spec, seed: 7 });
    }
  }
  const warmJsMs = performance.now() - jsStart;

  if (Number.isNaN(wasmSink) && Number.isNaN(jsSink)) console.log(precompiled.byteLength);

  const warmWasmLabel =
    item.id === 'dom-bridge'
      ? `Warm .wasm + dom.paint_bar (${iterations} runs, ${iterations * inputVal} crossings)`
      : `Warm .wasm (${iterations} runs, n=${inputVal})`;

  renderRaceBars([
    {
      label: `Cold .wat -> .wasm + 1st call (n=${inputVal})`,
      ms: coldMs,
      cls: 'cold',
      note: `${coldMs.toFixed(2)} ms`,
    },
    {
      label: warmWasmLabel,
      ms: warmWasmMs,
      cls: 'wasm',
      note: `${warmWasmMs.toFixed(2)} ms`,
    },
    {
      label: `Warm JS Oracle (${iterations} runs, n=${inputVal})`,
      ms: warmJsMs,
      cls: 'js',
      note: `${warmJsMs.toFixed(2)} ms`,
    },
  ]);

  const safeWasm = Math.max(0.001, warmWasmMs);
  const safeJs = Math.max(0.001, warmJsMs);
  if (item.id === 'dom-bridge') {
    const ratio = (safeWasm / safeJs).toFixed(2);
    els.raceSummary.textContent = `Host-import boundary note: ${iterations * inputVal} Wasm -> JS calls crossed dom.paint_bar (${ratio}x warm JS time, plus ${coldMs.toFixed(2)} ms cold compile).`;
  } else if (warmWasmMs < warmJsMs) {
    const speedup = (safeJs / safeWasm).toFixed(2);
    const totalWithCold = (coldMs + warmWasmMs).toFixed(2);
    els.raceSummary.textContent = `Warm Wasm ran ${speedup}x faster than warm JS; including ${coldMs.toFixed(2)} ms cold compile, total is ${totalWithCold} ms vs ${warmJsMs.toFixed(2)} ms JS.`;
  } else {
    const ratio = (safeWasm / safeJs).toFixed(2);
    els.raceSummary.textContent = `Warm JS matched or outran warm Wasm (${ratio}x) on this workload, before adding ${coldMs.toFixed(2)} ms cold .wat compile latency.`;
  }
}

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

function sectionClassForOffset(sections, idx) {
  for (const sec of sections) {
    if (idx >= sec.start && idx < sec.end) {
      return SECTION_CLASS_MAP[sec.id] || 'sec-10';
    }
  }
  return 'sec-0';
}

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
          createEl('span', `hex-byte ${sectionClassForOffset(compiled.sections, idx)}`, b.toString(16).padStart(2, '0'))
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
    if (res.ok && localCompiled && payload.byteLength === localCompiled.byteLength) {
      els.edgeMeta.textContent = `Match: Browser ${localCompiled.byteLength}B === Worker ${payload.byteLength}B (${payload.compileMs}ms)`;
    } else if (!res.ok) {
      els.edgeMeta.textContent = `Worker reported HTTP ${res.status}: ${payload.error}`;
    } else {
      els.edgeMeta.textContent = `Worker compiled ${payload.byteLength}B`;
    }
  } catch (err) {
    if (seq !== state.verifySeq) return;
    els.edgeMeta.textContent = 'Worker request failed';
    highlightElement(els.edgeJsonCode, String(err), 'plain');
  }
}

els.presetTabs.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-preset-id]');
  if (!btn) return;
  loadPreset(btn.dataset.presetId);
});

els.synthForm.addEventListener('submit', (event) => {
  event.preventDefault();
  loadSynthesizedSpec();
});

els.compileBtn.addEventListener('click', () => {
  compileAndVerifyAll();
});

els.injectBugBtn.addEventListener('click', () => {
  els.watEditor.value = injectSemanticBug(els.watEditor.value);
  compileAndVerifyAll();
});

els.resetBtn.addEventListener('click', () => {
  els.watEditor.value = state.activeItem.wat;
  compileAndVerifyAll();
});

els.raceBtn.addEventListener('click', () => {
  compileAndVerifyAll();
});

highlightStaticCodeBlocks();
loadPreset(WAT_PRESETS[0].id);
