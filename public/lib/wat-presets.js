/**
 * Presets, JS equivalence oracles, side-effect trace comparators, batched
 * linear-memory command buffer WAT, and parameterized Spec-to-WAT templates
 * answering the core questions raised in "WAT the heck?" (aifoc.us/wat-the-heck).
 */

export const DOM_BATCHED_COMMAND_BUFFER_WAT = `(module
  ;; Batched linear-memory command buffer: writes [index, heightPx, band] i32 triples
  ;; into linear memory (12 bytes per bar) so JS crosses the boundary once per frame.
  (memory (export "memory") 1)

  (func (export "render_bars_batched") (param $count i32) (param $seed i32) (param $base_ptr i32) (result i32)
    (local $i i32)
    (local $h i32)
    (local $sum i32)
    (local $offset i32)
    (local.set $i (i32.const 0))
    (local.set $sum (i32.const 0))
    (block $done
      (loop $step
        (br_if $done (i32.ge_s (local.get $i) (local.get $count)))
        (local.set $h
          (i32.add
            (i32.const 16)
            (i32.rem_u
              (i32.add
                (i32.mul (local.get $i) (i32.const 29))
                (i32.mul (local.get $seed) (i32.const 17))
              )
              (i32.const 84)
            )
          )
        )
        (local.set $offset (i32.add (local.get $base_ptr) (i32.mul (local.get $i) (i32.const 12))))
        (i32.store (local.get $offset) (local.get $i))
        (i32.store offset=4 (local.get $offset) (local.get $h))
        (i32.store offset=8 (local.get $offset) (i32.rem_u (local.get $i) (i32.const 3)))
        (local.set $sum (i32.add (local.get $sum) (local.get $h)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $step)
      )
    )
    (local.get $sum)
  )
)`;

