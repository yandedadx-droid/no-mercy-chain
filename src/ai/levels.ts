export const levels = ['beginner', 'standard', 'expert', 'master'] as const;
export type Level = typeof levels[number];

export const levelNames: Readonly<Record<Level, string>> = {
  beginner: '入门', standard: '标准', expert: '高手', master: '大师（模型）',
};

export function isLevel(value: unknown): value is Level {
  return levels.some(level => level === value);
}
