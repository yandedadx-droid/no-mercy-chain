import random
import numpy as np
from collections import defaultdict

C4 = ('R', 'Y', 'G', 'B')
NUM, REV, SKIP, SE, P2, P4, DISC = 'num', 'rev', 'skip', 'se', 'p2', 'p4', 'disc'
B6, B10, BR4, BR8, JUDGE, BDISC, BEI, EYE = 'b6', 'b10', 'br4', 'br8', 'judge', 'bdisc', 'bei', 'eye'
KINDS = [NUM, REV, SKIP, SE, P2, P4, DISC, B6, B10, BR4, BR8, JUDGE, BDISC, BEI, EYE]
KIDX = {k: i for i, k in enumerate(KINDS)}
CARRY_KINDS = [None, NUM, REV, SKIP, SE, P2, P4, DISC]
CIDX = {k: i for i, k in enumerate(CARRY_KINDS)}
BLACKS = {B6, B10, BR4, BR8, JUDGE, BDISC, BEI, EYE}
PLUS = {P2: 2, P4: 4, B6: 6, B10: 10}
BOUNCE = {REV: 0, BR4: 4, BR8: 8}
DEF_KINDS = (SE, REV, BR4, BR8, BEI)
FUNC_COLORED = (REV, SKIP, SE, P2, P4)


def build_deck(version):
    d = []
    if version == 'complex':
        for c in C4:
            for n in range(11):
                d += [(NUM, c, n)] * 2
            d += [(REV, c, None)] * 3 + [(SKIP, c, None)] * 3 + [(SE, c, None)] * 2
            d += [(P2, c, None)] * 3 + [(P4, c, None)] * 2 + [(DISC, c, None)] * 3
        d += [(BR4, None, None)] * 8 + [(BR8, None, None)] * 4 + [(B6, None, None)] * 4 + [(B10, None, None)] * 4
        d += [(JUDGE, None, None)] * 8 + [(BDISC, None, None)] * 8 + [(BEI, None, None)] * 2 + [(EYE, None, None)] * 2
    else:
        for c in C4:
            for n in range(11):
                d.append((NUM, c, n))
            d += [(REV, c, None)] * 2 + [(SKIP, c, None)] * 2 + [(SE, c, None)] * 2
            d += [(DISC, c, None)] * 2 + [(P2, c, None)] + [(P4, c, None)]
        d += [(B6, None, None)] * 2 + [(B10, None, None)] * 2 + [(BR4, None, None)] * 4 + [(BR8, None, None)] * 2
        d += [(BDISC, None, None)] * 4 + [(JUDGE, None, None)] * 4 + [(BEI, None, None)] * 2 + [(EYE, None, None)] * 2
    return d


TIME_PRESETS = {
    'fast': dict(turn=(15, 15), act=(60, 60), resp=(5, 5), take=(3, 3), draw=1.0, flip=1.5, kill=(20, 20), bet=3, resh=25, mercy=8, disc=0.3),
    'mid':  dict(turn=(15, 30), act=(60, 90), resp=(5, 12), take=(3, 6), draw=1.2, flip=2.0, kill=(20, 40), bet=4, resh=30, mercy=10, disc=0.5),
    'slow': dict(turn=(30, 30), act=(90, 90), resp=(12, 12), take=(6, 6), draw=1.5, flip=2.5, kill=(40, 40), bet=5, resh=40, mercy=12, disc=0.7),
}
TIME_CATS = ('turn', 'act', 'resp', 'take', 'draw', 'flip', 'kill', 'bet', 'resh', 'mercy', 'disc')


class GameOver(Exception):
    pass


class Ev:
    __slots__ = ('total', 'lock', 'guess', 'target', 'deliv', 'init', 'last')

    def __init__(self, total, target, deliv, init, last, lock=False, guess=None):
        self.total, self.target, self.deliv, self.init, self.last = total, target, deliv, init, last
        self.lock, self.guess = lock, guess


