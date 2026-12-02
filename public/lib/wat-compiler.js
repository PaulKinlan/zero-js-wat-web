/**
 * Zero-dependency WebAssembly Text (.wat) -> Binary (.wasm) S-expression compiler.
 * Designed to execute identically inside browsers, Cloudflare Workers, and Node.
 */

const VALUE_TYPES = {
  i32: 0x7f,
  i64: 0x7e,
  f32: 0x7d,
  f64: 0x7c,
};

const BLOCK_VOID = 0x40;

const MEM_OPCODES = {
  'i32.load': { opcode: 0x28, defaultAlign: 2 },
  'i64.load': { opcode: 0x29, defaultAlign: 3 },
  'f32.load': { opcode: 0x2a, defaultAlign: 2 },
  'f64.load': { opcode: 0x2b, defaultAlign: 3 },
  'i32.load8_s': { opcode: 0x2c, defaultAlign: 0 },
  'i32.load8_u': { opcode: 0x2d, defaultAlign: 0 },
  'i32.load16_s': { opcode: 0x2e, defaultAlign: 1 },
  'i32.load16_u': { opcode: 0x2f, defaultAlign: 1 },
  'i32.store': { opcode: 0x36, defaultAlign: 2 },
  'i64.store': { opcode: 0x37, defaultAlign: 3 },
  'f32.store': { opcode: 0x38, defaultAlign: 2 },
  'f64.store': { opcode: 0x39, defaultAlign: 3 },
  'i32.store8': { opcode: 0x3a, defaultAlign: 0 },
  'i32.store16': { opcode: 0x3b, defaultAlign: 1 },
};

const SIMPLE_OPCODES = {
  unreachable: 0x00,
  nop: 0x01,
  return: 0x0f,
  drop: 0x1a,
  select: 0x1b,
  'i32.eqz': 0x45,
  'i32.eq': 0x46,
  'i32.ne': 0x47,
  'i32.lt_s': 0x48,
  'i32.lt_u': 0x49,
  'i32.gt_s': 0x4a,
  'i32.gt_u': 0x4b,
  'i32.le_s': 0x4c,
  'i32.le_u': 0x4d,
  'i32.ge_s': 0x4e,
  'i32.ge_u': 0x4f,
  'f64.eq': 0x61,
  'f64.ne': 0x62,
  'f64.lt': 0x63,
  'f64.gt': 0x64,
  'f64.le': 0x65,
  'f64.ge': 0x66,
  'i32.clz': 0x67,
  'i32.ctz': 0x68,
  'i32.popcnt': 0x69,
  'i32.add': 0x6a,
  'i32.sub': 0x6b,
  'i32.mul': 0x6c,
  'i32.div_s': 0x6d,
  'i32.div_u': 0x6e,
  'i32.rem_s': 0x6f,
  'i32.rem_u': 0x70,
  'i32.and': 0x71,
  'i32.or': 0x72,
  'i32.xor': 0x73,
  'i32.shl': 0x74,
  'i32.shr_s': 0x75,
  'i32.shr_u': 0x76,
  'i32.rotl': 0x77,
  'i32.rotr': 0x78,
  'f64.abs': 0x99,
  'f64.neg': 0x9a,
  'f64.ceil': 0x9b,
  'f64.floor': 0x9c,
  'f64.trunc': 0x9d,
  'f64.nearest': 0x9e,
  'f64.sqrt': 0x9f,
  'f64.add': 0xa0,
  'f64.sub': 0xa1,
  'f64.mul': 0xa2,
  'f64.div': 0xa3,
  'f64.min': 0xa4,
  'f64.max': 0xa5,
  'i32.trunc_f64_s': 0xaa,
  'i32.trunc_f64_u': 0xab,
  'f64.convert_i32_s': 0xb7,
  'f64.convert_i32_u': 0xb8,
};

export class WatCompileError extends Error {
  constructor(message, node) {
    const loc = node && node.line ? ` (line ${node.line}, col ${node.col})` : '';
    super(`${message}${loc}`);
    this.name = 'WatCompileError';
    this.line = node && node.line ? node.line : undefined;
    this.col = node && node.col ? node.col : undefined;
  }
}

function encodeU32(value) {
  let v = value >>> 0;
  const bytes = [];
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    bytes.push(b);
  } while (v !== 0);
  return bytes;
}

function encodeS32(value) {
  let v = BigInt.asIntN(32, BigInt(value));
  const bytes = [];
  while (true) {
    const byte = Number(v & 0x7fn);
    v >>= 7n;
    const signBit = (byte & 0x40) !== 0;
    if ((v === 0n && !signBit) || (v === -1n && signBit)) {
      bytes.push(byte);
      break;
    }
    bytes.push(byte | 0x80);
  }
  return bytes;
}

