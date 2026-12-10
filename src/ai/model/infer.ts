import weights from './weights.json';
import type { DecisionOption, DecisionRequest } from '../../engine/decisions';
import type { Card, CardKind, Color } from '../../engine/types';
import type { PlayerView } from '../../engine/view';
import { moveFeatures } from '../moveFeatures';

export const CARD_KINDS: readonly CardKind[] = [
  'num', 'counter', 'ban', 'dodge', 'plus2', 'plus4', 'discardAll',
  'wild6', 'wild10', 'parry4', 'parry8', 'verdict', 'wildDiscard', 'lastStand', 'deathEye',
];
export const COLORS: readonly Color[] = ['R', 'Y', 'G', 'B'];
const ACTION_TYPES = ['play', 'respond', 'color', 'save', 'confirm', 'target', 'react', 'other'] as const;
const OPTION_KEYS = [
  'R', 'Y', 'G', 'B', 'yes', 'no', 'take', 'pass', 'mercy', 'deathEye',
  'lastStand', 'play', 'respond', 'reactCard', 'target', 'other',
] as const;

export interface LayerWeights {
  readonly weights: readonly (readonly number[])[];
  readonly bias: readonly number[];
  readonly normWeight: readonly number[];
  readonly normBias: readonly number[];
}

export interface ModelWeights {
  readonly version: 2;
  readonly stateSize: number;
  readonly optionSize: number;
  readonly hiddenSize: 128;
  readonly stateLayers: readonly LayerWeights[];
  readonly optionLayers: readonly LayerWeights[];
  readonly fusion: LayerWeights;
  readonly policy: { readonly weights: readonly number[]; readonly bias: number };
  readonly value: { readonly weights: readonly number[]; readonly bias: number };
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface PolicyValuePrediction {
  readonly logits: readonly number[];
  readonly policy: readonly number[];
  readonly value: number;
  readonly valueLogit: number;
}

const deployedWeights = weights as unknown as ModelWeights;
export const STATE_FEATURES = deployedWeights.stateSize;
export const OPTION_FEATURES = deployedWeights.optionSize;
export const MODEL_FEATURES = STATE_FEATURES + OPTION_FEATURES;

function normalise(value: number, scale: number): number {
  return Math.max(-1, Math.min(1, value / scale));
}

function pushOneHot(values: number[], index: number, length: number): void {
  for (let i = 0; i < length; i += 1) values.push(i === index ? 1 : 0);
}

function pushCard(values: number[], card: Card | undefined): void {
  pushOneHot(values, card ? CARD_KINDS.indexOf(card.kind) : -1, CARD_KINDS.length);
  pushOneHot(values, card?.color ? COLORS.indexOf(card.color) : -1, COLORS.length);
  pushOneHot(values, card?.value !== null && card?.value !== undefined ? card.value : -1, 11);
}

export function encodeState(view: PlayerView): number[] {
  const result: number[] = [];
  pushOneHot(result, COLORS.indexOf(view.currentColor), COLORS.length);
  if (typeof view.currentSymbol === 'number') {
    pushOneHot(result, view.currentSymbol, 11);
    pushOneHot(result, -1, CARD_KINDS.length);
  } else {
    pushOneHot(result, -1, 11);
    pushOneHot(result, CARD_KINDS.indexOf(view.currentSymbol), CARD_KINDS.length);
  }
  result.push(
    normalise(view.hand.length, 20), normalise(view.killLine, 40), normalise(view.drawCount, 110),
    normalise(view.discardCount, 110), normalise(view.publicPool, 6), normalise(view.evilPot, 6),
    normalise(view.normalTurns, view.turnCap || 120), normalise(view.turnCap, 120),
    normalise(view.chain?.total ?? 0, 40), view.direction,
  );
  result.push(view.chain?.locked ? 1 : 0);
  pushOneHot(result, view.chain?.verdictColor ? COLORS.indexOf(view.chain.verdictColor) : -1, COLORS.length);
  const colorCounts = [0, 0, 0, 0];
  const kindCounts = Array<number>(CARD_KINDS.length).fill(0);
  for (const card of view.hand) {
    if (card.color) colorCounts[COLORS.indexOf(card.color)] += 1;
    kindCounts[CARD_KINDS.indexOf(card.kind)] += 1;
  }
  for (const count of colorCounts) result.push(normalise(count, 10));
  for (const count of kindCounts) result.push(normalise(count, 8));
  for (let seat = 0; seat < 6; seat += 1) {
    const item = view.seats[seat];
    result.push(
      normalise(item?.handCount ?? 0, 20), item?.alive ? 1 : 0,
      normalise(item?.coins ?? 0, 3), item?.bet === null || item?.bet === undefined ? 0 : 1,
    );
  }
  result.push(normalise(view.seat ?? 0, 5), normalise(view.current - (view.seat ?? 0), 5));
  if (result.length !== STATE_FEATURES) throw new Error('模型状态特征长度错误: ' + result.length);
  return result;
}

function optionActionIndex(request: DecisionRequest): number {
  const index = ACTION_TYPES.indexOf(request.type as (typeof ACTION_TYPES)[number]);
  return index < 0 ? ACTION_TYPES.length - 1 : index;
}

function optionCards(option: DecisionOption, view: PlayerView): { card?: Card; carry?: Card } {
  if (!('cardId' in option) || option.cardId === null) return {};
  const card = view.hand.find(item => item.id === option.cardId);
  const carryId = 'carryId' in option ? option.carryId : null;
  const carry = carryId === null || carryId === undefined ? undefined : view.hand.find(item => item.id === carryId);
  return { card, carry };
}

function optionKeyIndex(request: DecisionRequest, option: DecisionOption): number {
  if (request.type === 'color' && COLORS.includes(option.key as Color)) return COLORS.indexOf(option.key as Color);
  if (request.type === 'confirm' && (option.key === 'yes' || option.key === 'no')) return option.key === 'yes' ? 4 : 5;
  if (option.key === 'take') return 6;
  if (option.key === 'pass') return 7;
  if (request.type === 'save' && option.key === 'mercy') return 8;
  if (request.type === 'save' && option.key === 'deathEye') return 9;
  if (request.type === 'save' && option.key === 'lastStand') return 10;
  if (request.type === 'play') return 11;
  if (request.type === 'respond') return 12;
  if (request.type === 'react' && option.key.startsWith('card:')) return 13;
  if (request.type === 'target') return 14;
  return OPTION_KEYS.length - 1;
}

export function encodeOption(request: DecisionRequest, option: DecisionOption, view: PlayerView): number[] {
  const result: number[] = [];
  pushOneHot(result, optionActionIndex(request), ACTION_TYPES.length);
  pushOneHot(result, optionKeyIndex(request, option), OPTION_KEYS.length);
  const { card, carry } = optionCards(option, view);
  pushCard(result, card);
  pushCard(result, carry);
  result.push(option.key === 'take' ? 1 : 0);
  let targetCount = 0;
  if (request.type === 'target' && 'seat' in option && typeof option.seat === 'number') {
    targetCount = view.seats[option.seat]?.handCount ?? 0;
  }
  result.push(normalise(targetCount, 20));
  result.push(...moveFeatures(request, option, view));
  if (result.length !== OPTION_FEATURES) throw new Error('模型选项特征长度错误: ' + result.length);
  return result;
}

export function makeModelInput(request: DecisionRequest, option: DecisionOption, view: PlayerView): number[] {
  return [...encodeState(view), ...encodeOption(request, option, view)];
}

function gelu(value: number): number {
  return 0.5 * value * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * (value + 0.044715 * value ** 3)));
}