export const WAT_PRESETS = [
  {
    id: 'primes',
    title: 'Prime Counter (Trial Division)',
    question: 'Does cold WAT compilation + execution still outrun JS JIT for pure arithmetic loops?',
    summary:
      'Compiles a trial-division prime counter `count_primes(limit)` directly from .wat text, verifies outputs against JS on 6 inputs, and measures Cold vs. Warm execution latency.',
    exportName: 'count_primes',
    kind: 'scalar-i32',
    testInputs: [0, 1, 2, 10, 100, 1000],
    raceInput: 25000,
    raceIterations: 8,
    wat: `(module
  ;; Trial-division prime counter generated in raw WAT
  (func $is_prime (param $n i32) (result i32)
    (local $d i32)
    (if (i32.lt_s (local.get $n) (i32.const 2))
      (then (return (i32.const 0)))
    )
    (if (i32.eq (local.get $n) (i32.const 2))
      (then (return (i32.const 1)))
    )
    (if (i32.eqz (i32.and (local.get $n) (i32.const 1)))
      (then (return (i32.const 0)))
    )
    (local.set $d (i32.const 3))
    (block $done
      (loop $check
        (br_if $done (i32.gt_s (i32.mul (local.get $d) (local.get $d)) (local.get $n)))
        (if (i32.eqz (i32.rem_s (local.get $n) (local.get $d)))
          (then (return (i32.const 0)))
        )
        (local.set $d (i32.add (local.get $d) (i32.const 2)))
        (br $check)
      )
    )
    (i32.const 1)
  )

  (func (export "count_primes") (param $limit i32) (result i32)
    (local $i i32)
    (local $count i32)
    (local.set $i (i32.const 2))
    (local.set $count (i32.const 0))
    (block $break
      (loop $iter
        (br_if $break (i32.gt_s (local.get $i) (local.get $limit)))
        (if (call $is_prime (local.get $i))
          (then
            (local.set $count (i32.add (local.get $count) (i32.const 1)))
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $iter)
      )
    )
    (local.get $count)
  )
)`,
    jsDisplay: `function isPrime(n) {
  if (n < 2) return false;
  if (n === 2) return true;
  if ((n & 1) === 0) return false;
  for (let d = 3; d * d <= n; d += 2) {
    if (n % d === 0) return false;
  }
  return true;
}

export function count_primes(limit) {
  let count = 0;
  for (let i = 2; i <= limit; i++) {
    if (isPrime(i)) count++;
  }
  return count;
}`,
  },
  {
    id: 'utf8-hash',
    title: 'UTF-8 Linear Memory FNV-1a',
    question: 'How does JS pass raw text across Linear Memory into generated WAT without shipping a string decoder in Wasm?',
    summary:
      'Exports 1 page of Linear Memory, writes UTF-8 bytes from the host into offset 0, and compiles an FNV-1a 32-bit hash loop reading byte-by-byte via `i32.load8_u`.',
    exportName: 'fnv1a_32',
    kind: 'memory-bytes',
    testInputs: ['', 'wat', 'hello world', 'WebAssembly Text Format', 'https://aifoc.us/wat-the-heck/', '0123456789abcdef'],
    raceInput: 8192,
    raceIterations: 400,
    wat: `(module
  (memory (export "memory") 1)

  ;; Signed-equivalent 32-bit FNV-1a over linear memory [ptr, ptr + len)
  (func (export "fnv1a_32") (param $ptr i32) (param $len i32) (result i32)
    (local $hash i32)
    (local $end i32)
    (local $byte i32)
    ;; FNV offset basis 2166136261 (0x811c9dc5)
    (local.set $hash (i32.const -2128831035))
    (local.set $end (i32.add (local.get $ptr) (local.get $len)))
    (block $done
      (loop $next
        (br_if $done (i32.ge_s (local.get $ptr) (local.get $end)))
        (local.set $byte (i32.load8_u (local.get $ptr)))
        (local.set $hash (i32.xor (local.get $hash) (local.get $byte)))
        ;; FNV prime 16777619 (0x01000193)
        (local.set $hash (i32.mul (local.get $hash) (i32.const 16777619)))
        (local.set $ptr (i32.add (local.get $ptr) (i32.const 1)))
        (br $next)
      )
    )
    (local.get $hash)
  )
)`,
    jsDisplay: `export function fnv1a_32(bytes) {
  let hash = -2128831035; // 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619);
  }
  return hash | 0;
}`,
  },
  {
    id: 'dom-bridge',
    title: 'DOM Host-Import Boundary',
    question: 'Why does "zero-JS Wasm" still need a thin JS import table to update the page?',
    summary:
      'Wasm instructions have no access to DOM nodes. Here the compiled WAT imports `(import "dom" "paint_bar")` to stream bar heights back to the host DOM while accumulating a verifiable checksum.',
    exportName: 'render_bars',
    kind: 'dom-import',
    testInputs: [1, 4, 8, 12, 16, 24],
    raceInput: 24,
    raceIterations: 200,
    wat: `(module
  ;; Explicit host capability import: Wasm cannot call DOM APIs directly
  (import "dom" "paint_bar" (func $paint_bar (param i32 i32 i32)))

  (func (export "render_bars") (param $count i32) (param $seed i32) (result i32)
    (local $i i32)
    (local $h i32)
    (local $sum i32)
    (local.set $i (i32.const 0))
    (local.set $sum (i32.const 0))
    (block $done
      (loop $step
        (br_if $done (i32.ge_s (local.get $i) (local.get $count)))
        (local.set $h
          (i32.add
            (i32.const 16)
            (i32.rem_u
              (i32.add
                (i32.mul (local.get $i) (i32.const 29))
                (i32.mul (local.get $seed) (i32.const 17))
              )
              (i32.const 84)
            )
          )
        )
        (call $paint_bar
          (local.get $i)
          (local.get $h)
          (i32.rem_u (local.get $i) (i32.const 3))
        )
        (local.set $sum (i32.add (local.get $sum) (local.get $h)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $step)
      )
    )
    (local.get $sum)
  )
)`,
    jsDisplay: `export function render_bars(count, seed, paintBar) {
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const h = 16 + (((i * 29 + seed * 17) >>> 0) % 84);
    if (paintBar) paintBar(i, h, i % 3);
    sum = (sum + h) | 0;
  }
  return sum;
}`,
  },
  {
    id: 'dot-product',
    title: 'IEEE-754 Vector Dot Product',
    question: 'Do compiled f64 numeric loops from raw WAT match JS Float64Array precision bit-for-bit?',
    summary:
      'Loads paired `f64` arrays from Linear Memory using stride shifting (`i << 3`) and computes their inner product without intermediate JS object allocation.',
    exportName: 'dot_f64',
    kind: 'memory-f64',
    testInputs: [1, 4, 8, 16, 64, 256],
    raceInput: 4096,
    raceIterations: 500,
    wat: `(module
  (memory (export "memory") 4)

  ;; Dot product of two f64 vectors in linear memory
  (func (export "dot_f64") (param $ptr_a i32) (param $ptr_b i32) (param $len i32) (result f64)
    (local $i i32)
    (local $offset i32)
    (local $acc f64)
    (local.set $i (i32.const 0))
    (local.set $acc (f64.const 0.0))
    (block $done
      (loop $step
        (br_if $done (i32.ge_s (local.get $i) (local.get $len)))
        (local.set $offset (i32.shl (local.get $i) (i32.const 3)))
        (local.set $acc
          (f64.add
            (local.get $acc)
            (f64.mul
              (f64.load (i32.add (local.get $ptr_a) (local.get $offset)))
              (f64.load (i32.add (local.get $ptr_b) (local.get $offset)))
            )
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $step)
      )
    )
    (local.get $acc)
  )
)`,
    jsDisplay: `export function dot_f64(vecA, vecB, len) {
  let acc = 0;
  for (let i = 0; i < len; i++) {
    acc += vecA[i] * vecB[i];
  }
  return acc;
}`,
  },
];