function encodeS64(value) {
  let v = BigInt.asIntN(64, BigInt(value));
  const bytes = [];
  while (true) {
    const byte = Number(v & 0x7fn);
    v >>= 7n;
    const signBit = (byte & 0x40) !== 0;
    if ((v === 0n && !signBit) || (v === -1n && signBit)) {
      bytes.push(byte);
      break;
    }
    bytes.push(byte | 0x80);
  }
  return bytes;
}

function encodeF32(value) {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setFloat32(0, value, true);
  return Array.from(new Uint8Array(buf));
}

function encodeF64(value) {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, value, true);
  return Array.from(new Uint8Array(buf));
}

function encodeStringBytes(str) {
  const bytes = new TextEncoder().encode(str);
  return [...encodeU32(bytes.length), ...bytes];
}

function decodeWatString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== '\\') {
      out += raw[i];
      continue;
    }
    i++;
    if (i >= raw.length) break;
    const ch = raw[i];
    if (ch === 'n') out += '\n';
    else if (ch === 't') out += '\t';
    else if (ch === 'r') out += '\r';
    else if (ch === '\\') out += '\\';
    else if (ch === '"') out += '"';
    else if (ch === "'") out += "'";
    else if (/^[0-9a-fA-F]{2}$/.test(raw.slice(i, i + 2))) {
      out += String.fromCharCode(Number.parseInt(raw.slice(i, i + 2), 16));
      i++;
    } else {
      out += ch;
    }
  }
  return out;
}

export function tokenizeWat(source) {
  const tokens = [];
  let line = 1;
  let col = 1;
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      col++;
      continue;
    }
    if (ch === '\n') {
      i++;
      line++;
      col = 1;
      continue;
    }
    if (ch === ';' && source[i + 1] === ';') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '(' && source[i + 1] === ';') {
      const startLine = line;
      const startCol = col;
      let depth = 1;
      i += 2;
      col += 2;
      while (i < source.length && depth > 0) {
        if (source[i] === '(' && source[i + 1] === ';') {
          depth++;
          i += 2;
          col += 2;
        } else if (source[i] === ';' && source[i + 1] === ')') {
          depth--;
          i += 2;
          col += 2;
        } else if (source[i] === '\n') {
          i++;
          line++;
          col = 1;
        } else {
          i++;
          col++;
        }
      }
      if (depth > 0) {
        throw new WatCompileError('Unterminated block comment `(;`', { line: startLine, col: startCol });
      }
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: ch === '(' ? 'lparen' : 'rparen', value: ch, line, col });
      i++;
      col++;
      continue;
    }
    if (ch === '"') {
      const startLine = line;
      const startCol = col;
      i++;
      col++;
      let raw = '';
      let closed = false;
      while (i < source.length) {
        const c = source[i];
        if (c === '"') {
          i++;
          col++;
          closed = true;
          break;
        }
        if (c === '\\' && i + 1 < source.length) {
          raw += c + source[i + 1];
          i += 2;
          col += 2;
          continue;
        }
        if (c === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        raw += c;
        i++;
      }
      if (!closed) {
        throw new WatCompileError('Unterminated string literal', { line: startLine, col: startCol });
      }
      tokens.push({ type: 'string', value: decodeWatString(raw), line: startLine, col: startCol });
      continue;
    }

    const startLine = line;
    const startCol = col;
    let atom = '';
    while (i < source.length) {
      const c = source[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '(' || c === ')' || c === '"') {
        break;
      }
      if (c === ';' && source[i + 1] === ';') break;
      atom += c;
      i++;
      col++;
    }
    tokens.push({ type: 'atom', value: atom, line: startLine, col: startCol });
  }

  return tokens;
}

export function parseWatSExpr(source) {
  const tokens = tokenizeWat(source);
  const root = [];
  const stack = [root];

  for (const tok of tokens) {
    if (tok.type === 'lparen') {
      const list = [];
      list.line = tok.line;
      list.col = tok.col;
      stack[stack.length - 1].push(list);
      stack.push(list);
    } else if (tok.type === 'rparen') {
      if (stack.length === 1) {
        throw new WatCompileError('Unexpected closing `)`', tok);
      }
      stack.pop();
    } else {
      stack[stack.length - 1].push(tok);
    }
  }

  if (stack.length !== 1) {
    throw new WatCompileError('Unclosed `(` in WAT source', tokens[tokens.length - 1]);
  }
  return root;
}

function isList(node) {
  return Array.isArray(node);
}

function isAtom(node, val) {
  return node && !Array.isArray(node) && node.type === 'atom' && (val === undefined || node.value === val);
}

function isString(node) {
  return node && !Array.isArray(node) && node.type === 'string';
}

function expectAtom(node, msg) {
  if (!node || Array.isArray(node) || node.type !== 'atom') {
    throw new WatCompileError(msg, node);
  }
  return node.value;
}

function expectString(node, msg) {
  if (!isString(node)) {
    throw new WatCompileError(msg, node);
  }
  return node.value;
}