function dot(weights: readonly number[], input: readonly number[], bias: number, offset = 0) {
  let sum = bias;
  for (let i = 0; i < input.length; i++) sum += weights[offset + i] * input[i];
  return sum;
}

function activate(layer: LayerWeights, output: number[]) {
  const mean = output.reduce((sum, value) => sum + value, 0) / output.length;
  let variance = 0;
  for (const value of output) variance += (value - mean) ** 2;
  const scale = 1 / Math.sqrt(variance / output.length + 1e-5);
  for (let i = 0; i < output.length; i++) {
    output[i] = gelu((output[i] - mean) * scale * layer.normWeight[i] + layer.normBias[i]);
  }
  return output;
}

function encodeBranch(input: readonly number[], layers: readonly LayerWeights[]) {

  const indices: number[] = [];
  for (let i = 0; i < input.length; i++) if (input[i] !== 0) indices.push(i);
  const first = layers[0];
  let hidden = activate(first, first.weights.map((row, r) => {
    let sum = first.bias[r];
    for (const i of indices) sum += row[i] * input[i];
    return sum;
  }));
  for (const layer of layers.slice(1)) {
    hidden = activate(layer, layer.weights.map((row, r) => dot(row, hidden, layer.bias[r])));
  }
  return hidden;
}

function softmax(logits: readonly number[]): number[] {
  const high = Math.max(...logits);
  const exp = logits.map(value => Math.exp(value - high));
  const total = exp.reduce((sum, value) => sum + value, 0) || 1;
  return exp.map(value => value / total);
}

