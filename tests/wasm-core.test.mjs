import test from 'node:test';
import assert from 'node:assert/strict';
import { compileWat, WatCompileError } from '../public/lib/wat-compiler.js';
import {
  compareDomTraces,
  createFastJsRaceRunner,
  DOM_BATCHED_COMMAND_BUFFER_WAT,
  estimateMetrics,
  generateWatFromSpec,
  injectDomOnlyBug,
  injectSemanticBug,
  runJsReference,
  WAT_PRESETS,
} from '../public/lib/wat-presets.js';

async function runPresetVector(preset, input) {
  const { wasm } = compileWat(preset.wat);
  const domCalls = [];
  const { instance } = await WebAssembly.instantiate(wasm, {
    dom: {
      paint_bar(idx, h, band) {
        domCalls.push({ idx, h, band });
      },
    },
  });
  const exports = instance.exports;

  if (preset.id === 'utf8-hash') {
    const bytes = new TextEncoder().encode(String(input));
    new Uint8Array(exports.memory.buffer, 0, bytes.length).set(bytes);
    return exports.fnv1a_32(0, bytes.length);
  }
  if (preset.id === 'dot-product') {
    const len = Number(input);
    const viewA = new Float64Array(exports.memory.buffer, 0, len);
    const viewB = new Float64Array(exports.memory.buffer, len * 8, len);
    for (let i = 0; i < len; i++) {
      viewA[i] = ((i % 13) + 1) * 0.25;
      viewB[i] = ((i % 7) + 1) * 0.5;
    }
    return exports.dot_f64(0, len * 8, len);
  }
  if (preset.id === 'dom-bridge') {
    const out = exports.render_bars(Number(input), 7);
    assert.equal(domCalls.length, Number(input), 'dom.paint_bar must run once per bar');
    return out;
  }
  return exports[preset.exportName](Number(input));
}

test('compiles and validates equivalence for all 4 curated WAT presets', async () => {
  for (const preset of WAT_PRESETS) {
    const compiled = compileWat(preset.wat);
    assert.equal(compiled.wasm[0], 0x00);
    assert.equal(compiled.wasm[1], 0x61);
    assert.equal(compiled.wasm[2], 0x73);
    assert.equal(compiled.wasm[3], 0x6d);
    assert.ok(compiled.sections.length >= 4, `${preset.id} should emit structured sections`);

    for (const input of preset.testInputs) {
      const wasmVal = await runPresetVector(preset, input);
      const jsVal = runJsReference(preset.id, input, { seed: 7 });
      if (typeof jsVal === 'number' && !Number.isInteger(jsVal)) {
        assert.ok(
          Math.abs(wasmVal - jsVal) < 1e-6,
          `${preset.id}(${input}): expected ${jsVal}, got ${wasmVal}`
        );
      } else {
        assert.equal(wasmVal, jsVal, `${preset.id}(${input}) mismatch`);
      }
    }
  }
});

test('synthesizes, compiles, and verifies all 4 Spec-to-WAT algorithms', async () => {
  const configs = [
    { algorithm: 'sum-squares', factor: 11, modulo: 131 },
    { algorithm: 'xor-checksum', factor: 9, modulo: 73 },
    { algorithm: 'threshold-count', factor: 13, modulo: 89 },
    { algorithm: 'collatz-steps', factor: 7, modulo: 97 },
  ];

  for (const cfg of configs) {
    const synth = generateWatFromSpec(cfg);
    const { wasm } = compileWat(synth.wat);
    const { instance } = await WebAssembly.instantiate(wasm);
    for (const input of synth.testInputs) {
      const wasmOut = instance.exports.evaluate(input);
      const jsOut = runJsReference(synth.id, input, cfg);
      assert.equal(wasmOut, jsOut, `${cfg.algorithm}(${input}) mismatch`);
    }
  }
});

test('supports flat instruction syntax and active data segments', async () => {
  const flatWat = `(module
    (memory (export "memory") 1)
    (data (i32.const 16) "OK")
    (func (export "read_magic") (result i32)
      i32.const 16
      i32.load8_u
      i32.const 17
      i32.load8_u
      i32.add
    )
  )`;
  const { wasm } = compileWat(flatWat);
  const { instance } = await WebAssembly.instantiate(wasm);
  assert.equal(instance.exports.read_magic(), 79 + 75);
});