function parseValueType(node) {
  const name = expectAtom(node, 'Expected WebAssembly value type (i32, i64, f32, f64)');
  if (!(name in VALUE_TYPES)) {
    throw new WatCompileError(`Unsupported value type \`${name}\``, node);
  }
  return VALUE_TYPES[name];
}

function parseIntLiteral(token, bitWidth = 32) {
  const raw = expectAtom(token, 'Expected integer literal').replace(/_/g, '');
  let sign = 1n;
  let body = raw;
  if (body.startsWith('+')) body = body.slice(1);
  else if (body.startsWith('-')) {
    sign = -1n;
    body = body.slice(1);
  }
  if (!/^(\d+|0x[0-9a-fA-F]+)$/.test(body)) {
    throw new WatCompileError(`Invalid integer literal \`${raw}\``, token);
  }
  const value = sign * BigInt(body);
  return bitWidth === 64 ? BigInt.asIntN(64, value) : BigInt.asIntN(32, value);
}

function parseFloatLiteral(token) {
  const raw = expectAtom(token, 'Expected floating-point literal').replace(/_/g, '');
  if (raw === 'nan') return Number.NaN;
  if (raw === '+inf' || raw === 'inf') return Number.POSITIVE_INFINITY;
  if (raw === '-inf') return Number.NEGATIVE_INFINITY;
  const num = Number(raw);
  if (Number.isNaN(num)) {
    throw new WatCompileError(`Invalid float literal \`${raw}\``, token);
  }
  return num;
}

function parseSignature(nodes, startIdx = 0) {
  const params = [];
  const results = [];
  let idx = startIdx;

  while (idx < nodes.length) {
    const n = nodes[idx];
    if (isList(n) && isAtom(n[0], 'param')) {
      if (n.length >= 2 && isAtom(n[1]) && n[1].value.startsWith('$')) {
        if (n.length !== 3) {
          throw new WatCompileError('Named `(param $name type)` must have exactly one type', n);
        }
        params.push({ name: n[1].value, type: parseValueType(n[2]) });
      } else {
        for (let k = 1; k < n.length; k++) {
          params.push({ name: null, type: parseValueType(n[k]) });
        }
      }
      idx++;
    } else if (isList(n) && isAtom(n[0], 'result')) {
      for (let k = 1; k < n.length; k++) {
        results.push(parseValueType(n[k]));
      }
      idx++;
    } else {
      break;
    }
  }

  return { params, results, nextIdx: idx };
}

function internType(types, paramsTypes, resultsTypes) {
  const found = types.findIndex(
    (t) =>
      t.params.length === paramsTypes.length &&
      t.results.length === resultsTypes.length &&
      t.params.every((v, idx) => v === paramsTypes[idx]) &&
      t.results.every((v, idx) => v === resultsTypes[idx])
  );
  if (found !== -1) return found;
  types.push({ id: null, params: paramsTypes, results: resultsTypes });
  return types.length - 1;
}

function resolveIndex(map, count, token, kind) {
  const raw = expectAtom(token, `Expected ${kind} index or $identifier`);
  if (raw.startsWith('$')) {
    if (!map.has(raw)) {
      throw new WatCompileError(`Unknown ${kind} identifier \`${raw}\``, token);
    }
    return map.get(raw);
  }
  if (!/^\d+$/.test(raw)) {
    throw new WatCompileError(`Invalid ${kind} reference \`${raw}\``, token);
  }
  const num = Number.parseInt(raw, 10);
  if (num < 0 || num >= count) {
    throw new WatCompileError(`${kind} index ${num} out of bounds (0..${count - 1})`, token);
  }
  return num;
}

function resolveLabelDepth(labelStack, token) {
  const raw = expectAtom(token, 'Expected branch label or depth');
  if (raw.startsWith('$')) {
    for (let offset = 0; offset < labelStack.length; offset++) {
      if (labelStack[labelStack.length - 1 - offset].id === raw) {
        return offset;
      }
    }
    throw new WatCompileError(`Unknown branch label \`${raw}\``, token);
  }
  if (!/^\d+$/.test(raw)) {
    throw new WatCompileError(`Invalid branch depth \`${raw}\``, token);
  }
  const depth = Number.parseInt(raw, 10);
  if (depth < 0 || depth >= labelStack.length) {
    throw new WatCompileError(`Branch depth ${depth} exceeds block nesting (${labelStack.length})`, token);
  }
  return depth;
}

