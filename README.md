# zero-js-wat-web — Live `.wat`-to-`.wasm` Compiler & Equivalence Gate

Companion workbench for **[WAT the heck?](https://aifoc.us/wat-the-heck/)**.

## What This Lab Tests

1. **On-the-Fly Spec & Raw `.wat` Compilation:** Synthesize parameterized WebAssembly Text (`.wat`) from a narrow specification (`sum-squares`, `xor-checksum`, `threshold-count`, `collatz-steps`) or edit raw S-expressions directly, compiling in real time via a zero-dependency compiler (`public/lib/wat-compiler.js`) in both the browser and a Cloudflare Worker (`POST /api/compile-wat`).
2. **Automated Equivalence Gate (`Wasm(x) === JS(x)`):** Test whether an automated oracle can verify generated `.wat` reliably even when humans do not read raw stack-machine code line by line.
3. **Cold vs. Warm JS-vs-Wasm Performance:** Measure first-call compile+instantiate latency alongside warm steady-state execution against JS JIT across scalar arithmetic, UTF-8 linear memory hashing, and `f64` vector math.
4. **Explicit Host-Import DOM Boundary:** Run `(import "dom" "paint_bar")` from compiled Wasm to observe how WebAssembly manipulates the page only through explicit host capability tables.

## API & Endpoints

- `GET /` — Interactive compiler, equivalence gate, JS/Wasm race, and section hex inspector
- `POST /api/compile-wat` — Compiles JSON `{ "wat": "(module ...)" }` on the Cloudflare Worker and returns binary metadata + base64 `.wasm`
- `GET /wasm/preset/<id>.wasm` — Live-compiled `application/wasm` endpoint (`primes`, `utf8-hash`, `dom-bridge`, `dot-product`)
- `GET /wasm/preset/<id>.wat` — Plaintext `.wat` source for any preset

## Development

```bash
npm run check   # TypeScript check, Node equivalence test suite, Wrangler dry-run
npm run deploy  # Deploy to Cloudflare Workers
```
