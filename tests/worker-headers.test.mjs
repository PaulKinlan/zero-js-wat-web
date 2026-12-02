import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

function makeEnv() {
  return {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        const rel = url.pathname.replace(/^\/+/, '');
        const full = path.join(root, 'public', rel);
        if (!fs.existsSync(full)) {
          return new Response('Not found', { status: 404 });
        }
        const body = fs.readFileSync(full);
        const contentType = rel.endsWith('.css')
          ? 'text/css; charset=utf-8'
          : rel.endsWith('.js')
            ? 'application/javascript; charset=utf-8'
            : 'application/octet-stream';
        return new Response(body, { status: 200, headers: { 'Content-Type': contentType } });
      },
    },
  };
}

describe('Worker security, caching headers, and endpoints', () => {
  it('serves GET / with no-cache, iframe-safe CSP frame-ancestors, no X-Frame-Options, and clean top-to-bottom flow', async () => {
    const res = await worker.fetch(new Request('https://zero-js-wat-web.example/'), makeEnv());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'no-cache');
    assert.equal(res.headers.get('X-Frame-Options'), null);
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');

    const csp = res.headers.get('Content-Security-Policy') || '';
    assert.ok(
      csp.includes("frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*"),
      `Unexpected frame-ancestors CSP: ${csp}`
    );
    assert.ok(csp.includes("script-src 'self' 'wasm-unsafe-eval'"));
    assert.equal(csp.includes("'unsafe-inline'"), false, 'CSP must not allow unsafe-inline');

    const html = await res.text();
    // No inline <script> blocks, inline on*= attributes, Shadow DOM style blocks, or <svg><text> diagrams
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, 'Inline <script> is forbidden');
    assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'Inline on*= attribute is forbidden');
    assert.equal(html.includes('shadowrootmode'), false, 'Declarative Shadow DOM style wrapper should be removed');
    assert.equal(/<svg[\s\S]*?<text\b/i.test(html), false, 'Static <svg><text> diagrams are forbidden');
    assert.ok(html.includes('class="diagram-card"'), 'Responsive HTML/CSS diagram card must be present');

    // Every target="_blank" link must include rel="noopener noreferrer"
    const blankLinks = html.match(/<a\b[^>]*target="_blank"[^>]*>/gi) || [];
    assert.ok(blankLinks.length > 0);
    for (const tag of blankLinks) {
      assert.ok(/rel="[^"]*noopener[^"]*noreferrer[^"]*"/i.test(tag), `Missing rel="noopener noreferrer" on ${tag}`);
    }

    // Editorial flow: live interactive demo precedes developer setup code section
    const demoIdx = html.indexOf('id="live-demo"');
    const devIdx = html.indexOf('id="developer-code"');
    assert.ok(demoIdx > 0 && devIdx > 0 && demoIdx < devIdx, 'Interactive demo must precede #developer-code');
  });

  it('sets Cache-Control: no-cache and security headers on static assets (/styles.css, /app.js, /lib/*.js)', async () => {
    const env = makeEnv();
    for (const assetPath of [
      '/styles.css',
      '/app.js',
      '/lib/syntax-highlight.js',
      '/lib/wat-compiler.js',
      '/lib/wat-presets.js',
    ]) {
      const res = await worker.fetch(new Request(`https://zero-js-wat-web.example${assetPath}`), env);
      assert.equal(res.status, 200, `${assetPath} should return 200`);
      assert.equal(res.headers.get('Cache-Control'), 'no-cache', `${assetPath} must set Cache-Control: no-cache`);
      assert.equal(res.headers.get('X-Frame-Options'), null);
      assert.ok((res.headers.get('Content-Security-Policy') || '').includes('frame-ancestors'));
    }
  });

  it('configures wrangler.jsonc run_worker_first for HTML, CSS, JS, lib, API, and wasm routes', () => {
    const wrangler = JSON.parse(fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8'));
    const routes = wrangler.assets?.run_worker_first || [];
    for (const required of ['/', '/index.html', '/styles.css', '/app.js', '/lib/*', '/api/*', '/wasm/*']) {
      assert.ok(routes.includes(required), `wrangler.jsonc run_worker_first must include ${required}`);
    }
  });

  it('compiles WAT via POST /api/compile-wat and serves live .wasm via /wasm/preset/primes.wasm', async () => {
    const env = makeEnv();
    const compileRes = await worker.fetch(
      new Request('https://zero-js-wat-web.example/api/compile-wat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wat: '(module (func (export "answer") (result i32) (i32.const 42)))' }),
      }),
      env
    );
    assert.equal(compileRes.status, 200);
    const body = await compileRes.json();
    assert.equal(body.ok, true);
    assert.ok(body.byteLength > 8);
    assert.equal(typeof body.wasmBase64, 'string');

    const badRes = await worker.fetch(
      new Request('https://zero-js-wat-web.example/api/compile-wat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wat: '(module (func (br $nope)))' }),
      }),
      env
    );
    assert.equal(badRes.status, 400);
    const badBody = await badRes.json();
    assert.equal(badBody.ok, false);

    const wasmRes = await worker.fetch(
      new Request('https://zero-js-wat-web.example/wasm/preset/primes.wasm'),
      env
    );
    assert.equal(wasmRes.status, 200);
    assert.equal(wasmRes.headers.get('Content-Type'), 'application/wasm');
    assert.equal(wasmRes.headers.get('Cache-Control'), 'no-cache');
    const bytes = new Uint8Array(await wasmRes.arrayBuffer());
    assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x00, 0x61, 0x73, 0x6d]);
  });

  it('handles malformed JSON (400), empty wat (400), oversized payload (413), .wat preset (200), and unknown preset (404)', async () => {
    const env = makeEnv();

    const badJson = await worker.fetch(
      new Request('https://zero-js-wat-web.example/api/compile-wat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{not-json',
      }),
      env
    );
    assert.equal(badJson.status, 400);

    const emptyWat = await worker.fetch(
      new Request('https://zero-js-wat-web.example/api/compile-wat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wat: '   ' }),
      }),
      env
    );
    assert.equal(emptyWat.status, 400);

    const tooBig = await worker.fetch(
      new Request('https://zero-js-wat-web.example/api/compile-wat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wat: `(module ${' '.repeat(33 * 1024)})` }),
      }),
      env
    );
    assert.equal(tooBig.status, 413);

    const watTextRes = await worker.fetch(
      new Request('https://zero-js-wat-web.example/wasm/preset/primes.wat'),
      env
    );
    assert.equal(watTextRes.status, 200);
    assert.match(watTextRes.headers.get('Content-Type') || '', /text\/plain/);

    const missingPreset = await worker.fetch(
      new Request('https://zero-js-wat-web.example/wasm/preset/nonexistent.wasm'),
      env
    );
    assert.equal(missingPreset.status, 404);

    const favRes = await worker.fetch(new Request('https://zero-js-wat-web.example/favicon.svg'), env);
    assert.equal(favRes.status, 200);
    assert.equal(favRes.headers.get('X-Frame-Options'), null);
  });
});