test('estimateMetrics reports positive byte and token counts', () => {
  const p = WAT_PRESETS[0];
  const m = estimateMetrics(p.wat, p.jsDisplay);
  assert.ok(m.watBytes > 100);
  assert.ok(m.watEstTokens > 20);
  assert.ok(m.jsBytes > 50);
  assert.ok(m.jsEstTokens > 10);
});

test('malformed WAT throws descriptive WatCompileError with source location', () => {
  assert.throws(
    () => compileWat('(module (func (export "bad") (result i32) (br $missing_lbl) (i32.const 1)))'),
    (err) => err instanceof WatCompileError && /Unknown branch label/.test(err.message) && err.line === 1
  );

  assert.throws(
    () => compileWat('(module (func (i32.const 1)'),
    (err) => err instanceof WatCompileError && /Unclosed/.test(err.message)
  );
});

test('injectSemanticBug produces valid .wasm that diverges from the JS oracle (fail-closed gate)', async () => {
  for (const preset of WAT_PRESETS) {
    const mutatedWat = injectSemanticBug(preset.wat);
    assert.notEqual(mutatedWat, preset.wat, `${preset.id} WAT should be mutated`);
    const mutatedPreset = { ...preset, wat: mutatedWat };
    let mismatches = 0;
    for (const input of preset.testInputs) {
      const wasmVal = await runPresetVector(mutatedPreset, input);
      const jsVal = runJsReference(preset.id, input, { seed: 7 });
      const match =
        typeof jsVal === 'number' && !Number.isInteger(jsVal)
          ? Math.abs(wasmVal - jsVal) < 1e-6
          : wasmVal === jsVal;
      if (!match) mismatches += 1;
    }
    assert.ok(mismatches > 0, `${preset.id} mutated WAT must fail equivalence gate`);
  }

  for (const algorithm of ['sum-squares', 'xor-checksum', 'threshold-count', 'collatz-steps']) {
    const cfg = { algorithm, factor: 7, modulo: 97 };
    const synth = generateWatFromSpec(cfg);
    const mutatedWat = injectSemanticBug(synth.wat);
    const { wasm } = compileWat(mutatedWat);
    const { instance } = await WebAssembly.instantiate(wasm);
    const mismatches = synth.testInputs.filter(
      (input) => instance.exports.evaluate(input) !== runJsReference(synth.id, input, cfg)
    ).length;
    assert.ok(mismatches > 0, `${algorithm} mutated WAT must fail equivalence gate`);
  }
});

test('supports (func (type $t)) parameter indexing without repeated (param ...)', async () => {
  const wat = `(module
    (type $binop (func (param $a i32) (param $b i32) (result i32)))
    (func (export "add_scaled") (type $binop)
      (local $tmp i32)
      (local.set $tmp (i32.mul (local.get 0) (i32.const 10)))
      (i32.add (local.get $tmp) (local.get 1))
    )
  )`;
  const { wasm } = compileWat(wat);
  const { instance } = await WebAssembly.instantiate(wasm);
  assert.equal(instance.exports.add_scaled(4, 2), 42);
  assert.equal(instance.exports.add_scaled(7, 5), 75);

  assert.throws(
    () =>
      compileWat(`(module
        (type $one (func (param i32) (result i32)))
        (func (export "bad") (type $one) (param i32 i32) (result i32)
          (i32.add (local.get 0) (local.get 1))
        )
      )`),
    (err) => err instanceof WatCompileError && /does not match referenced type/.test(err.message)
  );
});

test('validates flat end $label matches opened block label', async () => {
  const validFlat = `(module
    (func (export "ok") (param $n i32) (result i32)
      block $outer (result i32)
        local.get $n
        i32.const 1
        i32.add
      end $outer
    )
  )`;
  const { wasm } = compileWat(validFlat);
  const { instance } = await WebAssembly.instantiate(wasm);
  assert.equal(instance.exports.ok(41), 42);

  assert.throws(
    () =>
      compileWat(`(module
        (func (export "bad") (result i32)
          block $outer (result i32)
            i32.const 1
          end $wrong
        )
      )`),
    (err) => err instanceof WatCompileError && /Mismatched `end \$wrong`/.test(err.message)
  );
});