export function getPreset(id) {
  return WAT_PRESETS.find((p) => p.id === id);
}

export function generateWatFromSpec(rawConfig) {
  const algorithm = rawConfig?.algorithm || 'sum-squares';
  const factor = clampInt(rawConfig?.factor, 1, 97, 7);
  const modulo = clampInt(rawConfig?.modulo, 3, 499, 97);

  if (algorithm === 'sum-squares') {
    const wat = `(module
  ;; Synthesized on the fly for spec: sum-squares(factor=${factor}, modulo=${modulo})
  (func (export "evaluate") (param $n i32) (result i32)
    (local $i i32)
    (local $term i32)
    (local $acc i32)
    (local.set $i (i32.const 1))
    (local.set $acc (i32.const 0))
    (block $done
      (loop $step
        (br_if $done (i32.gt_s (local.get $i) (local.get $n)))
        (local.set $term
          (i32.rem_s (i32.mul (local.get $i) (i32.const ${factor})) (i32.const ${modulo}))
        )
        (local.set $acc
          (i32.add (local.get $acc) (i32.mul (local.get $term) (local.get $term)))
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $step)
      )
    )
    (local.get $acc)
  )
)`;
    const jsDisplay = `export function evaluate(n) {
  let acc = 0;
  for (let i = 1; i <= n; i++) {
    const term = (i * ${factor}) % ${modulo};
    acc = (acc + term * term) | 0;
  }
  return acc;
}`;
    return {
      id: `synth-${algorithm}`,
      title: `Synthesized: Sum Squares (factor=${factor}, mod=${modulo})`,
      exportName: 'evaluate',
      wat,
      jsDisplay,
      testInputs: [0, 1, 5, 17, 64, 250],
      raceInput: 25000,
      raceIterations: 200,
      spec: { algorithm, factor, modulo },
    };
  }

  if (algorithm === 'xor-checksum') {
    const shift = (factor % 11) + 1;
    const wat = `(module
  ;; Synthesized on the fly for spec: xor-checksum(factor=${factor}, modulo=${modulo})
  (func (export "evaluate") (param $n i32) (result i32)
    (local $i i32)
    (local $h i32)
    (local.set $i (i32.const 1))
    (local.set $h (i32.const ${modulo}))
    (block $done
      (loop $step
        (br_if $done (i32.gt_s (local.get $i) (local.get $n)))
        (local.set $h (i32.xor (local.get $h) (i32.mul (local.get $i) (i32.const ${factor}))))
        (local.set $h (i32.xor (local.get $h) (i32.shl (local.get $h) (i32.const ${shift}))))
        (local.set $h (i32.add (local.get $h) (i32.const ${modulo})))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $step)
      )
    )
    (local.get $h)
  )
)`;
    const jsDisplay = `export function evaluate(n) {
  let h = ${modulo};
  for (let i = 1; i <= n; i++) {
    h ^= Math.imul(i, ${factor});
    h ^= h << ${shift};
    h = (h + ${modulo}) | 0;
  }
  return h;
}`;
    return {
      id: `synth-${algorithm}`,
      title: `Synthesized: XOR Checksum (factor=${factor}, mod=${modulo})`,
      exportName: 'evaluate',
      wat,
      jsDisplay,
      testInputs: [0, 1, 7, 31, 128, 512],
      raceInput: 50000,
      raceIterations: 200,
      spec: { algorithm, factor, modulo },
    };
  }

  if (algorithm === 'threshold-count') {
    const threshold = Math.floor(modulo / 2);
    const wat = `(module
  ;; Synthesized on the fly for spec: threshold-count(factor=${factor}, modulo=${modulo})
  (func (export "evaluate") (param $n i32) (result i32)
    (local $i i32)
    (local $hits i32)
    (local.set $i (i32.const 1))
    (local.set $hits (i32.const 0))
    (block $done
      (loop $step
        (br_if $done (i32.gt_s (local.get $i) (local.get $n)))
        (if
          (i32.lt_s
            (i32.rem_s (i32.mul (local.get $i) (i32.const ${factor})) (i32.const ${modulo}))
            (i32.const ${threshold})
          )
          (then (local.set $hits (i32.add (local.get $hits) (i32.const 1))))
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $step)
      )
    )
    (local.get $hits)
  )
)`;
    const jsDisplay = `export function evaluate(n) {
  let hits = 0;
  for (let i = 1; i <= n; i++) {
    if ((i * ${factor}) % ${modulo} < ${threshold}) hits++;
  }
  return hits;
}`;
    return {
      id: `synth-${algorithm}`,
      title: `Synthesized: Threshold Filter (factor=${factor}, mod=${modulo})`,
      exportName: 'evaluate',
      wat,
      jsDisplay,
      testInputs: [0, 1, 10, 42, 199, 500],
      raceInput: 30000,
      raceIterations: 150,
      spec: { algorithm, factor, modulo },
    };
  }

  // collatz-steps: bounded seed per index inside [1..modulo] for deterministic safety
  const wat = `(module
  ;; Synthesized on the fly for spec: collatz-steps(factor=${factor}, modulo=${modulo})
  (func (export "evaluate") (param $n i32) (result i32)
    (local $i i32)
    (local $x i32)
    (local $total i32)
    (local.set $i (i32.const 1))
    (local.set $total (i32.const 0))
    (block $outer_done
      (loop $outer
        (br_if $outer_done (i32.gt_s (local.get $i) (local.get $n)))
        (local.set $x
          (i32.add
            (i32.rem_s (i32.mul (local.get $i) (i32.const ${factor})) (i32.const ${modulo}))
            (i32.const 1)
          )
        )
        (block $collatz_done
          (loop $collatz
            (br_if $collatz_done (i32.le_s (local.get $x) (i32.const 1)))
            (if (i32.eqz (i32.and (local.get $x) (i32.const 1)))
              (then (local.set $x (i32.shr_s (local.get $x) (i32.const 1))))
              (else (local.set $x (i32.add (i32.mul (local.get $x) (i32.const 3)) (i32.const 1))))
            )
            (local.set $total (i32.add (local.get $total) (i32.const 1)))
            (br $collatz)
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $outer)
      )
    )
    (local.get $total)
  )
)`;
  const jsDisplay = `export function evaluate(n) {
  let total = 0;
  for (let i = 1; i <= n; i++) {
    let x = ((i * ${factor}) % ${modulo}) + 1;
    while (x > 1) {
      x = (x & 1) === 0 ? x >> 1 : x * 3 + 1;
      total++;
    }
  }
  return total;
}`;
  return {
    id: `synth-${algorithm}`,
    title: `Synthesized: Collatz Stopping Sum (factor=${factor}, mod=${modulo})`,
    exportName: 'evaluate',
    wat,
    jsDisplay,
    testInputs: [0, 1, 5, 16, 40, 100],
    raceInput: 500,
    raceIterations: 40,
    spec: { algorithm, factor, modulo },
  };
}

