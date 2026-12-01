const JS_KEYWORDS = new Set([
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'default',
  'else',
  'export',
  'extends',
  'false',
  'for',
  'from',
  'function',
  'if',
  'import',
  'in',
  'let',
  'new',
  'null',
  'of',
  'return',
  'switch',
  'throw',
  'true',
  'try',
  'typeof',
  'undefined',
  'var',
  'while',
]);

const WAT_KEYWORDS = new Set([
  'module',
  'func',
  'param',
  'result',
  'local',
  'export',
  'import',
  'memory',
  'data',
  'type',
  'table',
  'global',
  'elem',
  'start',
  'block',
  'loop',
  'if',
  'then',
  'else',
  'end',
  'br',
  'br_if',
  'br_table',
  'call',
  'call_indirect',
  'return',
  'drop',
  'select',
  'nop',
  'unreachable',
]);

const WAT_TYPES = new Set(['i32', 'i64', 'f32', 'f64', 'funcref', 'externref']);

function pushToken(tokens, type, value) {
  if (!value) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === type) {
    last.value += value;
  } else {
    tokens.push({ type, value });
  }
}

function readQuoted(src, start, quoteChar) {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      i += Math.min(2, src.length - i);
      continue;
    }
    if (ch === quoteChar) {
      return i + 1;
    }
    if (quoteChar !== '`' && ch === '\n') {
      return i;
    }
    i += 1;
  }
  return src.length;
}

function tryTokenizeHtmlTag(src, start) {
  if (src[start] !== '<') return null;
  let i = start + 1;
  const isClosing = src[i] === '/';
  if (isClosing) i += 1;

  if (i >= src.length || !/[A-Za-z]/.test(src[i])) return null;
  while (i < src.length && /[A-Za-z0-9-]/.test(src[i])) i += 1;

  if (start > 0 && /[A-Za-z0-9_$]/.test(src[start - 1])) return null;

  const out = [];
  out.push({ type: 'tag', value: src.slice(start, i) });

  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n' || ch === '\r') return null;
    if (ch === ' ' || ch === '\t') {
      const wsStart = i;
      while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i += 1;
      out.push({ type: 'plain', value: src.slice(wsStart, i) });
      continue;
    }
    if (ch === '>') {
      out.push({ type: 'tag', value: '>' });
      return { end: i + 1, tokens: out };
    }
    if (ch === '/' && src[i + 1] === '>') {
      out.push({ type: 'tag', value: '/>' });
      return { end: i + 2, tokens: out };
    }
    if (!isClosing && /[A-Za-z_:]/.test(ch)) {
      const attrStart = i;
      while (i < src.length && /[A-Za-z0-9_.:-]/.test(src[i])) i += 1;
      out.push({ type: 'attr', value: src.slice(attrStart, i) });
      while (i < src.length && (src[i] === ' ' || src[i] === '\t')) {
        out.push({ type: 'plain', value: src[i] });
        i += 1;
      }
      if (src[i] === '=') {
        out.push({ type: 'plain', value: '=' });
        i += 1;
        while (i < src.length && (src[i] === ' ' || src[i] === '\t')) {
          out.push({ type: 'plain', value: src[i] });
          i += 1;
        }
        const valCh = src[i];
        if (valCh === '"' || valCh === "'") {
          const endStr = readQuoted(src, i, valCh);
          out.push({ type: 'str', value: src.slice(i, endStr) });
          i = endStr;
        } else {
          const valStart = i;
          while (i < src.length && /[A-Za-z0-9_.:/-]/.test(src[i])) i += 1;
          if (i === valStart) return null;
          out.push({ type: 'str', value: src.slice(valStart, i) });
        }
      }
      continue;
    }
    return null;
  }
  return null;
}

