export const rulesZh = {
  'rules.close': '关闭速查',
  'rules.contents': '速查目录',
  'rules.current': '本局规则 · 回菜单可改',
  'rules.protectionOff': '首轮保护已关闭，首回合即可发动数字效果。',
  'rules.protectionHint': '前 {count} 个普通回合不能发动数字效果；连锁照常，仍可能被斩杀。',
} as const;
export const rulesEn = {
  'rules.close': 'Close Quick Rules',
  'rules.contents': 'Quick Rules Contents',
  'rules.current': 'Rules for This Game · Change in the Main Menu',
  'rules.protectionOff': 'First-Round Protection is off. Number effects are available from turn one.',
  'rules.protectionHint': 'No number effects during the first {count} normal turns. Chains still work and can trigger a Kill Moment.',
} as const satisfies Record<keyof typeof rulesZh, string>;