export function runJsReference(id, input, config = {}) {
  if (id === 'primes') {
    const limit = Number(input);
    let count = 0;
    for (let n = 2; n <= limit; n++) {
      if (n === 2) {
        count++;
        continue;
      }
      if ((n & 1) === 0) continue;
      let prime = true;
      for (let d = 3; d * d <= n; d += 2) {
        if (n % d === 0) {
          prime = false;
          break;
        }
      }
      if (prime) count++;
    }
    return count;
  }

  if (id === 'utf8-hash') {
    const bytes = input instanceof Uint8Array ? input : new TextEncoder().encode(String(input));
    let hash = -2128831035;
    for (let i = 0; i < bytes.length; i++) {
      hash ^= bytes[i];
      hash = Math.imul(hash, 16777619);
    }
    return hash | 0;
  }

  if (id === 'dom-bridge') {
    const count = Number(input);
    const seed = Number(config?.seed ?? 7);
    const paintBar = typeof config?.paintBar === 'function' ? config.paintBar : null;
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const h = 16 + (((i * 29 + seed * 17) >>> 0) % 84);
      if (paintBar) paintBar(i, h, i % 3);
      sum = (sum + h) | 0;
    }
    return sum;
  }

  if (id === 'dot-product') {
    const len = Number(input);
    let acc = 0;
    for (let i = 0; i < len; i++) {
      const a = ((i % 13) + 1) * 0.25;
      const b = ((i % 7) + 1) * 0.5;
      acc += a * b;
    }
    return acc;
  }

  const alg = id.startsWith('synth-') ? id.slice(6) : id;
  const factor = clampInt(config?.factor, 1, 97, 7);
  const modulo = clampInt(config?.modulo, 3, 499, 97);
  const n = Number(input);

  if (alg === 'sum-squares') {
    let acc = 0;
    for (let i = 1; i <= n; i++) {
      const term = (i * factor) % modulo;
      acc = (acc + term * term) | 0;
    }
    return acc;
  }

  if (alg === 'xor-checksum') {
    const shift = (factor % 11) + 1;
    let h = modulo;
    for (let i = 1; i <= n; i++) {
      h ^= Math.imul(i, factor);
      h ^= h << shift;
      h = (h + modulo) | 0;
    }
    return h | 0;
  }

  if (alg === 'threshold-count') {
    const threshold = Math.floor(modulo / 2);
    let hits = 0;
    for (let i = 1; i <= n; i++) {
      if ((i * factor) % modulo < threshold) hits++;
    }
    return hits;
  }

  if (alg === 'collatz-steps') {
    let total = 0;
    for (let i = 1; i <= n; i++) {
      let x = ((i * factor) % modulo) + 1;
      while (x > 1) {
        x = (x & 1) === 0 ? x >> 1 : x * 3 + 1;
        total++;
      }
    }
    return total;
  }

  throw new Error(`Unknown reference target: ${id}`);
}

