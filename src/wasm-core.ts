export const WAT_SOURCE = `(module
  ;; 64 KiB linear memory:
  ;;   0x00..0x13 : output metrics (bytes, words, lines, headings, fnv1a)
  ;;   0x0100+    : streamed UTF-8 token buffer written by browser
  (memory (export "memory") 1)

  ;; Scans UTF-8 bytes at [ptr, ptr+len), stores 5 i32 metrics at offset 0..16,
  ;; and returns word count.
  (func (export "analyze_utf8") (param $ptr i32) (param $len i32) (result i32)
    (local $i i32) (local $words i32) (local $lines i32)
    (local $headings i32) (local $in_word i32) (local $line_start i32)
    (local $hash i32) (local $ch i32) (local $is_ws i32)
    (if (i32.gt_s (local.get $len) (i32.const 0))
      (then (local.set $lines (i32.const 1))))
    (local.set $line_start (i32.const 1))
    (local.set $hash (i32.const -2128831035)) ;; FNV-1a offset basis 0x811c9dc5
    (block $exit
      (loop $step
        (br_if $exit (i32.ge_u (local.get $i) (local.get $len)))
        (local.set $ch (i32.load8_u (i32.add (local.get $ptr) (local.get $i))))
        (local.set $hash
          (i32.mul (i32.xor (local.get $hash) (local.get $ch)) (i32.const 16777619)))
        (if (i32.and (local.get $line_start) (i32.eq (local.get $ch) (i32.const 35)))
          (then (local.set $headings (i32.add (local.get $headings) (i32.const 1)))))
        (if (i32.eq (local.get $ch) (i32.const 10))
          (then
            (local.set $lines (i32.add (local.get $lines) (i32.const 1)))
            (local.set $line_start (i32.const 1)))
          (else (local.set $line_start (i32.const 0))))
        (local.set $is_ws (i32.le_u (local.get $ch) (i32.const 32)))
        (if (local.get $is_ws)
          (then (local.set $in_word (i32.const 0)))
          (else
            (if (i32.eqz (local.get $in_word))
              (then
                (local.set $words (i32.add (local.get $words) (i32.const 1)))
                (local.set $in_word (i32.const 1))))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $step)))
    (i32.store (i32.const 0) (local.get $len))
    (i32.store (i32.const 4) (local.get $words))
    (i32.store (i32.const 8) (local.get $lines))
    (i32.store (i32.const 12) (local.get $headings))
    (i32.store (i32.const 16) (local.get $hash))
    (local.get $words))

  ;; Returns first differing byte index across two buffers, or -1 if equal.
  (func (export "diff_prefix")
    (param $ptrA i32) (param $lenA i32) (param $ptrB i32) (param $lenB i32) (result i32)
    (local $i i32) (local $min i32)
    (local.set $min
      (if (result i32) (i32.lt_u (local.get $lenA) (local.get $lenB))
        (then (local.get $lenA))
        (else (local.get $lenB))))
    (block $done
      (loop $cmp
        (br_if $done (i32.ge_u (local.get $i) (local.get $min)))
        (if (i32.ne
              (i32.load8_u (i32.add (local.get $ptrA) (local.get $i)))
              (i32.load8_u (i32.add (local.get $ptrB) (local.get $i))))
          (then (return (local.get $i))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $cmp)))
    (if (result i32) (i32.ne (local.get $lenA) (local.get $lenB))
      (then (local.get $min))
      (else (i32.const -1)))))
`;

function u32(value: number): number[] {
  let v = value >>> 0;
  const out: number[] = [];
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function s32(value: number): number[] {
  let v = value | 0;
  const out: number[] = [];
  while (true) {
    const b = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)) {
      out.push(b);
      break;
    }
    out.push(b | 0x80);
  }
  return out;
}

function str(text: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(text));
  return [...u32(bytes.length), ...bytes];
}

function section(id: number, payload: number[]): number[] {
  return [id, ...u32(payload.length), ...payload];
}