function tokenizeWat(src) {
  const tokens = [];
  let i = 0;

  while (i < src.length) {
    // Line comment ;; ...
    if (src[i] === ';' && src[i + 1] === ';') {
      const nl = src.indexOf('\n', i + 2);
      const end = nl === -1 ? src.length : nl;
      pushToken(tokens, 'cm', src.slice(i, end));
      i = end;
      continue;
    }

    // Block comment (; ... ;) with nesting support
    if (src[i] === '(' && src[i + 1] === ';') {
      let depth = 1;
      let j = i + 2;
      while (j < src.length && depth > 0) {
        if (src[j] === '(' && src[j + 1] === ';') {
          depth += 1;
          j += 2;
        } else if (src[j] === ';' && src[j + 1] === ')') {
          depth -= 1;
          j += 2;
        } else {
          j += 1;
        }
      }
      pushToken(tokens, 'cm', src.slice(i, j));
      i = j;
      continue;
    }

    // String literal
    if (src[i] === '"') {
      const end = readQuoted(src, i, '"');
      pushToken(tokens, 'str', src.slice(i, end));
      i = end;
      continue;
    }

    // $identifier
    if (src[i] === '$') {
      const match = src.slice(i).match(/^\$[A-Za-z0-9_.$!-]+/);
      if (match) {
        pushToken(tokens, 'attr', match[0]);
        i += match[0].length;
        continue;
      }
    }

    // Memory attributes offset=... / align=...
    if ((src.startsWith('offset=', i) || src.startsWith('align=', i)) && (i === 0 || /\s|\(/.test(src[i - 1]))) {
      const eqIdx = src.indexOf('=', i);
      pushToken(tokens, 'hdr', src.slice(i, eqIdx + 1));
      i = eqIdx + 1;
      continue;
    }

    // Numbers (including negative and hex)
    if (
      (/[0-9]/.test(src[i]) || (src[i] === '-' && /[0-9]/.test(src[i + 1] || ''))) &&
      (i === 0 || /[\s()=]/.test(src[i - 1]))
    ) {
      const numMatch = src.slice(i).match(/^-?(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
      if (numMatch) {
        pushToken(tokens, 'num', numMatch[0]);
        i += numMatch[0].length;
        continue;
      }
    }

    // WAT opcodes, types, and keywords
    if (/[A-Za-z_]/.test(src[i])) {
      const wordMatch = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_./]*/);
      if (wordMatch) {
        const word = wordMatch[0];
        if (WAT_TYPES.has(word)) {
          pushToken(tokens, 'tag', word);
        } else if (WAT_KEYWORDS.has(word)) {
          pushToken(tokens, 'kw', word);
        } else if (word.includes('.')) {
          pushToken(tokens, 'fn', word);
        } else {
          pushToken(tokens, 'plain', word);
        }
        i += word.length;
        continue;
      }
    }

    pushToken(tokens, 'plain', src[i]);
    i += 1;
  }

  return tokens;
}

function tokenizeJsAndMarkup(src) {
  const tokens = [];
  let i = 0;

  while (i < src.length) {
    if (src.startsWith('<!--', i)) {
      const close = src.indexOf('-->', i + 4);
      const end = close === -1 ? src.length : close + 3;
      pushToken(tokens, 'cm', src.slice(i, end));
      i = end;
      continue;
    }

    if (src[i] === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i + 2);
      const end = nl === -1 ? src.length : nl;
      pushToken(tokens, 'cm', src.slice(i, end));
      i = end;
      continue;
    }

    if (src[i] === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2);
      const end = close === -1 ? src.length : close + 2;
      pushToken(tokens, 'cm', src.slice(i, end));
      i = end;
      continue;
    }

    if (src[i] === '"' || src[i] === "'" || src[i] === '`') {
      const end = readQuoted(src, i, src[i]);
      pushToken(tokens, 'str', src.slice(i, end));
      i = end;
      continue;
    }

    if (src[i] === '<') {
      const parsedTag = tryTokenizeHtmlTag(src, i);
      if (parsedTag) {
        for (const t of parsedTag.tokens) {
          pushToken(tokens, t.type, t.value);
        }
        i = parsedTag.end;
        continue;
      }
      pushToken(tokens, 'plain', '<');
      i += 1;
      continue;
    }

    if (
      /[0-9]/.test(src[i]) &&
      (i === 0 || !/[A-Za-z0-9_$]/.test(src[i - 1]))
    ) {
      const numMatch = src.slice(i).match(/^(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)/);
      if (numMatch) {
        pushToken(tokens, 'num', numMatch[0]);
        i += numMatch[0].length;
        continue;
      }
    }

    if (/[A-Za-z_$]/.test(src[i])) {
      const idMatch = src.slice(i).match(/^[A-Za-z_$][A-Za-z0-9_$]*/);
      if (idMatch) {
        const word = idMatch[0];
        const nextChar = src[i + word.length];
        if (JS_KEYWORDS.has(word)) {
          pushToken(tokens, 'kw', word);
        } else if (nextChar === '(') {
          pushToken(tokens, 'fn', word);
        } else {
          pushToken(tokens, 'plain', word);
        }
        i += word.length;
        continue;
      }
    }

    pushToken(tokens, 'plain', src[i]);
    i += 1;
  }

  return tokens;
}