export function compareDomTraces(expected, actual) {
  const expectedCount = expected.length;
  const actualCount = actual.length;
  const minLen = Math.min(expectedCount, actualCount);
  for (let i = 0; i < minLen; i++) {
    const e = expected[i];
    const a = actual[i];
    if (e.index !== a.index || e.heightPx !== a.heightPx || e.band !== a.band) {
      return {
        matched: false,
        expectedCount,
        actualCount,
        firstMismatch: `call #${i}: expected (${e.index}, ${e.heightPx}, ${e.band}), got (${a.index}, ${a.heightPx}, ${a.band})`,
      };
    }
  }
  if (expectedCount !== actualCount) {
    return {
      matched: false,
      expectedCount,
      actualCount,
      firstMismatch: `call count mismatch: expected ${expectedCount}, got ${actualCount}`,
    };
  }
  return {
    matched: true,
    expectedCount,
    actualCount,
    firstMismatch: null,
  };
}

export function createFastJsRaceRunner(id, config = {}) {
  if (id === 'primes') {
    return (limit) => {
      let count = 0;
      for (let n = 2; n <= limit; n++) {
        if (n === 2) {
          count++;
          continue;
        }
        if ((n & 1) === 0) continue;
        let prime = true;
        for (let d = 3; d * d <= n; d += 2) {
          if (n % d === 0) {
            prime = false;
            break;
          }
        }
        if (prime) count++;
      }
      return count;
    };
  }

  if (id === 'utf8-hash') {
    return (bytes) => {
      let hash = -2128831035;
      for (let i = 0; i < bytes.length; i++) {
        hash ^= bytes[i];
        hash = Math.imul(hash, 16777619);
      }
      return hash | 0;
    };
  }

  if (id === 'dom-bridge') {
    const seed = Number(config?.seed ?? 7);
    const paintBar = typeof config?.paintBar === 'function' ? config.paintBar : null;
    return (count) => {
      let sum = 0;
      for (let i = 0; i < count; i++) {
        const h = 16 + (((i * 29 + seed * 17) >>> 0) % 84);
        if (paintBar) paintBar(i, h, i % 3);
        sum = (sum + h) | 0;
      }
      return sum;
    };
  }

  const alg = id.startsWith('synth-') ? id.slice(6) : id;
  const factor = clampInt(config?.factor, 1, 97, 7);
  const modulo = clampInt(config?.modulo, 3, 499, 97);

  if (alg === 'sum-squares') {
    return (n) => {
      let acc = 0;
      for (let i = 1; i <= n; i++) {
        const term = (i * factor) % modulo;
        acc = (acc + term * term) | 0;
      }
      return acc;
    };
  }

  if (alg === 'xor-checksum') {
    const shift = (factor % 11) + 1;
    return (n) => {
      let h = modulo;
      for (let i = 1; i <= n; i++) {
        h ^= Math.imul(i, factor);
        h ^= h << shift;
        h = (h + modulo) | 0;
      }
      return h | 0;
    };
  }

  if (alg === 'threshold-count') {
    const threshold = Math.floor(modulo / 2);
    return (n) => {
      let hits = 0;
      for (let i = 1; i <= n; i++) {
        if ((i * factor) % modulo < threshold) hits++;
      }
      return hits;
    };
  }

  if (alg === 'collatz-steps') {
    return (n) => {
      let total = 0;
      for (let i = 1; i <= n; i++) {
        let x = ((i * factor) % modulo) + 1;
        while (x > 1) {
          x = (x & 1) === 0 ? x >> 1 : x * 3 + 1;
          total++;
        }
      }
      return total;
    };
  }

  throw new Error(`Unknown fast JS race target: ${id}`);
}

