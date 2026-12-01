import test from "node:test";
import assert from "node:assert/strict";
import { WAT_SOURCE, buildStreamCoreWasm } from "../src/wasm-core.ts";

test("WAT_SOURCE documents exported linear memory and both functions", () => {
  assert.match(WAT_SOURCE, /\(memory \(export "memory"\)/);
  assert.match(WAT_SOURCE, /\(func \(export "analyze_utf8"\)/);
  assert.match(WAT_SOURCE, /\(func \(export "diff_prefix"\)/);
});

test("compiled .wasm validates under WebAssembly.instantiate and computes metrics accurately", async () => {
  const wasmBytes = buildStreamCoreWasm();
  assert.ok(wasmBytes.byteLength < 512, `Expected compact wasm binary < 512B, got ${wasmBytes.byteLength}`);

  const { instance } = await WebAssembly.instantiate(wasmBytes);
  const { memory, analyze_utf8, diff_prefix } = instance.exports;

  const sample = "# Heading One\nalpha beta gamma\n# Second\ndelta";
  const encoded = new TextEncoder().encode(sample);
  const mem = new Uint8Array(memory.buffer);
  mem.set(encoded, 256);

  const wordReturn = analyze_utf8(256, encoded.length);
  const metrics = new Int32Array(memory.buffer, 0, 5);

  assert.equal(wordReturn, 9);
  assert.equal(metrics[0], encoded.length);
  assert.equal(metrics[1], 9); // words ('#', Heading, One, alpha, beta, gamma, '#', Second, delta)
  assert.equal(metrics[2], 4); // lines
  assert.equal(metrics[3], 2); // '#' headings
  assert.notEqual(metrics[4], 0); // non-zero fnv1a hash

  // Identical buffers -> -1
  const bufA = new TextEncoder().encode("https://aifoc.us/wat");
  const bufB = new TextEncoder().encode("https://aifoc.us/web");
  mem.set(bufA, 1024);
  mem.set(bufA, 1536);
  assert.equal(diff_prefix(1024, bufA.length, 1536, bufA.length), -1);

  // Differ at index 18 ('a' vs 'e' in wat vs web)
  mem.set(bufB, 1536);
  assert.equal(diff_prefix(1024, bufA.length, 1536, bufB.length), 18);

  // Prefix length mismatch -> min length
  const shortBuf = new TextEncoder().encode("https://");
  mem.set(shortBuf, 1536);
  assert.equal(diff_prefix(1024, bufA.length, 1536, shortBuf.length), shortBuf.length);
});