function tokenizeJson(src) {
  const tokens = [];
  let i = 0;

  while (i < src.length) {
    if (src[i] === '"') {
      const end = readQuoted(src, i, '"');
      const raw = src.slice(i, end);
      let j = end;
      while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j += 1;
      if (src[j] === ':') {
        pushToken(tokens, 'key', raw);
      } else {
        pushToken(tokens, 'str', raw);
      }
      i = end;
      continue;
    }

    if (
      (src[i] === '-' && /[0-9]/.test(src[i + 1] || '')) ||
      /[0-9]/.test(src[i])
    ) {
      const numMatch = src.slice(i).match(/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
      if (numMatch) {
        pushToken(tokens, 'num', numMatch[0]);
        i += numMatch[0].length;
        continue;
      }
    }

    if (/[a-z]/.test(src[i]) && (i === 0 || !/[A-Za-z0-9_]/.test(src[i - 1]))) {
      const kwMatch = src.slice(i).match(/^(?:true|false|null)\b/);
      if (kwMatch) {
        const val = kwMatch[0];
        if (val === 'true') {
          pushToken(tokens, 'ok', val);
        } else if (val === 'false') {
          pushToken(tokens, 'deny', val);
        } else {
          pushToken(tokens, 'kw', val);
        }
        i += val.length;
        continue;
      }
    }

    pushToken(tokens, 'plain', src[i]);
    i += 1;
  }

  return tokens;
}

export function detectLanguage(source) {
  const src = String(source ?? '');
  const trimmed = src.trim();
  if (!trimmed) return 'plain';

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      if (trimmed.startsWith('{') && /^\{\s*(?:"[^"]+"\s*:|\})/.test(trimmed)) {
        return 'json';
      }
    }
  }

  if (
    /^\s*(?:;;[^\n]*\n\s*)*\(module\b/.test(trimmed) ||
    (/\((?:func|import|memory|loop|block)\b/.test(src) && /\b(?:i32|i64|f32|f64|local)\.[a-z0-9_]+/.test(src))
  ) {
    return 'wat';
  }

  if (
    /(?:^|\n)\s*(?:export\s|import\s|const\s|let\s|async\s|function\s|await\s|\/\/|<!--|<[A-Za-z][A-Za-z0-9-]*[\s>])/.test(
      src
    )
  ) {
    return 'js';
  }

  return 'plain';
}

/**
 * Tokenize source text losslessly for CSP-safe span-based highlighting.
 * @param {string} source
 * @param {"auto" | "wat" | "js" | "json" | "plain"} [language]
 * @returns {Array<{ type: string, value: string }>}
 */
export function tokenizeCode(source, language = 'auto') {
  const src = String(source ?? '');
  if (!src) return [];
  const lang = language === 'auto' ? detectLanguage(src) : language;
  if (lang === 'wat') return tokenizeWat(src);
  if (lang === 'json') return tokenizeJson(src);
  if (lang === 'js') return tokenizeJsAndMarkup(src);
  return [{ type: 'plain', value: src }];
}

/**
 * Highlight a <code> element in place using DocumentFragment and text nodes only.
 * @param {HTMLElement | null} codeEl
 * @param {string | null} [sourceText]
 * @param {"auto" | "wat" | "js" | "json" | "plain"} [language]
 */
export function highlightElement(codeEl, sourceText, language = 'auto') {
  if (!codeEl) return;
  const text =
    sourceText === undefined || sourceText === null
      ? codeEl.textContent ?? ''
      : String(sourceText);
  const effectiveLang =
    language === 'auto'
      ? codeEl.dataset?.lang || 'auto'
      : language;
  const tokens = tokenizeCode(text, effectiveLang);
  const doc = codeEl.ownerDocument;
  const fragment = doc.createDocumentFragment();

  for (const token of tokens) {
    if (token.type === 'plain') {
      fragment.appendChild(doc.createTextNode(token.value));
    } else {
      const span = doc.createElement('span');
      span.className = `hl-${token.type}`;
      span.textContent = token.value;
      fragment.appendChild(span);
    }
  }

  codeEl.replaceChildren(fragment);
  if (codeEl.dataset) {
    codeEl.dataset.highlighted = 'true';
  }
}
