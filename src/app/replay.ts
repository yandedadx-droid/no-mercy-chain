import { isDeepStrictEqual } from 'node:util';
import { recordedEventVersion, runGame, toPlayerView, type Agent } from '../engine';
import { createTable, publicEntry, type GameLog } from './gameLog';

class EventMismatch extends Error {}

export async function verifyReplay(log: GameLog): Promise<string> {
  if (log?.version !== 'nomercy-log/1' || !Array.isArray(log.events) || !Array.isArray(log.decisions)
    || !log.config || !Number.isInteger(log.config.players) || log.config.players < 3 || log.config.players > 6
    || !Number.isSafeInteger(log.config.seed) || !log.config.rules
    || !['standard', 'random'].includes(log.config.bots) || typeof log.config.autoplay !== 'boolean'
    || !['finished', 'unfinished'].includes(log.status) || (log.status === 'unfinished') !== (log.result === null)) {
    throw new Error('对局日志格式无效');
  }
  const eventDataVersion = recordedEventVersion(log.eventDataVersion);
  const state = createTable(log.config);
  let eventIndex = 0, decisionIndex = 0;
  const endOfPrefix = Symbol('endOfPrefix');
  function checkPrefix() {
    if (log.status === 'unfinished' && eventIndex === log.events.length && decisionIndex === log.decisions.length) {
      throw endOfPrefix;
    }
  }
  function mismatch(actual: unknown): never {
    const expected = log.events[eventIndex] ?? '日志结束';
    throw new EventMismatch(`第 ${eventIndex + 1} 个事件不一致（期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}）`);
  }

  const agents = state.persons.map((_, person): Agent => {
    let poll = 0;
    return {
      async decide(request) {
        checkPrefix();
        const next = log.decisions[decisionIndex];
        if (next?.type !== request.type || next.id !== request.id || next.seat !== request.seat
          || next.person !== person || next.afterEvents !== eventIndex) {
          throw new Error(`缺少匹配的决策回复 #${request.id}（座位 ${request.seat + 1}，${request.type}）`);
        }
        decisionIndex++;
        return next.reply;
      },
      pollCoin(view) {
        poll++;
        const next = log.decisions[decisionIndex];
        if (next?.type !== 'pollCoin' || next.person !== person || next.poll !== poll) return null;
        if (next.seat !== view.seat || next.afterEvents !== eventIndex || !view.coinActions.includes(next.reply)) {
          throw new Error('硬币记录与安全点不符');
        }
        decisionIndex++;
        return next.reply;
      },
    };
  });
  let result;
  try {
    result = await runGame(state, {agents, eventDataVersion, onEvent(event, snapshot) {
      checkPrefix();
      const seat = snapshot.seats.findIndex(s => s.person === 0);
      const actual = publicEntry(event, toPlayerView(snapshot, seat), eventDataVersion);
      if (!isDeepStrictEqual(log.events[eventIndex], actual)) mismatch(actual);
      eventIndex++;
    }});
  } catch (error) {
    if (error === endOfPrefix) return '一致（未结束）';
    if (error instanceof EventMismatch) throw error;
    mismatch(error instanceof Error ? error.message : String(error));
  }
  if (eventIndex !== log.events.length) mismatch('对局结束');
  if (decisionIndex !== log.decisions.length) throw new Error('对局结束后仍有决策记录');
  if (!isDeepStrictEqual(log.result, result)) throw new Error(`结局摘要不一致（实际 ${JSON.stringify(result)}）`);
  return '一致';
}
