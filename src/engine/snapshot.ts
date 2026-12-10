import type { DeepReadonly } from './types';

const frozenLeaves = new WeakSet<object>();

export function immutableCopy<T>(value: T): DeepReadonly<T>;
export function immutableCopy(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || frozenLeaves.has(value)) return value;
  if (Object.isFrozen(value) && Object.values(value).every(item => item === null || typeof item !== 'object')) {
    frozenLeaves.add(value);
    return value;
  }
  if (Array.isArray(value)) return Object.freeze(value.map(immutableCopy));
  const copy: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) copy[key] = immutableCopy(item);
  return Object.freeze(copy);
}