test('dom.paint_bar side-effect trace gate catches DOM-only bug even when scalar sum matches', async () => {
  const domPreset = WAT_PRESETS.find((p) => p.id === 'dom-bridge');
  assert.ok(domPreset);

  // Clean preset: both scalar sum and full (index, heightPx, band) trace match
  const cleanCompiled = compileWat(domPreset.wat);
  const wasmEvents = [];
  const { instance: cleanInst } = await WebAssembly.instantiate(cleanCompiled.wasm, {
    dom: {
      paint_bar(index, heightPx, band) {
        wasmEvents.push({ index, heightPx, band });
      },
    },
  });
  const jsEvents = [];
  const jsSum = runJsReference('dom-bridge', 12, {
    seed: 7,
    paintBar(index, heightPx, band) {
      jsEvents.push({ index, heightPx, band });
    },
  });
  const wasmSum = cleanInst.exports.render_bars(12, 7);
  assert.equal(wasmSum, jsSum);
  assert.equal(compareDomTraces(jsEvents, wasmEvents).matched, true);

  // DOM-only bug: scalar sum stays equal, but paint_bar heightPx diverges
  const domBugWat = injectDomOnlyBug(domPreset.wat);
  const bugCompiled = compileWat(domBugWat);
  const bugEvents = [];
  const { instance: bugInst } = await WebAssembly.instantiate(bugCompiled.wasm, {
    dom: {
      paint_bar(index, heightPx, band) {
        bugEvents.push({ index, heightPx, band });
      },
    },
  });
  const bugSum = bugInst.exports.render_bars(12, 7);
  assert.equal(bugSum, jsSum, 'DOM-only bug should preserve scalar return sum');
  const traceResult = compareDomTraces(jsEvents, bugEvents);
  assert.equal(traceResult.matched, false, 'Side-effect trace gate must reject DOM-only bug');
  assert.match(traceResult.firstMismatch || '', /call #0/);
});

test('batched linear-memory command buffer WAT emits identical bar commands and sum', async () => {
  const compiled = compileWat(DOM_BATCHED_COMMAND_BUFFER_WAT);
  const { instance } = await WebAssembly.instantiate(compiled.wasm);
  const count = 24;
  const sum = instance.exports.render_bars_batched(count, 7, 0);
  const view = new Int32Array(instance.exports.memory.buffer, 0, count * 3);
  const batchedEvents = [];
  for (let i = 0; i < count; i++) {
    batchedEvents.push({
      index: view[i * 3],
      heightPx: view[i * 3 + 1],
      band: view[i * 3 + 2],
    });
  }
  const jsEvents = [];
  const jsSum = runJsReference('dom-bridge', count, {
    seed: 7,
    paintBar(index, heightPx, band) {
      jsEvents.push({ index, heightPx, band });
    },
  });
  assert.equal(sum, jsSum);
  assert.equal(compareDomTraces(jsEvents, batchedEvents).matched, true);
});

test('estimateMetrics strips JS comments and injectSemanticBug handles flat syntax', () => {
  const withoutComment = estimateMetrics('(module\n)', 'export function f() { return 1; }');
  const withComment = estimateMetrics(
    '(module ;; comment words here\n)',
    'export function f() { // comment words here\n return 1; }'
  );
  assert.equal(withoutComment.watEstTokens, withComment.watEstTokens);
  assert.equal(withoutComment.jsEstTokens, withComment.jsEstTokens);

  const flat = '(module (func (export "f") (result i32) i32.const 10))';
  const mutated = injectSemanticBug(flat);
  assert.notEqual(mutated, flat);
  assert.ok(mutated.includes('i32.const 11'));

  const fastPrimes = createFastJsRaceRunner('primes');
  assert.equal(fastPrimes(100), runJsReference('primes', 100));
});
