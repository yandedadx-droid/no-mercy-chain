from collections import Counter
from hashlib import blake2s
import json
import random

from engine3 import BEI, EYE, REV, SE, BR4, BR8, P2, P4, B6, B10, SKIP, JUDGE
from policies import Heuristic


def observation(game, seat, event=None, n_bets=None):
    if n_bets is None and event is not None:
        n_bets = len((game.cur_bets or {}).get('members', ()))
    hand = sorted(game.hands[seat], key=lambda c: (c[0], c[1] or '', -1 if c[2] is None else c[2]))
    return {
        'version': game.version, 'bei_harvest': game.bei_harvest, 'plus': dict(game.plus), 'bounce': dict(game.bounce), 'n': game.n, 'my_seat': seat, 'actor': game.person[seat],
        'seat_to_player': list(game.person), 'turn': game.turns, 'direction': game.dir,
        'alive': list(game.alive), 'uno': [game.uno(i) if game.alive[i] else False for i in range(game.n)],
        'coins': list(game.coins), 'pool': game.pool, 'own_hand': hand, 'next': game.nxt(seat),
        'color': game.color, 'symbol': game.sym, 'D': game.D(), 'round': game.rounds,
        'discard_top': game.disc[-1] if game.disc else None,
        'draw_band': min(3, len(game.draw) // 20), 'mercy_draw': game.mercy_draw,
        'event': None if event is None else {
            'total': event.total, 'locked': bool(event.lock), 'guess': event.guess,
            'target': event.target, 'deliverer': event.deliv, 'initiator': event.init,
            'last_raiser': event.last, 'n_bets': n_bets
        }
    }


def probability(obs, window, policy='aware'):
    hand = obs['own_hand']
    size, s, D = len(hand), obs['my_seat'], obs['D']
    ev = obs['event']
    if policy in ('bet_only','mercy_only'):
        use_new = (window == 'bet') == (policy == 'bet_only')
        policy = 'aware' if use_new else 'legacy'
    if policy == 'legacy':
        if window == 'turn_mercy':
            return float(size >= 16)
        if window == 'response_mercy':
            return 0.
        return (0.5 if ev['n_bets'] else 0.3) if size < 12 and ev['total'] >= D/2 else 0.
    reserve = obs['coins'][s] == 1
    kinds = Counter(c[0] for c in hand)
    direct = sum(kinds[k] for k in (REV, SE, BR4, BR8))
    passive = kinds[EYE] + kinds[BEI]
    if window == 'turn_mercy':
        gain = size - obs['mercy_draw']
        best_shed = max((sum(c[1] == x[1] for c in hand) for x in hand
                         if x[0] == 'disc' and x[1] == obs['color']), default=0)
        return float(gain >= 4 + 2*reserve + min(3, direct + 2*passive) + max(0, best_shed-3))
    if window == 'response_mercy':
        legal = obs['legal_response_summary']
        safe_passive = kinds[EYE] or (kinds[BEI] and ev['initiator'] != s and
                            ev['initiator'] is not None and obs['alive'][ev['initiator']])
        if safe_passive or legal['can_clear']:
            return 0.
        playable = legal['non_take'] > 0
        pressure = ev['total'] + (2 if ev['guess'] else 0)
        if not playable and pressure >= D:
            return 1.
        return float(not playable and pressure >= max(5, D*0.6) and size >= obs['mercy_draw'] + 3)
    pressure = (ev['total'] + (2 if ev['guess'] else 0)) / D
    target = ev['target']
    prior = ev['n_bets']
    can_lock = prior == 1 and not ev['locked']
    target_coins = obs['coins'][target]
    if pressure < 0.72 or (target_coins <= prior and not can_lock):
        return 0.
    if reserve and size >= obs['mercy_draw'] + 4 and not direct and not passive:
        return 0.
    p = .14 + .60 * min(1., max(0., pressure-.72)) + .23 * can_lock
    p += .13 * (target_coins > prior) + .10 * obs['uno'][target]
    p -= .15 * (ev['deliverer'] == s) + .12 * (not direct and not passive) + .10 * reserve
    return min(.88, max(.02, p))


class CoinPolicy(Heuristic):
    def __init__(self, name='aware', seed=0, observer=None, epsilon=0., **kwargs):
        super().__init__(**kwargs)
        self.name, self.coin_rng = name, random.Random(seed)
        self.observer, self.epsilon = observer, epsilon
        self.counts = Counter()
        self.bets_placed = []

    def binary(self, game, seat, event, n_bets, window, legal_responses=None):
        obs = observation(game, seat, event, n_bets)
        if legal_responses is not None:
            replies = [a for a in legal_responses if a['t'] != 'take']
            def shed(a):
                return 1 + int(bool(a.get('carry'))) + len(a.get('extra', ())) + a.get('bei_n', 0)
            obs['legal_response_summary'] = {'non_take': len(replies),
                         'can_clear': any(shed(a) >= len(obs['own_hand']) for a in replies)}
        p = probability(obs, window, self.name)
        p = (1-self.epsilon)*p + self.epsilon*.5
        choice = int(self.coin_rng.random() < p)
        self.counts[window + '_asked'] += 1
        self.counts[window + '_yes'] += choice
        if window == 'bet':
            event = obs['event']
            payout = obs['coins'][event['target']] > n_bets
            lock = (n_bets == 1 and not event['locked'])
            band = ('bounty' if payout else 'no_bounty') + ('_lock' if lock else '_no_lock')
            self.counts['bet_' + band + '_asked'] += 1
            self.counts['bet_' + band + '_yes'] += choice
        elif window == 'response_mercy':
            info = obs['legal_response_summary']
            group = ('clear' if info['can_clear'] else ('reply' if info['non_take'] else 'take_only'))
            self.counts['mercy_' + group + '_asked'] += 1
            self.counts['mercy_' + group + '_yes'] += choice
        if window == 'bet' and choice:
            self.bets_placed.append((game.st['chains'], obs['actor']))
        if self.observer is not None:
            action = 'bet' if window == 'bet' else 'reset'
            self.observer(game, obs, window, ['pass', action], [1-p,p], choice)
        return bool(choice)

    def want_bet(self, g, u, ev, nbets):
        return self.binary(g, u, ev, nbets, 'bet')

    def want_mercy(self, g, s):
        return self.binary(g, s, None, 0, 'turn_mercy')

    def want_mercy_window(self, g, s, ev, phase, *, legal_responses):
        if phase != 'response':
            raise ValueError(f'Unknown mercy phase {phase}')
        return self.binary(g, s, ev, len(g.cur_bets.get('members', ())) if g.cur_bets else 0, 'response_mercy', legal_responses)


class LengthOnlyStack:
    def __init__(self, approximate_size):
        self.size = approximate_size

    def __len__(self):
        return self.size


class ScoringView:
    def __init__(self, obs, salt):
        self.obs, self.hands = obs, {obs['my_seat']: obs['own_hand']}
        self.plus, self.bounce = obs['plus'], obs['bounce']
        self.alive, self.coins, self.version = obs['alive'], obs['coins'], obs['version']
        self.elim, self.bei_harvest = self.alive.count(False), obs['bei_harvest']
        self.draw = LengthOnlyStack(20 * obs['draw_band'])
        raw = json.dumps([obs, salt], sort_keys=True, separators=(',', ':')).encode()
        self.policy_rng = random.Random(int.from_bytes(blake2s(raw, digest_size=8).digest(), 'big'))
        self.rng = self.policy_rng

    def D(self):
        return self.obs['D']

    def uno(self, seat):
        return self.obs['uno'][seat]

    def nxt(self, seat):
        assert seat == self.obs['my_seat']
        return self.obs['next']

    def alive_seats(self):
        return [i for i, alive in enumerate(self.obs['alive']) if alive]


class LoggedPolicy(CoinPolicy):
    def choose(self, g, s, ev, cands, phase):
        obs = observation(g, s, ev)
        view = ScoringView(obs, phase)
        scores = (self.play_scores(view, s, cands) if phase == 'play'
                  else self.resp_scores(view, s, ev, cands))
        best = max(range(len(scores)), key=scores.__getitem__)
        probs = [self.epsilon/len(cands)]*len(cands)
        probs[best] += 1-self.epsilon
        index = self.coin_rng.choices(range(len(cands)), weights=probs, k=1)[0]
        self.observer(g, obs, phase, cands, probs, index)
        return index

    def choose_play(self, g, s, cands):
        return self.choose(g, s, None, cands, 'play')

    def choose_resp(self, g, s, ev, cands):
        return self.choose(g, s, ev, cands, 'respond')
