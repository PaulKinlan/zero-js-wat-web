import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectLanguage,
  highlightElement,
  tokenizeCode,
} from '../public/lib/syntax-highlight.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

describe('CSP-safe syntax highlighter', () => {
  it('tokenizes WAT modules losslessly with expected token classes', () => {
    const sample = [
      ';; Line comment',
      '(module',
      '  (; block comment ;)',
      '  (import "dom" "paint_bar" (func $paint_bar (param i32 i32 i32)))',
      '  (func (export "demo") (param $n i32) (result f64)',
      '    (f64.load offset=8 align=3 (local.get $n))',
      '    (f64.const 1.5)',
      '    (f64.add)',
      '  )',
      ')',
    ].join('\n');

    assert.equal(detectLanguage(sample), 'wat');
    const tokens = tokenizeCode(sample, 'wat');
    assert.equal(tokens.map((t) => t.value).join(''), sample);

    const types = new Set(tokens.map((t) => t.type));
    assert.ok(types.has('cm'), 'Expected WAT comments highlighted');
    assert.ok(types.has('kw'), 'Expected WAT keywords highlighted');
    assert.ok(types.has('str'), 'Expected WAT strings highlighted');
    assert.ok(types.has('attr'), 'Expected WAT $identifiers highlighted');
    assert.ok(types.has('tag'), 'Expected WAT types highlighted');
    assert.ok(types.has('fn'), 'Expected WAT typed opcodes highlighted');
    assert.ok(types.has('hdr'), 'Expected WAT offset=/align= highlighted');
    assert.ok(types.has('num'), 'Expected WAT numbers highlighted');
  });

  it('tokenizes JS + HTML setup snippets losslessly without misparsing < comparisons', () => {
    const sample = [
      '<!-- Page HTML Setup -->',
      '<form class="synth-bar" id="synth-form">',
      '  <input id="spec-factor" name="factor" type="number" value="7" />',
      '</form>',
      '// Comparison stays plain',
      'const ok = i < count && count >= 3;',
      'const res = await fetch("/api/compile-wat", { method: "POST" });',
    ].join('\n');

    assert.equal(detectLanguage(sample), 'js');
    const tokens = tokenizeCode(sample, 'js');
    assert.equal(tokens.map((t) => t.value).join(''), sample);

    const types = new Set(tokens.map((t) => t.type));
    assert.ok(types.has('cm'));
    assert.ok(types.has('tag'));
    assert.ok(types.has('attr'));
    assert.ok(types.has('str'));
    assert.ok(types.has('kw'));
    assert.ok(types.has('num'));
    assert.ok(types.has('fn'));

    const countToken = tokens.find((t) => t.value.includes('count'));
    assert.equal(countToken?.type, 'plain');
  });

  it('tokenizes Worker JSON output losslessly with key, string, num, ok, and deny tokens', () => {
    const sample = JSON.stringify(
      {
        ok: true,
        failed: false,
        byteLength: 142,
        error: null,
        preset: 'primes',
      },
      null,
      2
    );

    assert.equal(detectLanguage(sample), 'json');
    const tokens = tokenizeCode(sample, 'json');
    assert.equal(tokens.map((t) => t.value).join(''), sample);

    assert.ok(tokens.some((t) => t.type === 'key' && t.value === '"ok"'));
    assert.ok(tokens.some((t) => t.type === 'ok' && t.value === 'true'));
    assert.ok(tokens.some((t) => t.type === 'deny' && t.value === 'false'));
    assert.ok(tokens.some((t) => t.type === 'num' && t.value === '142'));
    assert.ok(tokens.some((t) => t.type === 'kw' && t.value === 'null'));
    assert.ok(tokens.some((t) => t.type === 'str' && t.value === '"primes"'));
  });

  it('highlightElement builds DOM nodes purely via DocumentFragment without innerHTML', () => {
    const appended = [];
    const fakeDoc = {
      createDocumentFragment() {
        return {
          children: [],
          appendChild(node) {
            this.children.push(node);
            return node;
          },
        };
      },
      createTextNode(text) {
        return { nodeType: 3, textContent: text };
      },
      createElement(tag) {
        return { nodeType: 1, tagName: tag, className: '', textContent: '' };
      },
    };
    const fakeCodeEl = {
      textContent: '',
      dataset: { lang: 'wat' },
      ownerDocument: fakeDoc,
      replaceChildren(fragment) {
        appended.push(...fragment.children);
      },
    };

    const src = '(module (func (result i32) (i32.const 42)))';
    highlightElement(fakeCodeEl, src, 'wat');

    assert.equal(fakeCodeEl.dataset.highlighted, 'true');
    assert.equal(appended.map((n) => n.textContent).join(''), src);
    assert.ok(appended.some((n) => n.className === 'hl-kw' && n.textContent === 'module'));
    assert.ok(appended.some((n) => n.className === 'hl-fn' && n.textContent === 'i32.const'));
    assert.ok(appended.some((n) => n.className === 'hl-num' && n.textContent === '42'));
  });

  it('keeps all client and worker source files free of unsafe HTML/script sinks', () => {
    const files = [
      'public/app.js',
      'public/lib/syntax-highlight.js',
      'public/lib/wat-compiler.js',
      'public/lib/wat-presets.js',
      'src/worker.ts',
    ];
    const sinkRe =
      /\b(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment|document\.write|eval\s*\(|new\s+Function\s*\()|\bsrcdoc\s*=/;
    for (const rel of files) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.equal(sinkRe.test(content), false, `Unsafe sink detected in ${rel}`);
    }
  });
});