class Game:
    def __init__(self, n, version='complex', H=10, Dstart=None, Dstep=5, Dfloor=5, bei_cap=5, eye_k=5,
                 policies=None, time_level='mid', seed=None, max_turns=600, mercy_draw=7, pool0=0,
                 coins_each=1, record_feats=False, Dround=0, no_act_rounds=1, bei_harvest=5, bei_active=True, duel_pen='kill',
                 first_seat=0):
        self.rng = random.Random(seed)
        self.clock_rng = random.Random(None if seed is None else f"clock/{seed}")
        self.policy_rng = random.Random(None if seed is None else f"policy/{seed}")
        self.plus, self.bounce = dict(PLUS), dict(BOUNCE)
        if Dstart is None:
            Dstart = 20 if version == 'simple' else 30
        if version not in ('simple', 'complex'):
            raise ValueError('unknown deck version')
        if not isinstance(n, int) or n < 2 or not isinstance(H, int) or H < 1:
            raise ValueError('a game needs at least two seats and one starting card per seat')
        if not isinstance(first_seat, int) or not 0 <= first_seat < n:
            raise ValueError('first_seat must be a valid seat index')
        if policies is not None and len(policies) != n:
            raise ValueError('expected one policy per seat')
        settings = (max_turns, Dstep, Dround, no_act_rounds, bei_cap, bei_harvest, eye_k, coins_each, pool0)
        if any(not isinstance(x, int) or x < 0 for x in settings):
            raise ValueError('counters, resources and card limits must be nonnegative integers')
        if any(not isinstance(x, int) or x < 1 for x in (Dstart, Dfloor, mercy_draw)) or Dfloor > Dstart:
            raise ValueError('invalid death threshold or mercy draw count')
        self.n, self.version = n, version
        self.Dstart, self.Dstep, self.Dfloor = Dstart, Dstep, Dfloor
        self.Dround, self.no_act_rounds = Dround, no_act_rounds
        self.bei_harvest = bei_harvest
        self.bei_active, self.duel_pen = bei_active, duel_pen
        self.rounds = 0
        self.marker = self.first_seat = first_seat
        self.round_seen = set()
        self.bei_cap, self.eye_k, self.mercy_draw, self.max_turns = bei_cap, eye_k, mercy_draw, max_turns
        self.T = TIME_PRESETS[time_level] if isinstance(time_level, str) else time_level
        from policies import Heuristic
        self.pol = policies or [Heuristic() for _ in range(n)]
        deck = build_deck(version)
        if n * H >= len(deck):
            raise ValueError('the deal must reserve at least one card for the opening discard')
        self.rng.shuffle(deck)
        self.draw = deck
        self.disc = []
        self.hands = [[] for _ in range(n)]
        for _ in range(H):
            for s in range(n):
                self.hands[s].append(self.draw.pop())
        self.person = list(range(n))
        self.coins = [coins_each] * n
        self.pool = pool0
        self.alive = [True] * n
        self.dir = 1
        self.elim = 0
        repaired = False
        for _ in range(len(self.draw)):
            c = self.draw.pop()
            if c[0] == NUM:
                break
            self.draw.insert(0, c)
        else:
            numbers = [(s, j) for s, hand in enumerate(self.hands)
                       for j, card in enumerate(hand) if card[0] == NUM]
            if not numbers:
                raise ValueError('the deck contains no opening number')
            s, j = self.rng.choice(numbers)
            c, self.hands[s][j] = self.hands[s][j], self.draw.pop()
            repaired = True
        self.disc.append(c)
        self.color, self.sym = c[1], ('n', c[2])
        self.turns = 0
        self.clock = 0.0
        self.tcat = defaultdict(float)
        self.st = defaultdict(int)
        if repaired:
            self.st['setup_repair'] = 1
        self.t_first_elim = None
        self.elim_order, self.elim_times = [], []
        self.chain_max = []
        self.max_hand = H
        self.winner = self.win_type = None
        self.init_kinds = [[c[0] for c in self.hands[s]] for s in range(n)]
        self.cur_bets = None
        self.cause = 'chain'
        self.turns_first_elim = None

    def tick(self, cat, k=1.0):
        v = self.T[cat]
        sec = self.clock_rng.uniform(*v) if isinstance(v, tuple) else v * k
        self.clock += sec
        self.tcat[cat] += sec

    def D(self):
        return max(self.Dfloor, self.Dstart - self.Dstep * self.elim - self.Dround * self.rounds)

    def nxt(self, s, d=None):
        d = d or self.dir
        i = s
        for _ in range(self.n):
            i = (i + d) % self.n
            if self.alive[i]:
                return i
        return s

    def prev(self, s):
        return self.nxt(s, -self.dir)

    def alive_seats(self):
        return [i for i in range(self.n) if self.alive[i]]

    def pol_of(self, s):
        return self.pol[self.person[s]]

    def reshuffle(self):
        if len(self.disc) > 1:
            top = self.disc[-1]
            rest = self.disc[:-1]
            self.rng.shuffle(rest)
            self.draw = rest + self.draw
            self.disc = [top]
            self.st['reshuffles'] += 1
            self.tick('resh')

    def pop_draw(self):
        if not self.draw:
            self.reshuffle()
        if not self.draw:
            return None
        return self.draw.pop()

    def draw_to(self, s, k):
        got = 0
        for _ in range(k):
            c = self.pop_draw()
            if c is None:
                self.st['deck_short'] += 1
                break
            self.hands[s].append(c)
            got += 1
        self.tick('draw', got)
        self.max_hand = max(self.max_hand, len(self.hands[s]))
        return got

    def discard(self, s, card, under=False):
        self.hands[s].remove(card)
        if under and self.disc:
            self.disc.insert(len(self.disc) - 1, card)
        else:
            self.disc.append(card)

    def check_win(self, s):
        if self.alive[s] and not self.hands[s]:
            self.winner = self.person[s]
            self.win_type = 'clear'
            raise GameOver

    def playable(self, card):
        k, c, v = card
        if k in BLACKS:
            return True
        if c == self.color:
            return True
        if k == NUM:
            return self.sym == ('n', v)
        return self.sym == ('k', k)

    def uno(self, s):
        return len(self.hands[s]) == 1

    def best_color(self, s):
        cnt = defaultdict(int)
        for k, c, v in self.hands[s]:
            if c:
                cnt[c] += 1
        if not cnt:
            return self.policy_rng.choice(C4)
        return max(cnt, key=lambda c: (cnt[c], self.policy_rng.random()))

    def eliminate(self, t, last, bets, duel_winner=None):
        if not self.alive[t]:
            raise ValueError('a player cannot be eliminated twice')
        self.st['kill_' + self.cause] += 1
        self.alive[t] = False
        self.elim += 1
        self.elim_order.append(self.person[t])
        self.elim_times.append(self.clock)
        if self.t_first_elim is None:
            self.t_first_elim = self.clock
            self.turns_first_elim = self.turns
        self.draw = list(self.hands[t]) + self.draw
        self.hands[t] = []
        dead = self.coins[t]
        self.coins[t] = 0
        if duel_winner is not None and self.alive[duel_winner]:
            self.coins[duel_winner] += dead
        else:
            claimants = [b for b in (bets or ()) if self.alive[b]]
            if claimants:
                for k in range(dead):
                    self.coins[claimants[k % len(claimants)]] += 1
            else:
                self.pool += dead
        if last is not None and last != t and self.alive[last] and self.pool > 0:
            self.pool -= 1
            self.coins[last] += 1
            self.st['last_blood'] += 1
        if self.cur_bets is not None:
            self.cur_bets['died'] = True
        al = self.alive_seats()
        if len(al) == 1:
            self.winner = self.person[al[0]]
            self.win_type = 'survivor'
            raise GameOver

    def receive(self, t, flipped, plus):
        self.hands[t].extend(flipped)
        if plus > 0:
            self.draw_to(t, plus)
        self.max_hand = max(self.max_hand, len(self.hands[t]))

    def reserve_penalty(self, plus):
        paid = []
        for _ in range(plus):
            card = self.pop_draw()
            if card is None:
                self.st['deck_short'] += 1
                break
            paid.append(card)
        self.tick('draw', len(paid))
        return paid

    def defense_clear(self, t, pending):
        if not self.hands[t]:
            self.draw[0:0] = pending
            self.check_win(t)

    def kill_moment(self, t, flipped, plus, init, last, bets=None, allow_bei=True, duel_winner=None):
        pending = list(flipped)
        if plus:
            pending.extend(self.reserve_penalty(plus))
        self.st['kill_moments'] += 1
        self.tick('kill')
        h = self.hands[t]
        e = (EYE, None, None)
        if e in h:
            h.remove(e)
            self.disc.insert(max(0, len(self.disc) - 1), e)
            self.st['eye_save'] += 1
            self.defense_clear(t, pending)
            self.receive(t, pending, 0)
            self.st['cards_taken'] += len(pending)
            return True
        b = (BEI, None, None)
        if allow_bei and b in h and init is not None and init != t and self.alive[init]:
            h.remove(b)
            self.disc.insert(max(0, len(self.disc) - 1), b)
            self.st['bei_reflect'] += 1
            self.defense_clear(t, pending)
            original_cause = self.cause
            try:
                self.cause = 'reflect'
                self.kill_moment(init, pending, 0, None, last, bets, allow_bei=False)
            finally:
                self.cause = original_cause
            return True
        self.draw[0:0] = pending
        self.eliminate(t, last, bets, duel_winner)
        return False

    def take_turn(self, s):
        self.turns += 1
        if all(self.person[u] in self.round_seen for u in self.alive_seats()):
            self.rounds += 1
            self.round_seen.clear()
        self.round_seen.add(self.person[s])
        pol = self.pol_of(s)
        if self.coins[s] > 0 and pol.want_mercy(self, s):
            self.use_mercy(s)
        cands = self.play_cands(s)
        if not cands:
            if self.draw_to(s, 1):
                cands = self.play_cands(s, only=self.hands[s][-1])
            if not cands:
                self.tick('turn')
                return self.nxt(s)
        plan = cands[pol.choose_play(self, s, cands)]
        self.tick('act' if plan.get('act') else 'turn')
        return self.execute(s, plan)

    @staticmethod
    def checked_subset(chosen, eligible):
        remaining = list(eligible)
        result = list(chosen)
        for card in result:
            if card not in remaining:
                raise ValueError("selected card is unavailable or selected too often")
            remaining.remove(card)
        return result

    def black_discard_options(self, s, main, carry):
        eligible = [card for card in self.hands[s] if card[1] == carry[1]]
        eligible.remove(carry)
        options = [[], [card for card in eligible if card[0] in (NUM, DISC)], eligible]
        chooser = getattr(self.pol_of(s), 'choose_bdisc_extra', None)
        if chooser:
            options.append(self.checked_subset(chooser(self, s, main, carry, list(eligible)), eligible))
        distinct = []
        for option in options:
            if option not in distinct:
                distinct.append(option)
        return distinct

    def play_cands(self, s, only=None):
        hand = self.hands[s]
        colored = list(dict.fromkeys(card for card in hand if card[0] not in BLACKS))
        cands = []
        for main in dict.fromkeys(hand):
            kind = main[0]
            if not self.playable(main) or (kind == BEI and not self.bei_active):
                continue
            if kind not in BLACKS:
                if only is None or main == only:
                    cands.append({'t': 'play', 'main': main, 'carry': None})
                continue
            carries = colored if kind in (BDISC, JUDGE) else [None, *colored]
            for carry in carries:
                if only is not None and only not in (main, carry):
                    continue
                base = {'t': 'play', 'main': main, 'carry': carry}
                if kind == BDISC:
                    for extra in self.black_discard_options(s, main, carry):
                        cands.append(dict(base, extra=extra))
                elif kind == BEI:
                    for amount in range(self.bei_n(s, base) + 1):
                        cands.append(dict(base, bei_n=amount))
                else:
                    cands.append(base)
                if (carry is not None and carry[0] == NUM and carry[2] in (0, 7, 10)
                        and self.rounds >= self.no_act_rounds):
                    cands.append(dict(base, act={0: 'duel', 7: 'swap', 10: 'shuffle'}[carry[2]]))
        return cands

    def bei_n(self, s, plan):
        used = [plan['main']] + ([plan['carry']] if plan.get('carry') else [])
        rest = list(self.hands[s])
        for u in used:
            if u in rest:
                rest.remove(u)
        return max(0, min(self.bei_cap, len(rest) // 2, len(rest) - 1))

    def execute(self, s, plan):
        main, carry = plan['main'], plan.get('carry')
        mk = main[0]
        self.discard(s, main)
        if carry is not None:
            self.discard(s, carry)
        visible = carry or main
        self.color = visible[1]
        if self.color is None:
            choose_color = getattr(self.pol_of(s), 'choose_color', None)
            self.color = choose_color(self, s, C4) if choose_color else self.best_color(s)
            if self.color not in C4:
                raise ValueError("a lone black card must declare an existing color")
        self.sym = ('n', visible[2]) if visible[0] == NUM else ('k', visible[0])
        self.check_win(s)

        black_plus = (self.plus.get(mk, 0) + self.bounce.get(mk, 0)) if mk in BLACKS else 0
        pool, lock, guess, extra_turn = 0, False, None, False
        act = plan.get('act')
        if act:
            self.st['act_' + act] += 1
            if act == 'duel':
                if self.duel(s, black_plus):
                    black_plus = 0
                if not self.alive[s]:
                    return self.nxt(s)
            elif act == 'swap':
                s = self.swap7(s)
            elif act == 'shuffle':
                self.shuffle10(s)
            self.check_win(s)

        if mk == JUDGE:
            lock, guess = True, carry[1]
            self.st['judge_active'] += 1
        elif mk == BEI:
            limit = max(0, min(self.bei_cap, len(self.hands[s]) // 2, len(self.hands[s]) - 1))
            amount = plan.get('bei_n')
            if amount is None:
                chooser = getattr(self.pol_of(s), 'choose_bei_amount', None)
                amount = chooser(self, s, limit) if chooser else limit
            if not isinstance(amount, int) or not 0 <= amount <= limit:
                raise ValueError("invalid Bei discard count in the current hand")
            pool += self.bei_discard(s, amount)
            self.st['bei_active'] += 1
        elif mk == EYE:
            self.st['eye_active'] += 1
            self.eye_arrange(s)
        elif mk == BDISC:
            eligible = [card for card in self.hands[s] if card[1] == carry[1]]
            extra = plan.get('extra')
            if extra is None:
                chooser = getattr(self.pol_of(s), 'choose_bdisc_extra', None)
                extra = (chooser(self, s, main, carry, list(eligible)) if chooser else
                         [card for card in eligible if card[0] in (NUM, DISC)])
            for card in self.checked_subset(extra, eligible):
                self.discard(s, card, under=True)
                self.tick('disc')
                self.st['bdisc_extra'] += 1
        self.check_win(s)

        colored = carry if carry is not None else (main if mk not in BLACKS else None)
        if colored is not None:
            kind = colored[0]
            if kind == REV:
                self.dir *= -1
                self.st['dir_flip'] += 1
            elif kind == SE:
                extra_turn = True
            elif kind == SKIP:
                lock = True
            elif kind == DISC:
                for card in [card for card in self.hands[s] if card[1] == colored[1]]:
                    self.discard(s, card, under=True)
                    self.tick('disc')
                self.st['disc_main' if carry is None else 'disc_carried'] += 1
            elif kind in (P2, P4):
                pool += self.plus[kind]
        self.check_win(s)
        pool += black_plus
        bearer = None
        target = self.nxt(s)
        if target != s and (pool > 0 or lock):
            bearer = self.resolve(Ev(pool, target, s, s, s if pool else None, lock=lock, guess=guess))
        if extra_turn and self.alive[s] and bearer != s:
            self.st['extra_turn'] += 1
            return s
        return self.nxt(bearer if bearer is not None else s)

    def eye_arrange(self, s=None):
        count = min(self.eye_k, len(self.draw))
        if count <= 1:
            return
        top = list(reversed(self.draw[-count:]))
        chooser = getattr(self.pol_of(s), 'choose_eye_order', None) if s is not None else None
        if chooser:
            ordered = self.checked_subset(chooser(self, s, list(top)), top)
            if len(ordered) != count:
                raise ValueError("Eye must replace the same number of cards")
        else:
            ordered = sorted(reversed(top), key=lambda card: card[0] not in (NUM, DISC))
        self.draw[-count:] = reversed(ordered)

    def bei_discard(self, t, k):
        hand = self.hands[t]
        if not 0 <= k <= len(hand):
            raise ValueError("invalid number of Bei discards")
        chooser = getattr(self.pol_of(t), 'choose_bei_cards', None)
        if chooser:
            cards = self.checked_subset(chooser(self, t, k, list(hand)), hand)
            if len(cards) != k:
                raise ValueError("Bei card selection must match the declared count")
        else:
            cards = sorted(hand, key=lambda card: card[0] not in (NUM, DISC))[:k]
        for card in cards:
            hand.remove(card)
            self.draw.insert(0, card)
        self.tick('disc', len(cards))
        return len(cards)


    def find(self, s, kinds):
        for c in self.hands[s]:
            if c[0] in kinds:
                return c
        return None

    def digit_target(self, s, action):
        others = [u for u in self.alive_seats() if u != s]
        if not others:
            return None
        chooser = getattr(self.pol_of(s), 'choose_digit_target', None)
        if chooser:
            target = chooser(self, s, action, list(others))
            if target not in others:
                raise ValueError("digit target must be another live seat")
            return target
        unos = [u for u in others if self.uno(u)]
        return self.policy_rng.choice(unos or others)

    def digit_reply(self, s, phase, allowed, default, context):
        cards = list(dict.fromkeys(c for c in self.hands[s] if c[0] in allowed))
        if not cards:
            return None
        chooser = getattr(self.pol_of(s), 'choose_digit_reply', None)
        choice = chooser(self, s, phase, [None, *cards], context) if chooser else default
        if choice is not None:
            if choice not in cards:
                raise ValueError("illegal digit reaction")
            self.discard(s, choice, under=True)
            self.check_win(s)
        return choice

    def swap7(self, s):
        target = self.digit_target(s, 'swap')
        if target is None:
            return s
        enabled, responder = True, target
        while True:
            if responder == target:
                allowed = (SE, REV, BR4, BR8)
                default = self.find(responder, allowed) if len(self.hands[responder]) <= 2 else None
            else:
                allowed = (REV, BR4, BR8)
                default = self.find(responder, allowed) if not enabled else None
            card = self.digit_reply(responder, 'swap', allowed, default,
                                    {'actor': s, 'target': target, 'enabled': enabled})
            if card is None:
                break
            if card[0] == SE:
                self.st['swap7_cancel'] += 1
                return s
            enabled = not enabled
            self.st['swap7_parry'] += 1
            responder = s if responder == target else target
        if not enabled:
            return s
        self.person[s], self.person[target] = self.person[target], self.person[s]
        self.coins[s], self.coins[target] = self.coins[target], self.coins[s]
        self.st['swap7_done'] += 1
        return target

    def shuffle10(self, s):
        order = []
        seat = self.nxt(s)
        for _ in self.alive_seats():
            order.append(seat)
            seat = self.nxt(seat)
        enabled, passed, index = True, 0, 0
        while passed < len(order):
            seat = order[index % len(order)]
            index += 1
            wants_veto = (enabled and seat != s and len(self.hands[seat]) <= 2)
            wants_restore = not enabled and seat == s
            default = self.find(seat, (REV, BR4, BR8)) if wants_veto or wants_restore else None
            card = self.digit_reply(seat, 'shuffle_veto', (REV, BR4, BR8), default,
                                    {'actor': s, 'enabled': enabled})
            if card is None:
                passed += 1
            else:
                enabled, passed = not enabled, 0
                self.st['shuffle10_votes'] += 1
        if not enabled:
            self.st['shuffle10_veto'] += 1
            return
        parts = []
        for seat in order:
            default = self.find(seat, (SE,)) if seat != s and len(self.hands[seat]) <= 3 else None
            if self.digit_reply(seat, 'shuffle_exit', (SE,), default, {'actor': s}) is None:
                parts.append(seat)
        counts = {seat: len(self.hands[seat]) for seat in parts}
        cards = [card for seat in parts for card in self.hands[seat]]
        self.rng.shuffle(cards)
        for seat in parts:
            self.hands[seat] = [cards.pop() for _ in range(counts[seat])]
        self.st['shuffle10_done'] += 1

    def duel(self, s, black_plus):
        target = self.digit_target(s, 'duel')
        if target is None:
            return False
        nums = [c[2] for c in self.hands[target] if c[0] == NUM]
        best, low = max(nums, default=-1), min(nums, default=11)
        cancel = self.find(target, (BR4, BR8, SE)) if best < 6 and low > 3 else None
        card = self.digit_reply(target, 'duel_refuse', (BR4, BR8, SE), cancel, {'actor': s})
        if card is not None:
            self.st['duel_refused' if card[0] == SE else 'duel_cancel'] += 1
            return False
        default = self.find(target, (REV,)) if best < 6 and low <= 2 else None
        big = self.digit_reply(target, 'duel_before_reveal', (REV,), default, {'actor': s}) is None
        picks = []
        for seat in (s, target):
            numbers = list(dict.fromkeys(c for c in self.hands[seat] if c[0] == NUM))
            if not numbers:
                picks.append(None)
                continue
            chooser = getattr(self.pol_of(seat), 'choose_duel_number', None)
            card = (chooser(self, seat, list(numbers), big) if chooser
                    else (max if big else min)(numbers, key=lambda c: c[2]))
            if card not in numbers:
                raise ValueError("duel commitment must be a held colored number")
            picks.append(card)
        values = {seat: (card[2] if card is not None else 0)
                  for seat, card in zip((s, target), picks)}
        for seat, card in zip((s, target), picks):
            if card is not None:
                self.discard(seat, card, under=True)
        def duel_winner():
            actor_wins = values[s] > values[target] if big else values[s] < values[target]
            return s if actor_wins else target
        winner = duel_winner()
        self.check_win(winner)
        self.check_win(target if winner == s else s)
        passed, seat = 0, target
        while passed < 2:
            wants_flip = (values[seat] >= 6) != big
            default = self.find(seat, (REV,)) if wants_flip else None
            card = self.digit_reply(seat, 'duel_after_reveal', (REV,), default,
                                    {'actor': s, 'values': dict(values), 'big': big})
            if card is None:
                passed += 1
            else:
                big, passed = not big, 0
            seat = s if seat == target else target
        winner = duel_winner()
        loser = target if winner == s else s
        self.st['duel_init_win' if winner == s else 'duel_init_lose'] += 1
        self.cause = 'duel'
        amount = (self.D() if self.duel_pen == 'kill' else self.D() // 2) + black_plus
        if amount < self.D():
            self.draw_to(loser, amount)
            return True
        surv = self.kill_moment(loser, [], amount, s if loser != s else None,
                                s if black_plus else None, duel_winner=winner)
        if not surv:
            self.st['duel_kill'] += 1
        return True

    def back_target(self, ev, t, immune):
        tgt = ev.deliv if ev.deliv is not None else (t - self.dir) % self.n
        for _ in range(self.n):
            if tgt != t and self.alive[tgt] and tgt not in immune:
                return tgt
            tgt = (tgt - self.dir) % self.n
        return None

    def resp_cands(self, t, ev, immune):
        h = self.hands[t]
        bt = self.back_target(ev, t, immune)
        out = []
        seen = set()
        colored_func = [c for c in h if c[0] in FUNC_COLORED]
        for c in h:
            if c in seen:
                continue
            seen.add(c)
            k = c[0]
            if k in (P2, P4, B6, B10):
                if not ev.lock:
                    out.append({'t': 'resp', 'card': c, 'v': 'add'})
            elif k in (REV, BR4, BR8):
                if bt is not None and (not ev.lock or k != REV):
                    out.append({'t': 'resp', 'card': c, 'v': 'back'})
            elif k == SE:
                out.append({'t': 'resp', 'card': c, 'v': 'let'})
            elif k == SKIP:
                if not ev.lock:
                    out.append({'t': 'resp', 'card': c, 'v': 'lock'})
            elif k == BEI:
                if bt is not None and not ev.lock:
                    for count in range(self.bei_n(t, {'main': c}) + 1):
                        out.append({'t': 'resp', 'card': c, 'v': 'back', 'bei_n': count})
            elif k == JUDGE:
                if not ev.lock:
                    cs = set()
                    for x in h:
                        if x[0] not in BLACKS and x not in cs:
                            cs.add(x)
                            if x[0] == REV and bt is None:
                                continue
                            out.append({'t': 'resp', 'card': c, 'carry': x, 'v': 'guess'})
            elif k == BDISC:
                cs = set()
                for x in colored_func:
                    if x in cs:
                        continue
                    cs.add(x)
                    fk = x[0]
                    if ev.lock and fk != SE:
                        continue
                    if fk == REV and bt is None:
                        continue
                    for ex in self.black_discard_options(t, c, x):
                        out.append({'t': 'resp', 'card': c, 'carry': x, 'v': 'bdisc', 'extra': ex})
        out.append({'t': 'take'})
        return out

    def use_mercy(self, s):
        if not self.alive[s] or self.coins[s] < 1:
            raise ValueError('mercy requires a living player and one personal coin')
        self.coins[s] -= 1
        self.pool += 1
        self.draw[0:0] = self.hands[s]
        self.hands[s] = []
        self.tick('mercy')
        self.st['mercy'] += 1
        return self.draw_to(s, self.mercy_draw)

    def resolve(self, ev):
        immune = set()
        bets = []
        mercy_used = set()
        prev_bets = self.cur_bets
        self.cur_bets = {'died': False, 'members': bets}
        responses = 0
        self.st['chains'] += 1
        maxtot = ev.total
        try:
            while True:
                t = ev.target
                D = self.D()
                for u in self.alive_seats():
                    if u == t or u in bets or self.coins[u] <= 0:
                        continue
                    if self.pol_of(u).want_bet(self, u, ev, len(bets)):
                        self.coins[u] -= 1
                        bets.append(u)
                        self.tick('bet')
                        self.st['evil_bet'] += 1
                if len(bets) >= 2 and not ev.lock:
                    ev.lock = True
                    self.st['evil_lock'] += 1
                person = self.person[t]
                mercy = getattr(self.pol_of(t), 'want_mercy_window', None)
                cands = self.resp_cands(t, ev, immune)
                if (self.coins[t] and person not in mercy_used and mercy
                        and mercy(self, t, ev, 'response', legal_responses=cands)):
                    mercy_used.add(person)
                    self.use_mercy(t)
                    self.st['mercy_response'] += 1
                    cands = self.resp_cands(t, ev, immune)
                if ev.total + (1 if ev.guess else 0) >= D:
                    self.st['lethal_steps'] += 1
                a = cands[self.pol_of(t).choose_resp(self, t, ev, cands)]
                if a['t'] == 'take':
                    self.tick('take')
                    return self.take(t, ev, bets)
                if ev.total >= D:
                    self.st['lethal_escaped'] += 1
                self.tick('resp')
                responses += 1
                self.st['responses'] += 1
                self.apply_resp(t, ev, a, immune)
                maxtot = max(maxtot, ev.total)
                self.check_win(t)
        finally:
            self.chain_max.append(maxtot)
            self.st['max_responses'] = max(self.st['max_responses'], responses)
            if bets:
                if self.cur_bets['died']:
                    for b in bets:
                        if self.alive[b]:
                            self.coins[b] += 1
                        else:
                            self.pool += 1
                else:
                    self.pool += len(bets)
            self.cur_bets = prev_bets

    def fwd(self, ev, t, immune):
        nt = self.nxt(t)
        immune.discard(nt)
        ev.deliv, ev.target = t, nt

    def back(self, ev, t, immune):
        tgt = self.back_target(ev, t, immune)
        if tgt is None:
            raise ValueError('bounce has no eligible recipient')
        if tgt != ev.deliv:
            self.st['bounce_skip_protected'] += 1
        ev.deliv, ev.target = t, tgt

    def apply_func(self, t, ev, c, immune):
        k = c[0]
        self.st['resp_' + k] += 1
        if k in self.plus:
            ev.total += self.plus[k]
            ev.last = t
            self.fwd(ev, t, immune)
        elif k in self.bounce:
            if self.bounce[k]:
                ev.total += self.bounce[k]
                ev.last = t
            self.back(ev, t, immune)
        elif k == SE:
            immune.add(t)
            self.fwd(ev, t, immune)
        elif k == SKIP:
            ev.lock = True
            self.fwd(ev, t, immune)

    def set_response_top(self, t, card):
        kind, color, number = card
        if color is not None:
            self.color = color
        elif self.hands[t]:
            self.color = self.best_color(t)
        self.sym = ('n', number) if kind == NUM else ('k', kind)

    def apply_resp(self, t, ev, a, immune):
        card = a['card']
        carry = a.get('carry')
        kind = card[0]
        if kind == BEI:
            count = a.get('bei_n', 0)
            if not 0 <= count <= self.bei_n(t, {'main': card}):
                raise ValueError('invalid Bei response cost')
        if a['v'] == 'bdisc':
            available = [other for other in self.hands[t] if other[1] == carry[1]]
            available.remove(carry)
            extras = self.checked_subset(a.get('extra', []), available)
        self.discard(t, card)
        if carry is not None:
            self.discard(t, carry)
        if a['v'] == 'bdisc':
            for extra in extras:
                self.discard(t, extra, under=True)
                self.tick('disc')
            self.st['resp_bdisc'] += 1
        elif a['v'] == 'guess' and carry[0] == DISC:
            for extra in [other for other in self.hands[t] if other[1] == carry[1]]:
                self.discard(t, extra, under=True)
                self.tick('disc')
        elif kind == BEI:
            self.bei_discard(t, count)

        self.set_response_top(t, carry or card)
        self.check_win(t)
        if kind == BEI:
            ev.total = count + min(ev.total, self.bei_harvest)
            if count:
                ev.last = t
            self.st['resp_bei'] += 1
            self.back(ev, t, immune)
        elif a['v'] == 'guess':
            self.st['resp_judge'] += 1
            ev.lock, ev.guess = True, carry[1]
            if carry[0] in FUNC_COLORED:
                self.apply_func(t, ev, carry, immune)
            else:
                self.fwd(ev, t, immune)
        else:
            self.apply_func(t, ev, carry or card, immune)

    def take(self, t, ev, bets):
        self.round_seen.add(self.person[t])
        flipped = []
        if ev.guess:
            self.st['guess_taken'] += 1
            while True:
                c = self.pop_draw()
                if c is None:
                    self.st['guess_exhausted'] += 1
                    break
                flipped.append(c)
                if c[1] == ev.guess:
                    break
            self.tick('flip', len(flipped))
            self.st['guess_flips'] += len(flipped)
        paid = self.reserve_penalty(ev.total)
        pending = flipped + paid
        self.st['takes'] += 1
        if len(pending) >= self.D():
            self.cause = 'guess' if flipped and len(flipped) >= len(paid) else 'chain'
            self.kill_moment(t, pending, 0, ev.init, ev.last, bets)
        else:
            self.receive(t, pending, 0)
            self.st['cards_taken'] += len(pending)
        return t

    def play(self):
        if self.win_type is not None:
            return self.summary()
        s = self.first_seat
        try:
            while self.turns < self.max_turns:
                if not self.alive[s]:
                    s = self.nxt(s)
                s = self.take_turn(s)
            self.win_type = 'timeout'
        except GameOver:
            if self.winner is None:
                raise RuntimeError('game terminated without a declared winner')
        return self.summary()

    def summary(self):
        t_end = self.clock
        t_res = self.t_first_elim if self.t_first_elim is not None else (t_end if self.winner is not None else None)
        return {
            'winner': self.winner, 'win_type': self.win_type, 'turns': self.turns, 'elims': self.elim,
            'winner_observed': self.winner is not None, 'result_observed': t_res is not None,
            'first_seat': self.first_seat,
            't_end': t_end, 't_result': t_res, 't_first_elim': self.t_first_elim,
            'elim_times': self.elim_times, 'elim_order': self.elim_order,
            'chain_max': self.chain_max, 'max_hand': self.max_hand, 'tcat': dict(self.tcat),
            'st': dict(self.st), 'init': self.init_kinds, 'rounds': self.rounds,
        }