export function compileWat(source) {
  const t0 = performance.now();
  const topForms = parseWatSExpr(source);
  if (topForms.length === 0) {
    throw new WatCompileError('Empty WAT document; expected `(module ...)`');
  }

  let moduleFields;
  if (topForms.length === 1 && isList(topForms[0]) && isAtom(topForms[0][0], 'module')) {
    let idx = 1;
    if (topForms[0][idx] && isAtom(topForms[0][idx]) && topForms[0][idx].value.startsWith('$')) {
      idx++;
    }
    moduleFields = topForms[0].slice(idx);
  } else {
    throw new WatCompileError('Expected top-level `(module ...)` form', topForms[0]);
  }

  const types = [];
  const typeByName = new Map();
  const importedFuncs = [];
  const definedFuncs = [];
  const importedMemories = [];
  const definedMemories = [];
  const exportsList = [];
  const explicitExports = [];
  const dataSegments = [];
  let startRef = null;
  let seenDefined = false;

  for (const field of moduleFields) {
    if (!isList(field) || field.length === 0) {
      throw new WatCompileError('Invalid module field; expected S-expression `(kind ...)`', field);
    }
    const kind = expectAtom(field[0], 'Expected module field keyword');

    if (kind === 'type') {
      let idx = 1;
      let id = null;
      if (field[idx] && isAtom(field[idx]) && field[idx].value.startsWith('$')) {
        id = field[idx].value;
        idx++;
      }
      const fnType = field[idx];
      if (!isList(fnType) || !isAtom(fnType[0], 'func')) {
        throw new WatCompileError('`(type ...)` expects `(func ...)`', field);
      }
      const sig = parseSignature(fnType, 1);
      const tIdx = types.length;
      types.push({
        id,
        params: sig.params.map((p) => p.type),
        paramNames: sig.params.map((p) => p.name),
        results: sig.results,
      });
      if (id) typeByName.set(id, tIdx);
    } else if (kind === 'import') {
      if (seenDefined) {
        throw new WatCompileError('`(import ...)` must appear before defined functions and memories', field);
      }
      const modName = expectString(field[1], 'Import requires module name string');
      const itemName = expectString(field[2], 'Import requires field name string');
      const desc = field[3];
      if (!isList(desc) || desc.length === 0) {
        throw new WatCompileError('Import requires descriptor `(func ...)` or `(memory ...)`', field);
      }
      const descKind = expectAtom(desc[0], 'Expected import descriptor');
      if (descKind === 'func') {
        let idx = 1;
        let id = null;
        if (desc[idx] && isAtom(desc[idx]) && desc[idx].value.startsWith('$')) {
          id = desc[idx].value;
          idx++;
        }
        let typeIndex;
        if (desc[idx] && isList(desc[idx]) && isAtom(desc[idx][0], 'type')) {
          typeIndex = resolveIndex(typeByName, types.length, desc[idx][1], 'type');
        } else {
          const sig = parseSignature(desc, idx);
          typeIndex = internType(types, sig.params.map((p) => p.type), sig.results);
        }
        importedFuncs.push({ module: modName, name: itemName, id, typeIndex });
      } else if (descKind === 'memory') {
        let idx = 1;
        let id = null;
        if (desc[idx] && isAtom(desc[idx]) && desc[idx].value.startsWith('$')) {
          id = desc[idx].value;
          idx++;
        }
        const min = Number(parseIntLiteral(desc[idx], 32));
        const max = desc[idx + 1] ? Number(parseIntLiteral(desc[idx + 1], 32)) : null;
        importedMemories.push({ module: modName, name: itemName, id, min, max });
      } else {
        throw new WatCompileError(`Unsupported import kind \`${descKind}\``, desc);
      }
    } else if (kind === 'func') {
      seenDefined = true;
      let idx = 1;
      let id = null;
      if (field[idx] && isAtom(field[idx]) && field[idx].value.startsWith('$')) {
        id = field[idx].value;
        idx++;
      }
      const inlineExports = [];
      while (idx < field.length && isList(field[idx]) && isAtom(field[idx][0], 'export')) {
        inlineExports.push(expectString(field[idx][1], '`(export ...)` requires export name string'));
        idx++;
      }
      let typeIndex = null;
      if (idx < field.length && isList(field[idx]) && isAtom(field[idx][0], 'type')) {
        typeIndex = resolveIndex(typeByName, types.length, field[idx][1], 'type');
        idx++;
      }
      const sig = parseSignature(field, idx);
      idx = sig.nextIdx;
      let resolvedParams = sig.params;
      if (typeIndex === null) {
        typeIndex = internType(types, sig.params.map((p) => p.type), sig.results);
      } else {
        const refType = types[typeIndex];
        if (sig.params.length === 0 && sig.results.length === 0) {
          resolvedParams = refType.params.map((type, paramIdx) => ({
            name: refType.paramNames?.[paramIdx] ?? null,
            type,
          }));
        } else {
          const paramsMatch =
            sig.params.length === refType.params.length &&
            sig.params.every((p, paramIdx) => p.type === refType.params[paramIdx]);
          const resultsMatch =
            sig.results.length === refType.results.length &&
            sig.results.every((r, resultIdx) => r === refType.results[resultIdx]);
          if (!paramsMatch || !resultsMatch) {
            throw new WatCompileError(
              `Function signature does not match referenced type index ${typeIndex}`,
              field
            );
          }
        }
      }

      const locals = [];
      while (idx < field.length && isList(field[idx]) && isAtom(field[idx][0], 'local')) {
        const lNode = field[idx];
        if (lNode.length >= 2 && isAtom(lNode[1]) && lNode[1].value.startsWith('$')) {
          if (lNode.length !== 3) {
            throw new WatCompileError('Named `(local $name type)` must have exactly one type', lNode);
          }
          locals.push({ name: lNode[1].value, type: parseValueType(lNode[2]) });
        } else {
          for (let k = 1; k < lNode.length; k++) {
            locals.push({ name: null, type: parseValueType(lNode[k]) });
          }
        }
        idx++;
      }

      const funcIdx = importedFuncs.length + definedFuncs.length;
      for (const expName of inlineExports) {
        exportsList.push({ name: expName, kind: 'func', index: funcIdx });
      }
      definedFuncs.push({
        id,
        typeIndex,
        params: resolvedParams,
        locals,
        body: field.slice(idx),
        node: field,
      });
    } else if (kind === 'memory') {
      seenDefined = true;
      let idx = 1;
      let id = null;
      if (field[idx] && isAtom(field[idx]) && field[idx].value.startsWith('$')) {
        id = field[idx].value;
        idx++;
      }
      const inlineExports = [];
      while (idx < field.length && isList(field[idx]) && isAtom(field[idx][0], 'export')) {
        inlineExports.push(expectString(field[idx][1], '`(export ...)` requires export name string'));
        idx++;
      }
      if (idx >= field.length) {
        throw new WatCompileError('`(memory ...)` requires initial page count', field);
      }
      const min = Number(parseIntLiteral(field[idx], 32));
      const max = field[idx + 1] ? Number(parseIntLiteral(field[idx + 1], 32)) : null;
      const memIdx = importedMemories.length + definedMemories.length;
      for (const expName of inlineExports) {
        exportsList.push({ name: expName, kind: 'memory', index: memIdx });
      }
      definedMemories.push({ id, min, max });
    } else if (kind === 'export') {
      const expName = expectString(field[1], '`(export ...)` requires string name');
      const target = field[2];
      if (!isList(target) || target.length < 2) {
        throw new WatCompileError('`(export "name" (func|memory $ref))` expected', field);
      }
      explicitExports.push({ name: expName, kind: expectAtom(target[0], 'Expected export target kind'), ref: target[1] });
    } else if (kind === 'data') {
      if (field.length < 3) {
        throw new WatCompileError('`(data (i32.const offset) "bytes")` expected', field);
      }
      const offsetExpr = field[1];
      let offsetVal;
      if (isList(offsetExpr) && isAtom(offsetExpr[0], 'i32.const')) {
        offsetVal = Number(parseIntLiteral(offsetExpr[1], 32));
      } else if (isList(offsetExpr) && isAtom(offsetExpr[0], 'offset') && isList(offsetExpr[1]) && isAtom(offsetExpr[1][0], 'i32.const')) {
        offsetVal = Number(parseIntLiteral(offsetExpr[1][1], 32));
      } else {
        throw new WatCompileError('Active `(data ...)` segment requires `(i32.const offset)`', offsetExpr);
      }
      const dataStr = expectString(field[2], '`(data ...)` requires string literal');
      const dataBytes = new TextEncoder().encode(dataStr);
      dataSegments.push({ offset: offsetVal, bytes: Array.from(dataBytes) });
    } else if (kind === 'start') {
      startRef = field[1];
    } else {
      throw new WatCompileError(`Unsupported module field \`${kind}\``, field);
    }
  }

  const funcMap = new Map();
  importedFuncs.forEach((fn, idx) => {
    if (fn.id) funcMap.set(fn.id, idx);
  });
  definedFuncs.forEach((fn, idx) => {
    if (fn.id) funcMap.set(fn.id, importedFuncs.length + idx);
  });
  const totalFuncs = importedFuncs.length + definedFuncs.length;

  const memMap = new Map();
  importedMemories.forEach((m, idx) => {
    if (m.id) memMap.set(m.id, idx);
  });
  definedMemories.forEach((m, idx) => {
    if (m.id) memMap.set(m.id, importedMemories.length + idx);
  });
  const totalMems = importedMemories.length + definedMemories.length;

  for (const exp of explicitExports) {
    if (exp.kind === 'func') {
      exportsList.push({ name: exp.name, kind: 'func', index: resolveIndex(funcMap, totalFuncs, exp.ref, 'func') });
    } else if (exp.kind === 'memory') {
      exportsList.push({ name: exp.name, kind: 'memory', index: resolveIndex(memMap, totalMems, exp.ref, 'memory') });
    } else {
      throw new WatCompileError(`Unsupported export kind \`${exp.kind}\``, exp.ref);
    }
  }

  // Compile each defined function's body
  const codeBodies = definedFuncs.map((fn) => compileFunctionBody(fn, funcMap, totalFuncs));

  // Assemble binary sections and track exact byte ranges for inspection
  const output = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
  const sections = [{ id: 0, name: 'Magic & Version', start: 0, end: 8, length: 8 }];

  function pushSection(id, name, payload) {
    const start = output.length;
    output.push(id, ...encodeU32(payload.length), ...payload);
    sections.push({ id, name, start, end: output.length, length: output.length - start });
  }

  if (types.length > 0) {
    const payload = [...encodeU32(types.length)];
    for (const t of types) {
      payload.push(0x60, ...encodeU32(t.params.length), ...t.params, ...encodeU32(t.results.length), ...t.results);
    }
    pushSection(1, 'Type', payload);
  }

  const allImports = [];
  if (importedFuncs.length > 0 || importedMemories.length > 0) {
    const totalImports = importedFuncs.length + importedMemories.length;
    const payload = [...encodeU32(totalImports)];
    for (const imp of importedFuncs) {
      payload.push(...encodeStringBytes(imp.module), ...encodeStringBytes(imp.name), 0x00, ...encodeU32(imp.typeIndex));
      allImports.push({ module: imp.module, name: imp.name, kind: 'func' });
    }
    for (const imp of importedMemories) {
      payload.push(...encodeStringBytes(imp.module), ...encodeStringBytes(imp.name), 0x02);
      if (imp.max !== null) payload.push(0x01, ...encodeU32(imp.min), ...encodeU32(imp.max));
      else payload.push(0x00, ...encodeU32(imp.min));
      allImports.push({ module: imp.module, name: imp.name, kind: 'memory' });
    }
    pushSection(2, 'Import', payload);
  }

  if (definedFuncs.length > 0) {
    const payload = [...encodeU32(definedFuncs.length)];
    for (const fn of definedFuncs) {
      payload.push(...encodeU32(fn.typeIndex));
    }
    pushSection(3, 'Function', payload);
  }

  if (definedMemories.length > 0) {
    const payload = [...encodeU32(definedMemories.length)];
    for (const mem of definedMemories) {
      if (mem.max !== null) payload.push(0x01, ...encodeU32(mem.min), ...encodeU32(mem.max));
      else payload.push(0x00, ...encodeU32(mem.min));
    }
    pushSection(5, 'Memory', payload);
  }

  if (exportsList.length > 0) {
    const payload = [...encodeU32(exportsList.length)];
    for (const exp of exportsList) {
      const kindByte = exp.kind === 'func' ? 0x00 : 0x02;
      payload.push(...encodeStringBytes(exp.name), kindByte, ...encodeU32(exp.index));
    }
    pushSection(7, 'Export', payload);
  }

  if (startRef !== null) {
    const startIdx = resolveIndex(funcMap, totalFuncs, startRef, 'func');
    pushSection(8, 'Start', encodeU32(startIdx));
  }

  if (codeBodies.length > 0) {
    const payload = [...encodeU32(codeBodies.length)];
    for (const body of codeBodies) {
      payload.push(...encodeU32(body.length), ...body);
    }
    pushSection(10, 'Code', payload);
  }

  if (dataSegments.length > 0) {
    const payload = [...encodeU32(dataSegments.length)];
    for (const seg of dataSegments) {
      payload.push(0x00, 0x41, ...encodeS32(seg.offset), 0x0b, ...encodeU32(seg.bytes.length), ...seg.bytes);
    }
    pushSection(11, 'Data', payload);
  }

  const wasm = new Uint8Array(output);
  return {
    wasm,
    byteLength: wasm.length,
    sections,
    imports: allImports,
    exports: exportsList,
    compileMs: Number((performance.now() - t0).toFixed(3)),
  };
}