export function guide(state: readonly number[], options: readonly (readonly number[])[],
  model: ModelWeights = deployedWeights): PolicyValuePrediction {
  if (state.length !== model.stateSize) throw new Error('模型 state 特征长度错误');
  const stateEmbedding = encodeBranch(state, model.stateLayers);

  const shared = options.length
    ? model.fusion.weights.map((row, r) => dot(row, stateEmbedding, model.fusion.bias[r])) : [];
  const logits = options.map(option => {
    if (option.length !== model.optionSize) throw new Error('模型 option 特征长度错误');
    const optionEmbedding = encodeBranch(option, model.optionLayers);
    const fused = model.fusion.weights.map((row, r) => dot(row, optionEmbedding, shared[r], stateEmbedding.length));
    return dot(model.policy.weights, activate(model.fusion, fused), model.policy.bias);
  });
  const policy = softmax(logits);
  const valueLogit = dot(model.value.weights, stateEmbedding, model.value.bias);
  return { logits, policy, value: 1 / (1 + Math.exp(-valueLogit)), valueLogit };
}

export function infer(input: readonly number[], model: ModelWeights = deployedWeights): number {
  if (input.length !== model.stateSize + model.optionSize) throw new Error('模型输入长度错误: ' + input.length);
  return guide(input.slice(0, model.stateSize), [input.slice(model.stateSize)], model).logits[0];
}

export type ScoredRequest = Extract<DecisionRequest, {
  type: 'play' | 'respond' | 'color' | 'save' | 'confirm' | 'target' | 'react'
}>;

export function scoreOptions(request: ScoredRequest, view: PlayerView,
  model: ModelWeights = deployedWeights): Array<{ option: DecisionOption; score: number }> {
  const result = guide(encodeState(view), request.options.map(option => encodeOption(request, option, view)), model);
  return request.options.map((option, index) => ({ option, score: result.logits[index] }));
}

export function rankOptions(request: ScoredRequest, view: PlayerView,
  model: ModelWeights = deployedWeights): Array<{ option: DecisionOption; score: number }> {
  return scoreOptions(request, view, model).sort((a, b) => b.score - a.score);
}

export function modelGuide(request: ScoredRequest, view: PlayerView,
  model: ModelWeights = deployedWeights): PolicyValuePrediction {
  return guide(encodeState(view), request.options.map(option => encodeOption(request, option, view)), model);
}

export const MODEL_METADATA = deployedWeights.metadata ?? {};
