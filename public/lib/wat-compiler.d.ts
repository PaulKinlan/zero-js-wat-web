export interface WasmSectionInfo {
  id: number;
  name: string;
  start: number;
  end: number;
  length: number;
}

export interface WasmCompileResult {
  wasm: Uint8Array;
  byteLength: number;
  sections: WasmSectionInfo[];
  imports: Array<{ module: string; name: string; kind: 'func' | 'memory' | 'global' }>;
  exports: Array<{ name: string; kind: 'func' | 'memory' | 'global'; index: number }>;
  compileMs: number;
}

export interface WatToken {
  type: 'lparen' | 'rparen' | 'string' | 'atom';
  value: string;
  line: number;
  col: number;
}

export type WatSExpr = WatToken | WatSExprList;
export interface WatSExprList extends Array<WatSExpr> {
  line?: number;
  col?: number;
}

export class WatCompileError extends Error {
  line?: number;
  col?: number;
}

export function tokenizeWat(source: string): WatToken[];
export function parseWatSExpr(source: string): WatSExprList[];
export function compileWat(source: string): WasmCompileResult;
