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

export interface WatMetrics {
  watBytes: number;
  watEstTokens: number;
  jsBytes: number;
  jsEstTokens: number;
}

export const WAT_PRESETS: WatPreset[];
export function getPreset(id: string): WatPreset | undefined;
export function runJsReference(id: string, input: number | string, config?: Partial<WatSpecConfig>): number;
export function generateWatFromSpec(config: WatSpecConfig): {
  id: string;
  title: string;
  exportName: string;
  wat: string;
  jsDisplay: string;
  testInputs: number[];
  raceInput: number;
  raceIterations: number;
  spec: WatSpecConfig;
};
export function estimateMetrics(watSource: string, jsSource: string): WatMetrics;
export function injectSemanticBug(watSource: string): string;
