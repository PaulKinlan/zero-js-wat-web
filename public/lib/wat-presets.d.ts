export interface WatPreset {
  id: string;
  title: string;
  question: string;
  summary: string;
  exportName: string;
  kind: 'scalar-i32' | 'memory-bytes' | 'dom-import' | 'memory-f64';
  wat: string;
  jsDisplay: string;
  testInputs: Array<number | string>;
  raceInput: number;
  raceIterations: number;
}

export interface WatSpecConfig {
  algorithm: 'sum-squares' | 'xor-checksum' | 'threshold-count' | 'collatz-steps';
  factor: number;
  modulo: number;
}

export interface DomPaintEvent {
  index: number;
  heightPx: number;
  band: number;
}

export interface DomTraceComparison {
  matched: boolean;
  expectedCount: number;
  actualCount: number;
  firstMismatch: string | null;
}

export interface JsReferenceConfig extends Partial<WatSpecConfig> {
  seed?: number;
  paintBar?: (index: number, heightPx: number, band: number) => void;
}

export interface WatMetrics {
  watBytes: number;
  watEstTokens: number;
  jsBytes: number;
  jsEstTokens: number;
}

export interface SynthesizedWatItem {
  id: string;
  title: string;
  exportName: string;
  wat: string;
  jsDisplay: string;
  testInputs: number[];
  raceInput: number;
  raceIterations: number;
  spec: WatSpecConfig;
}

export const DOM_BATCHED_COMMAND_BUFFER_WAT: string;
export const WAT_PRESETS: WatPreset[];
export function getPreset(id: string): WatPreset | undefined;
export function runJsReference(
  id: string,
  input: number | string | Uint8Array,
  config?: JsReferenceConfig
): number;
export function compareDomTraces(
  expected: DomPaintEvent[],
  actual: DomPaintEvent[]
): DomTraceComparison;
export function createFastJsRaceRunner(
  id: string,
  config?: JsReferenceConfig
): (input: any) => number;
export function generateWatFromSpec(config: WatSpecConfig): SynthesizedWatItem;
export function estimateMetrics(watSource: string, jsSource: string): WatMetrics;
export function injectDomOnlyBug(watSource: string): string;
export function injectSemanticBug(watSource: string): string;
