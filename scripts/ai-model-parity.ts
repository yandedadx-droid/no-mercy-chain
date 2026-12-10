import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { guide, type ModelWeights } from '../src/ai/model/infer';

interface ParityGroup {
  readonly game: number;
  readonly requestId?: number;
  readonly state: number[];
  readonly options: number[][];
  readonly pythonLogits: number[];
  readonly pythonValueLogit: number;
}

const { values } = parseArgs({ options: {
  expected: { type: 'string' },
  output: { type: 'string' },
  tolerance: { type: 'string', default: '0.0001' },
} });
if (!values.expected || !values.output) throw new Error('--expected、--output 均为必填');
const expectedPath = resolve(values.expected);
const expected = JSON.parse(readFileSync(expectedPath, 'utf8')) as {
  weights: string;
  data: string;
  groupCount: number;
  candidateCount: number;
  groups: ParityGroup[];
};
const model = JSON.parse(readFileSync(resolve(expected.weights), 'utf8')) as ModelWeights;
const errors: number[] = [];
for (const group of expected.groups) {
  const result = guide(group.state, group.options, model);
  for (let index = 0; index < group.options.length; index += 1) {
    errors.push(Math.abs(result.logits[index] - group.pythonLogits[index]));
  }
  errors.push(Math.abs(result.valueLogit - group.pythonValueLogit));
}
if (!errors.length) throw new Error('parity 文件没有候选项');
const sorted = [...errors].sort((left, right) => left - right);
const tolerance = Number(values.tolerance ?? '0.0001');
const result = {
  expected: expectedPath,
  weights: expected.weights,
  data: expected.data,
  groupCount: expected.groupCount,
  candidateCount: expected.candidateCount,
  checkedValues: errors.length - expected.candidateCount,
  maxAbsoluteError: Math.max(...errors),
  p95AbsoluteError: sorted[Math.ceil(sorted.length * 0.95) - 1],
  tolerance,
  passed: Math.max(...errors) < tolerance,
};
writeFileSync(resolve(values.output), JSON.stringify(result));
console.log(JSON.stringify(result));
if (!result.passed) throw new Error('Python/TypeScript logit parity exceeded tolerance');