export function estimateMetrics(watSource, jsSource) {
  const watBytes = new TextEncoder().encode(watSource).length;
  const jsBytes = new TextEncoder().encode(jsSource).length;
  return {
    watBytes,
    watEstTokens: estimateTokenCount(watSource, 'wat'),
    jsBytes,
    jsEstTokens: estimateTokenCount(jsSource, 'js'),
  };
}

export function injectDomOnlyBug(watSource) {
  // Corrupt the heightPx argument passed to $paint_bar while keeping the returned $sum unchanged.
  const callRe = /(\(call\s+\$paint_bar\s*\n?\s*\(local\.get\s+\$i\)\s*\n?\s*)(\(local\.get\s+\$h\))/;
  if (callRe.test(watSource)) {
    return watSource.replace(callRe, '$1(i32.add $2 (i32.const 12))');
  }
  return injectSemanticBug(watSource);
}

export function injectSemanticBug(watSource) {
  if (watSource.includes('(f64.const 0.0)')) {
    return watSource.replace('(f64.const 0.0)', '(f64.const 1.0)');
  }
  if (watSource.includes('(i32.const 16777619)')) {
    return watSource.replace('(i32.const 16777619)', '(i32.const 16777620)');
  }
  if (watSource.includes('(i32.const 29)')) {
    return watSource.replace('(i32.const 29)', '(i32.const 31)');
  }
  const initAccRe = /\(local\.set \$(count|acc|hits|total|h) \(i32\.const (-?\d+)\)\)/;
  if (initAccRe.test(watSource)) {
    return watSource.replace(initAccRe, (_match, name, rawNum) => {
      const next = (Number.parseInt(rawNum, 10) || 0) + 1;
      return `(local.set $${name} (i32.const ${next}))`;
    });
  }
  if (/\(i32\.const (-?\d+)\)/.test(watSource)) {
    return watSource.replace(/\(i32\.const (-?\d+)\)/, (_match, rawNum) => {
      const next = (Number.parseInt(rawNum, 10) || 0) + 1;
      return `(i32.const ${next})`;
    });
  }
  return watSource.replace(/\bi32\.const\s+(-?\d+)/, (_match, rawNum) => {
    const next = (Number.parseInt(rawNum, 10) || 0) + 1;
    return `i32.const ${next}`;
  });
}

function estimateTokenCount(source, lang = 'wat') {
  let stripped = source;
  if (lang === 'wat') {
    stripped = stripped.replace(/;;.*$/gm, '');
  } else {
    stripped = stripped
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
  }
  const tokens = stripped.match(/[()$]+|[a-zA-Z_.$][a-zA-Z0-9_.$]*|-?\d+(?:\.\d+)?|[^\s]/g);
  return tokens ? tokens.length : 0;
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value ?? ''), 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