const OP_END = 0x0b;
const OP_BLOCK = 0x02;
const OP_LOOP = 0x03;
const OP_IF = 0x04;
const OP_ELSE = 0x05;
const OP_BR = 0x0c;
const OP_BR_IF = 0x0d;
const OP_RETURN = 0x0f;
const OP_LOCAL_GET = 0x20;
const OP_LOCAL_SET = 0x21;
const OP_I32_LOAD8_U = 0x2d;
const OP_I32_STORE = 0x36;
const OP_I32_CONST = 0x41;
const OP_I32_EQZ = 0x45;
const OP_I32_EQ = 0x46;
const OP_I32_NE = 0x47;
const OP_I32_LT_U = 0x49;
const OP_I32_GT_S = 0x4a;
const OP_I32_LE_U = 0x4d;
const OP_I32_GE_U = 0x4f;
const OP_I32_ADD = 0x6a;
const OP_I32_MUL = 0x6c;
const OP_I32_AND = 0x71;
const OP_I32_XOR = 0x73;
const TYPE_VOID = 0x40;
const TYPE_I32 = 0x7f;

export function buildStreamCoreWasm(): Uint8Array {
  // Type Section: (i32, i32)->i32 and (i32, i32, i32, i32)->i32
  const typeSec = section(1, [
    ...u32(2),
    0x60, 2, TYPE_I32, TYPE_I32, 1, TYPE_I32,
    0x60, 4, TYPE_I32, TYPE_I32, TYPE_I32, TYPE_I32, 1, TYPE_I32,
  ]);

  // Function Section: func 0 -> type 0, func 1 -> type 1
  const funcSec = section(3, [...u32(2), 0, 1]);

  // Memory Section: 1 page min
  const memSec = section(5, [...u32(1), 0x00, ...u32(1)]);

  // Export Section
  const exportSec = section(7, [
    ...u32(3),
    ...str("memory"), 0x02, 0,
    ...str("analyze_utf8"), 0x00, 0,
    ...str("diff_prefix"), 0x00, 1,
  ]);

  // Func 0: analyze_utf8(0: ptr, 1: len) + 9 i32 locals (2..10)
  const f0Body = [
    ...u32(1), ...u32(9), TYPE_I32,
    OP_LOCAL_GET, 1, OP_I32_CONST, ...s32(0), OP_I32_GT_S, OP_IF, TYPE_VOID,
      OP_I32_CONST, ...s32(1), OP_LOCAL_SET, 4,
    OP_END,
    OP_I32_CONST, ...s32(1), OP_LOCAL_SET, 7,
    OP_I32_CONST, ...s32(-2128831035), OP_LOCAL_SET, 8,
    OP_BLOCK, TYPE_VOID,
      OP_LOOP, TYPE_VOID,
        OP_LOCAL_GET, 2, OP_LOCAL_GET, 1, OP_I32_GE_U, OP_BR_IF, 1,
        OP_LOCAL_GET, 0, OP_LOCAL_GET, 2, OP_I32_ADD, OP_I32_LOAD8_U, 0, 0, OP_LOCAL_SET, 9,
        OP_LOCAL_GET, 8, OP_LOCAL_GET, 9, OP_I32_XOR, OP_I32_CONST, ...s32(16777619), OP_I32_MUL, OP_LOCAL_SET, 8,
        OP_LOCAL_GET, 7, OP_LOCAL_GET, 9, OP_I32_CONST, ...s32(35), OP_I32_EQ, OP_I32_AND, OP_IF, TYPE_VOID,
          OP_LOCAL_GET, 5, OP_I32_CONST, ...s32(1), OP_I32_ADD, OP_LOCAL_SET, 5,
        OP_END,
        OP_LOCAL_GET, 9, OP_I32_CONST, ...s32(10), OP_I32_EQ, OP_IF, TYPE_VOID,
          OP_LOCAL_GET, 4, OP_I32_CONST, ...s32(1), OP_I32_ADD, OP_LOCAL_SET, 4,
          OP_I32_CONST, ...s32(1), OP_LOCAL_SET, 7,
        OP_ELSE,
          OP_I32_CONST, ...s32(0), OP_LOCAL_SET, 7,
        OP_END,
        OP_LOCAL_GET, 9, OP_I32_CONST, ...s32(32), OP_I32_LE_U, OP_LOCAL_SET, 10,
        OP_LOCAL_GET, 10, OP_IF, TYPE_VOID,
          OP_I32_CONST, ...s32(0), OP_LOCAL_SET, 6,
        OP_ELSE,
          OP_LOCAL_GET, 6, OP_I32_EQZ, OP_IF, TYPE_VOID,
            OP_LOCAL_GET, 3, OP_I32_CONST, ...s32(1), OP_I32_ADD, OP_LOCAL_SET, 3,
            OP_I32_CONST, ...s32(1), OP_LOCAL_SET, 6,
          OP_END,
        OP_END,
        OP_LOCAL_GET, 2, OP_I32_CONST, ...s32(1), OP_I32_ADD, OP_LOCAL_SET, 2,
        OP_BR, 0,
      OP_END,
    OP_END,
    OP_I32_CONST, ...s32(0), OP_LOCAL_GET, 1, OP_I32_STORE, 2, 0,
    OP_I32_CONST, ...s32(4), OP_LOCAL_GET, 3, OP_I32_STORE, 2, 0,
    OP_I32_CONST, ...s32(8), OP_LOCAL_GET, 4, OP_I32_STORE, 2, 0,
    OP_I32_CONST, ...s32(12), OP_LOCAL_GET, 5, OP_I32_STORE, 2, 0,
    OP_I32_CONST, ...s32(16), OP_LOCAL_GET, 8, OP_I32_STORE, 2, 0,
    OP_LOCAL_GET, 3,
    OP_END,
  ];

  // Func 1: diff_prefix(0: ptrA, 1: lenA, 2: ptrB, 3: lenB) + 2 i32 locals (4: i, 5: min)
  const f1Body = [
    ...u32(1), ...u32(2), TYPE_I32,
    OP_LOCAL_GET, 1, OP_LOCAL_GET, 3, OP_I32_LT_U, OP_IF, TYPE_I32,
      OP_LOCAL_GET, 1,
    OP_ELSE,
      OP_LOCAL_GET, 3,
    OP_END,
    OP_LOCAL_SET, 5,
    OP_BLOCK, TYPE_VOID,
      OP_LOOP, TYPE_VOID,
        OP_LOCAL_GET, 4, OP_LOCAL_GET, 5, OP_I32_GE_U, OP_BR_IF, 1,
        OP_LOCAL_GET, 0, OP_LOCAL_GET, 4, OP_I32_ADD, OP_I32_LOAD8_U, 0, 0,
        OP_LOCAL_GET, 2, OP_LOCAL_GET, 4, OP_I32_ADD, OP_I32_LOAD8_U, 0, 0,
        OP_I32_NE, OP_IF, TYPE_VOID,
          OP_LOCAL_GET, 4, OP_RETURN,
        OP_END,
        OP_LOCAL_GET, 4, OP_I32_CONST, ...s32(1), OP_I32_ADD, OP_LOCAL_SET, 4,
        OP_BR, 0,
      OP_END,
    OP_END,
    OP_LOCAL_GET, 1, OP_LOCAL_GET, 3, OP_I32_NE, OP_IF, TYPE_I32,
      OP_LOCAL_GET, 5,
    OP_ELSE,
      OP_I32_CONST, ...s32(-1),
    OP_END,
    OP_END,
  ];

  const codeSec = section(10, [
    ...u32(2),
    ...u32(f0Body.length), ...f0Body,
    ...u32(f1Body.length), ...f1Body,
  ]);

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSec,
    ...funcSec,
    ...memSec,
    ...exportSec,
    ...codeSec,
  ]);
}