function compileFunctionBody(fn, funcMap, totalFuncs) {
  const localMap = new Map();
  let localCount = 0;
  for (const p of fn.params) {
    if (p.name) localMap.set(p.name, localCount);
    localCount++;
  }
  for (const l of fn.locals) {
    if (l.name) localMap.set(l.name, localCount);
    localCount++;
  }

  // Run-length encode local declarations
  const localRuns = [];
  for (const l of fn.locals) {
    if (localRuns.length > 0 && localRuns[localRuns.length - 1].type === l.type) {
      localRuns[localRuns.length - 1].count++;
    } else {
      localRuns.push({ count: 1, type: l.type });
    }
  }

  const code = [];
  const labelStack = [{ kind: 'func', id: null }];

  function resolveLocal(token) {
    return resolveIndex(localMap, localCount, token, 'local');
  }

  function parseBlockHeader(nodes, startIdx) {
    let idx = startIdx;
    let labelId = null;
    let blockType = BLOCK_VOID;
    if (idx < nodes.length && isAtom(nodes[idx]) && nodes[idx].value.startsWith('$')) {
      labelId = nodes[idx].value;
      idx++;
    }
    if (idx < nodes.length && isList(nodes[idx]) && isAtom(nodes[idx][0], 'result')) {
      if (nodes[idx].length !== 2) {
        throw new WatCompileError('Block `(result ...)` currently supports 1 value type', nodes[idx]);
      }
      blockType = parseValueType(nodes[idx][1]);
      idx++;
    }
    return { labelId, blockType, nextIdx: idx };
  }

  function parseMemArg(nodes, idx, defaultAlign, isFlat) {
    let offset = 0;
    let align = defaultAlign;
    while (idx < nodes.length && isAtom(nodes[idx])) {
      const val = nodes[idx].value;
      if (val.startsWith('offset=')) {
        offset = Number(val.slice(7));
        if (!Number.isInteger(offset) || offset < 0) {
          throw new WatCompileError(`Invalid memory offset \`${val}\``, nodes[idx]);
        }
        idx++;
      } else if (val.startsWith('align=')) {
        const alignBytes = Number(val.slice(6));
        if (!Number.isInteger(alignBytes) || alignBytes <= 0 || (alignBytes & (alignBytes - 1)) !== 0) {
          throw new WatCompileError(`Invalid power-of-2 alignment \`${val}\``, nodes[idx]);
        }
        align = Math.log2(alignBytes);
        idx++;
      } else {
        if (isFlat) break;
        break;
      }
    }
    return { align, offset, nextIdx: idx };
  }

  function emitInstruction(opName, opNode, immNodes) {
    if (opName in SIMPLE_OPCODES) {
      code.push(SIMPLE_OPCODES[opName]);
      return;
    }
    if (opName in MEM_OPCODES) {
      const info = MEM_OPCODES[opName];
      const { align, offset } = parseMemArg(immNodes, 0, info.defaultAlign, false);
      code.push(info.opcode, ...encodeU32(align), ...encodeU32(offset));
      return;
    }
    if (opName === 'memory.size') {
      code.push(0x3f, 0x00);
      return;
    }
    if (opName === 'memory.grow') {
      code.push(0x40, 0x00);
      return;
    }
    if (opName === 'i32.const') {
      code.push(0x41, ...encodeS32(parseIntLiteral(immNodes[0], 32)));
      return;
    }
    if (opName === 'i64.const') {
      code.push(0x42, ...encodeS64(parseIntLiteral(immNodes[0], 64)));
      return;
    }
    if (opName === 'f32.const') {
      code.push(0x43, ...encodeF32(parseFloatLiteral(immNodes[0])));
      return;
    }
    if (opName === 'f64.const') {
      code.push(0x44, ...encodeF64(parseFloatLiteral(immNodes[0])));
      return;
    }
    if (opName === 'local.get' || opName === 'get_local') {
      code.push(0x20, ...encodeU32(resolveLocal(immNodes[0])));
      return;
    }
    if (opName === 'local.set' || opName === 'set_local') {
      code.push(0x21, ...encodeU32(resolveLocal(immNodes[0])));
      return;
    }
    if (opName === 'local.tee' || opName === 'tee_local') {
      code.push(0x22, ...encodeU32(resolveLocal(immNodes[0])));
      return;
    }
    if (opName === 'call') {
      code.push(0x10, ...encodeU32(resolveIndex(funcMap, totalFuncs, immNodes[0], 'func')));
      return;
    }
    if (opName === 'br') {
      code.push(0x0c, ...encodeU32(resolveLabelDepth(labelStack, immNodes[0])));
      return;
    }
    if (opName === 'br_if') {
      code.push(0x0d, ...encodeU32(resolveLabelDepth(labelStack, immNodes[0])));
      return;
    }
    throw new WatCompileError(`Unsupported instruction \`${opName}\``, opNode);
  }

  function immediateArity(opName) {
    if (
      opName === 'i32.const' ||
      opName === 'i64.const' ||
      opName === 'f32.const' ||
      opName === 'f64.const' ||
      opName === 'local.get' ||
      opName === 'get_local' ||
      opName === 'local.set' ||
      opName === 'set_local' ||
      opName === 'local.tee' ||
      opName === 'tee_local' ||
      opName === 'call' ||
      opName === 'br' ||
      opName === 'br_if'
    ) {
      return 1;
    }
    return 0;
  }

  function emitFolded(list) {
    if (list.length === 0) {
      throw new WatCompileError('Empty S-expression in function body', list);
    }
    const opNode = list[0];
    const opName = expectAtom(opNode, 'Expected opcode at start of S-expression');

    if (opName === 'block' || opName === 'loop') {
      const hdr = parseBlockHeader(list, 1);
      labelStack.push({ kind: opName, id: hdr.labelId });
      code.push(opName === 'block' ? 0x02 : 0x03, hdr.blockType);
      emitSequence(list.slice(hdr.nextIdx));
      labelStack.pop();
      code.push(0x0b);
      return;
    }

    if (opName === 'if') {
      const hdr = parseBlockHeader(list, 1);
      let idx = hdr.nextIdx;
      const condExprs = [];
      while (idx < list.length && !(isList(list[idx]) && isAtom(list[idx][0], 'then'))) {
        condExprs.push(list[idx]);
        idx++;
      }
      if (idx >= list.length) {
        throw new WatCompileError('Folded `(if ...)` requires `(then ...)` branch', list);
      }
      emitSequence(condExprs);
      labelStack.push({ kind: 'if', id: hdr.labelId });
      code.push(0x04, hdr.blockType);
      const thenNode = list[idx++];
      emitSequence(thenNode.slice(1));
      if (idx < list.length) {
        const elseNode = list[idx++];
        if (!isList(elseNode) || !isAtom(elseNode[0], 'else')) {
          throw new WatCompileError('Expected `(else ...)` after `(then ...)`', elseNode);
        }
        code.push(0x05);
        emitSequence(elseNode.slice(1));
      }
      if (idx !== list.length) {
        throw new WatCompileError('Unexpected trailing nodes inside `(if ...)`', list[idx]);
      }
      labelStack.pop();
      code.push(0x0b);
      return;
    }

    // Standard folded expression: (op imms... childExprs...)
    let idx = 1;
    const immNodes = [];
    if (opName in MEM_OPCODES) {
      while (
        idx < list.length &&
        isAtom(list[idx]) &&
        (list[idx].value.startsWith('offset=') || list[idx].value.startsWith('align='))
      ) {
        immNodes.push(list[idx++]);
      }
    } else {
      const count = immediateArity(opName);
      for (let k = 0; k < count; k++) {
        if (idx >= list.length || isList(list[idx])) {
          throw new WatCompileError(`Instruction \`${opName}\` expects immediate operand`, opNode);
        }
        immNodes.push(list[idx++]);
      }
    }

    // Emit nested operand S-expressions first, then the parent opcode
    emitSequence(list.slice(idx));
    emitInstruction(opName, opNode, immNodes);
  }

  function emitSequence(nodes) {
    let idx = 0;
    while (idx < nodes.length) {
      const node = nodes[idx];
      if (isList(node)) {
        emitFolded(node);
        idx++;
        continue;
      }
      const opName = expectAtom(node, 'Expected instruction or folded S-expression');
      idx++;
      if (opName === 'block' || opName === 'loop' || opName === 'if') {
        const hdr = parseBlockHeader(nodes, idx);
        idx = hdr.nextIdx;
        labelStack.push({ kind: opName, id: hdr.labelId });
        const byte = opName === 'block' ? 0x02 : opName === 'loop' ? 0x03 : 0x04;
        code.push(byte, hdr.blockType);
        continue;
      }
      if (opName === 'else') {
        code.push(0x05);
        continue;
      }
      if (opName === 'end') {
        let endLabel = null;
        if (idx < nodes.length && isAtom(nodes[idx]) && nodes[idx].value.startsWith('$')) {
          endLabel = nodes[idx];
          idx++;
        }
        if (labelStack.length <= 1) {
          throw new WatCompileError('Unexpected `end` outside block/loop/if', node);
        }
        const popped = labelStack.pop();
        if (endLabel && popped.id !== endLabel.value) {
          throw new WatCompileError(
            `Mismatched \`end ${endLabel.value}\` (expected ${popped.id || 'unlabeled block'})`,
            endLabel
          );
        }
        code.push(0x0b);
        continue;
      }
      if (opName in MEM_OPCODES) {
        const immNodes = [];
        while (
          idx < nodes.length &&
          isAtom(nodes[idx]) &&
          (nodes[idx].value.startsWith('offset=') || nodes[idx].value.startsWith('align='))
        ) {
          immNodes.push(nodes[idx++]);
        }
        emitInstruction(opName, node, immNodes);
        continue;
      }
      const count = immediateArity(opName);
      const immNodes = [];
      for (let k = 0; k < count; k++) {
        if (idx >= nodes.length) {
          throw new WatCompileError(`Instruction \`${opName}\` missing operand`, node);
        }
        immNodes.push(nodes[idx++]);
      }
      emitInstruction(opName, node, immNodes);
    }
  }

  emitSequence(fn.body);
  if (labelStack.length !== 1) {
    throw new WatCompileError('Unclosed `block`/`loop`/`if` in function body', fn.node);
  }
  code.push(0x0b);

  const header = [...encodeU32(localRuns.length)];
  for (const run of localRuns) {
    header.push(...encodeU32(run.count), run.type);
  }
  return [...header, ...code];
}
