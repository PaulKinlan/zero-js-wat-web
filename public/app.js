const enc = new TextEncoder();
const STREAM_PTR = 256; // 0x0100
const DIFF_A_PTR = 1024; // 0x0400
const DIFF_B_PTR = 1536; // 0x0600

let wasmExports = null;
let streamTimer = null;

// Conditional Invoker Commands fallback only when browser lacks native commandForElement support.
if (!("commandForElement" in HTMLButtonElement.prototype)) {
  document.getElementById("btn-anchor-popover").addEventListener("click", () => {
    document.getElementById("budget-popover").togglePopover();
  });
  document.getElementById("btn-open-modal").addEventListener("click", () => {
    document.getElementById("wat-modal").showModal();
  });
  document.getElementById("btn-close-modal").addEventListener("click", () => {
    document.getElementById("wat-modal").close();
  });
}

function formatHexSlice(u8, start, len) {
  const lines = [];
  for (let off = start; off < start + len; off += 16) {
    const slice = u8.subarray(off, off + 16);
    const hex = Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join(" ");
    const ascii = Array.from(slice, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("");
    lines.push(`0x${off.toString(16).padStart(4, "0")}: ${hex.padEnd(47, " ")} | ${ascii}`);
  }
  return lines.join("\n");
}

function runWasmEvaluation() {
  if (!wasmExports) return;
  const mem = new Uint8Array(wasmExports.memory.buffer);
  const view = new Int32Array(wasmExports.memory.buffer, 0, 5);
  const textBytes = enc.encode(document.getElementById("stream-input").value).subarray(0, 700);
  mem.fill(0, STREAM_PTR, STREAM_PTR + 700);
  mem.set(textBytes, STREAM_PTR);

  wasmExports.analyze_utf8(STREAM_PTR, textBytes.length);

  document.getElementById("m-bytes").textContent = String(view[0]);
  document.getElementById("m-words").textContent = String(view[1]);
  document.getElementById("m-lines").textContent = `${view[2]} / ${view[3]}`;
  document.getElementById("m-hash").textContent = `0x${(view[4] >>> 0).toString(16).padStart(8, "0")}`;

  document.getElementById("mem-hex-pre").textContent =
    "// Metrics written by analyze_utf8() at 0x0000..0x0013 (little-endian i32):\n" +
    formatHexSlice(mem, 0, 32) +
    "\n\n// UTF-8 token bytes written into buffer at 0x0100:\n" +
    formatHexSlice(mem, STREAM_PTR, 64);

  runPrefixDiff();
}

function runPrefixDiff() {
  if (!wasmExports) return;
  const mem = new Uint8Array(wasmExports.memory.buffer);
  const aBytes = enc.encode(document.getElementById("diff-a").value).subarray(0, 480);
  const bBytes = enc.encode(document.getElementById("diff-b").value).subarray(0, 480);
  mem.set(aBytes, DIFF_A_PTR);
  mem.set(bBytes, DIFF_B_PTR);
  const idx = wasmExports.diff_prefix(DIFF_A_PTR, aBytes.length, DIFF_B_PTR, bBytes.length);
  const el = document.getElementById("diff-result");
  el.textContent = idx === -1
    ? "diff_prefix() -> -1 (identical UTF-8 prefixes)"
    : `diff_prefix() -> byte index ${idx}`;
  el.className = `badge ${idx === -1 ? "badge-ok" : "badge-warn"}`;
}

document.getElementById("stream-input").addEventListener("input", runWasmEvaluation);
document.getElementById("diff-a").addEventListener("input", runPrefixDiff);
document.getElementById("diff-b").addEventListener("input", runPrefixDiff);

document.getElementById("btn-stream").addEventListener("click", () => {
  if (streamTimer) clearInterval(streamTimer);
  const sample =
    "# Streaming Without Client Frameworks\n" +
    "Native HTML Declarative Shadow DOM isolates component styling at parse time.\n" +
    "Invoker Commands (commandfor) wire Popover and Dialog states with zero event glue.\n" +
    "# Hash & Linear Diffs\n" +
    "A compact Wasm binary computes FNV-1a checksums and UTF-8 token diffs in-place.";
  const tokens = sample.split(" ");
  const box = document.getElementById("stream-input");
  box.value = "";
  let i = 0;
  streamTimer = setInterval(() => {
    box.value += (i === 0 ? "" : " ") + tokens[i];
    runWasmEvaluation();
    i += 1;
    if (i >= tokens.length) {
      clearInterval(streamTimer);
      streamTimer = null;
    }
  }, 55);
});

async function boot() {
  const res = await fetch("/wasm/stream-core.wasm");
  const bytes = new Uint8Array(await res.arrayBuffer());
  const { instance } = await WebAssembly.instantiate(bytes);
  wasmExports = instance.exports;

  const glueRes = await fetch("/app.js");
  const glueLen = (await glueRes.text()).length;
  document.getElementById("popover-budget-text").textContent =
    `Wasm: ${bytes.byteLength} B | Thin JS Bridge: ${glueLen} B`;
  document.getElementById("budget-pre").textContent = [
    `stream-core.wasm        : ${bytes.byteLength} bytes`,
    `app.js (thin bridge)    : ${glueLen} bytes`,
    `Declarative Shadow DOM  : 0 bytes runtime`,
    `Popover + Dialog + CSS  : 0 bytes runtime`,
    `Typical React SPA base  : ~140,000 bytes minified`,
  ].join("\n");

  runWasmEvaluation();
}

boot();
