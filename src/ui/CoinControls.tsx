import { useI18n } from '../i18n';
import { Icon } from './icons/Icon';
import type { CoinAction } from '../app';
import type { TableState } from '../app/store';

export function CoinControls({state, spend, autoplay}: {
  state: TableState; spend: (action: CoinAction) => void; autoplay: boolean;
}) {
  const {t} = useI18n();
  const {view, request, queuedCoin, paused, coinNotice} = state;
  if (!view || view.seat === null) return null;
  const own = view.seats[view.seat];
  const actions = request?.coinActions ?? view.coinActions;
  function reason(action: CoinAction) {
    if (autoplay) return t('coin.auto');
    if (paused) return t('shell.paused');
    if (view?.result) return t('coin.ended');
    if (!own.alive) return t('shell.eliminated');
    if (queuedCoin) return t('coin.queuedAlready');
    if (actions.includes(action)) return '';
    if (action === 'malice' && own.bet !== null) return t('coin.betAlready');
    if (!own.coins) return t('coin.insufficient');
    return t('coin.resolving');
  }
  const names = {mercy: t('coin.mercy'), malice: t('coin.malice')};
  return <div className="coin-actions">
    {(['mercy', 'malice'] as const).map(action => {
      const why = reason(action);
      return <button key={action} disabled={!!why} onClick={() => spend(action)}>
        <Icon name={action}/>{names[action]}{why && <small> · {why}</small>}
      </button>;
    })}
    <small>{t('coin.next')}</small>
    <small role="status">{queuedCoin ? t('coin.queued', {action:names[queuedCoin]}) : coinNotice && t('coin.unavailable')}</small>
  </div>;
}
