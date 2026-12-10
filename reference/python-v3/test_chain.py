import random
import unittest
from collections import Counter
from itertools import product
from unittest.mock import patch

from engine3 import (BDISC, BEI, BR4, BR8, DISC, EYE, JUDGE, NUM, P2, P4, REV, SE, SKIP,
                     Ev, Game, GameOver, build_deck)


def c(k, color=None, value=None):
    return (k, color, value)


N = c(NUM, 'Y', 2)
TOP = c(NUM, 'B', 4)


class Choose:
    def __init__(self, response=None, bet=None):
        self.response = response or (lambda *args: False)
        self.bet = bet or (lambda *args: False)

    def choose_resp(self, g, s, ev, cands):
        return next((i for i, a in enumerate(cands) if self.response(g, s, ev, a)), len(cands)-1)

    def want_bet(self, g, s, ev, count):
        return self.bet(g, s, ev, count)

    def want_mercy(self, g, s):
        return False

    def choose_play(self, g, s, cands):
        return next((i for i, a in enumerate(cands) if a['main'][0] == P2), 0)


def table(hands, draw=(), disc=(TOP,), policies=None, **kw):
    g = Game(len(hands), 'simple', H=1, seed=0, Dstart=kw.pop('Dstart', 5),
             Dfloor=kw.pop('Dfloor', 5), policies=policies or [Choose() for _ in hands], **kw)
    g.hands = [list(h) for h in hands]
    g.draw, g.disc = list(draw), list(disc)
    g.color, g.sym = TOP[1], ('n', TOP[2])
    return g


def cards(g):
    return Counter(g.draw + g.disc + [c for h in g.hands for c in h])


def money(g):
    return sum(g.coins) + g.pool


class Chain(unittest.TestCase):
    def test_setup_no_remaining_number(self):
        deck = sorted(build_deck('simple'), key=lambda card: card[0] == NUM)
        with patch('engine3.build_deck', lambda _: deck[:]), patch.object(random.Random, 'shuffle', lambda *_: None):
            g = Game(6, 'simple', H=10, seed=13, first_seat=4)
        self.assertEqual(g.st['setup_repair'], 1)
        self.assertEqual(g.disc[0][0], NUM)
        self.assertEqual([len(h) for h in g.hands], [10]*6)
        self.assertEqual(Counter(deck), cards(g))
        self.assertEqual(g.marker, 4)
        for kw in ({'first_seat': 3}, {'H': 40}, {'mercy_draw': 0}):
            with self.subTest(kw=kw), self.assertRaises(ValueError):
                Game(3, 'simple', **kw)

    def test_all_four_seat_bounces(self):
        g = table([[N]]*4)
        for live in product((False, True), repeat=4):
            if sum(live) < 2:
                continue
            g.alive = list(live)
            for t in g.alive_seats():
                for mask in range(16):
                    immune = {s for s in range(4) if (mask >> s) & 1}
                    for direction, source in product((-1, 1), range(4)):
                        g.dir = direction
                        walk = [(source-direction*k) % 4 for k in range(4)]
                        wanted = next((s for s in walk if s != t and live[s] and s not in immune), None)
                        self.assertEqual(g.back_target(Ev(2,t,source,source,source), t, immune), wanted)

    def test_flash_lasts_until_forward_return(self):
        g = table([[N]]*3)
        ev = Ev(5, 1, 0, 0, 0)
        immune = set()
        g.apply_func(1, ev, c(SE,'R'), immune)
        self.assertEqual((ev.target, immune), (2,{1}))
        g.apply_func(2, ev, c(REV,'B'), immune)
        self.assertEqual((ev.target, ev.deliv, immune, g.dir, ev.last), (0,2,{1},1,0))
        g.fwd(ev,0,immune)
        self.assertEqual((ev.target,immune), (1,set()))

    def test_strict_lock_and_immunity_filters(self):
        hand = [c(BDISC), c(JUDGE), c(BEI), c(SE,'R'), c(REV,'R'), c(SKIP,'G'), c(BR4),
                c(BR8), c(P2,'B'), c(P4,'R'), N, N]
        g = table([[N],hand,[N]])
        ev=Ev(8,1,0,0,0,True,'B')
        def keys(imm):
            return {(a['card'][0],a.get('carry',(None,))[0]) if 'card' in a else ('take',None)
                    for a in g.resp_cands(1,ev,imm)}
        playable={(SE,None),(BR4,None),(BR8,None),(BDISC,SE),('take',None)}
        self.assertEqual(keys(set()),playable)
        self.assertEqual(keys({0,2}),playable-{(BR4,None),(BR8,None)})

    def test_debt_and_color_after_bounce(self):
        g=table([[N], [c(BR8), N, N], [N]])
        ev=Ev(4,1,0,0,0)
        g.apply_resp(1,ev,{'t':'resp','card':c(BR8),'v':'back'},set())
        self.assertEqual((ev.total,ev.target,ev.deliv,ev.last,ev.init,g.dir), (12,0,1,1,0,1))
        self.assertEqual((g.color,g.sym), ('Y',('k',BR8)))

    def test_black_discard_and_judge_transitions(self):
        g=table([[N],[c(JUDGE),c(DISC,'R'),c(REV,'R'),c(P4,'R'),N],[N]])
        ev=Ev(7,1,0,0,0)
        g.apply_resp(1,ev,{'card':c(JUDGE),'v':'guess','carry':c(DISC,'R')},set())
        self.assertEqual((ev.guess,ev.lock,ev.total,ev.target,ev.last), ('R',True,7,2,0))
        self.assertEqual(g.hands[1],[N])
        self.assertEqual(g.disc[-1],c(DISC,'R'))
        g=table([[N],[c(BDISC),c(REV,'R'),c(REV,'R'),N],[N]])
        ev=Ev(7,1,0,0,0)
        g.apply_resp(1,ev,{'card':c(BDISC),'v':'bdisc','carry':c(REV,'R'),'extra':[c(REV,'R')]},set())
        self.assertEqual((ev.target, g.sym, g.color, g.hands[1]),(0,('k',REV),'R',[N]))

    def test_win_precedes_last_response_effect(self):
        g=table([[N],[c(P2,'G')],[N]])
        ev=Ev(9,1,0,0,0)
        with self.assertRaises(GameOver):
            g.apply_resp(1,ev,{'card':c(P2,'G'),'v':'add'},set())
        self.assertEqual((g.winner,g.win_type,ev.total), (1,'clear',9))

    def test_eof_and_same_physical_penalty_reflect(self):
        g=table([[N],[N],[N]], draw=[N])
        ev=Ev(99,1,0,0,0,True,'R')
        before=cards(g)
        self.assertEqual(g.take(1,ev,[]),1)
        self.assertTrue(g.alive[1])
        self.assertEqual(g.hands[1],[N,N])
        self.assertEqual(g.st['guess_exhausted'],1)
        self.assertEqual(g.st['deck_short'],1)
        self.assertEqual(cards(g),before)
        payload=[c(NUM,'R',i) for i in range(5)]
        g=table([[c(EYE),N],[c(BEI),N],[N]],draw=payload)
        before=cards(g)
        g.take(1,Ev(5,1,0,0,0),[])
        self.assertEqual(g.hands[0], [N]+list(reversed(payload)))
        self.assertEqual(g.hands[1], [N])
        self.assertEqual((g.st['eye_save'],g.st['bei_reflect'],g.elim),(1,1,0))
        self.assertEqual(cards(g),before)

    def test_passive_last_card_cancels_pending_without_loss(self):
        for defense in (BEI,EYE):
            g=table([[N],[c(defense)],[N]],draw=[N]*5)
            before=cards(g)
            with self.assertRaises(GameOver):
                g.take(1,Ev(5,1,0,0,0),[])
            self.assertEqual((g.winner,g.win_type,g.elim),(1,'clear',0))
            self.assertEqual(cards(g),before)

    def test_passive_reflect_cannot_recurse(self):
        g=table([[c(BEI),N],[c(BEI),N],[N]],draw=[N]*5)
        before=cards(g)
        g.take(1,Ev(5,1,0,0,0),[])
        self.assertEqual((g.st['bei_reflect'],g.elim,g.alive[0],g.alive[1]),(1,1,False,True))
        self.assertEqual(cards(g),before)

    def test_deceased_bettor_and_round_robin(self):
        g=table([[N],[N],[N]])
        g.coins=[3,0,1];g.pool=0
        g.cur_bets={'died':False,'members':[0,2]}
        g.eliminate(0,None,[0,2])
        self.assertEqual((g.coins,g.pool,g.cur_bets['died']),([0,0,4],0,True))

    def test_low_debt_bets_and_win_unwind(self):
        p=Choose(response=lambda g,s,e,a: a.get('card')==c(SE,'G'),bet=lambda *args:True)
        g=table([[N],[c(SE,'G')],[N]],policies=[p]*3)
        ev=Ev(0,1,0,0,None)
        with self.assertRaises(GameOver):
            g.resolve(ev)
        self.assertTrue(ev.lock)
        self.assertEqual((g.st['evil_bet'],g.st['evil_lock'],g.winner,g.coins,g.pool,money(g)),
                         (2,1,1,[0,1,0],2,3))
        self.assertIsNone(g.cur_bets)

    def test_death_releases_escrow_even_on_last_survivor(self):
        p=Choose(bet=lambda *args:True)
        g=table([[N],[N]],draw=[N]*6,policies=[p,p])
        before=cards(g)
        with self.assertRaises(GameOver):
            g.resolve(Ev(6,1,0,0,0))
        self.assertEqual((g.coins,g.pool,g.winner,g.win_type,money(g)),([2,0],0,0,'survivor',2))
        self.assertEqual(cards(g),before)
        self.assertIsNone(g.cur_bets)

    def test_mercy_response_once_per_person(self):
        class Redraw(Choose):
            def want_mercy_window(self,g,s,ev,phase,legal_responses=None):
                return True
        p=Redraw(response=lambda g,s,e,a: a.get('card',(None,))[0]==P2)
        g=table([[N,N],[N,N]],draw=[N]+[c(P2,'R')]*5,policies=[p,p],
                Dstart=99,mercy_draw=2,coins_each=3)
        before=cards(g)
        try:
            g.resolve(Ev(1,1,0,0,0))
        except GameOver:
            pass
        self.assertEqual((g.st['mercy_response'],g.pool,money(g)),(2,2,6))
        self.assertEqual(cards(g),before)

    def test_synthetic_long_chain_is_paid_in_full(self):
        p=Choose(response=lambda g,s,e,a: a.get('card',(None,))[0]==P2)
        g=table([[c(P2,'R')]*101+[N],[c(P2,'B')]*101+[N]],policies=[p,p],Dstart=1000)
        before=cards(g)
        g.resolve(Ev(2,1,0,0,0))
        self.assertEqual((g.st['responses'],g.st['takes'],g.st.get('chain_cap',0)),(202,1,0))
        self.assertEqual(cards(g),before)

    def test_real_deck_cycle_has_no_fake_result(self):
        deck=build_deck('simple')
        additions=[card for card in deck if card[0]==P2]
        rest=[card for card in deck if card[0]!=P2]
        hands=[[additions[i+1],*rest[i::3]] for i in range(3)]
        g=table(hands,disc=[additions[0]],max_turns=60,Dstart=20)
        g.color,g.sym=additions[0][1],('k',P2)
        before=cards(g)
        r=g.play()
        self.assertEqual((r['win_type'],r['winner'],r['t_result'],r['result_observed']),('timeout',None,None,False))
        self.assertEqual(g.play(),r)
        self.assertEqual((r['turns'],r['elims'],before,cards(g)),(60,0,Counter(deck),before))

    def test_full_games_preserve_cards_coins_and_identity(self):
        for version,n in (('simple',3),('simple',6),('complex',4),('complex',8)):
            for seed in range(20):
                g=Game(n,version,seed=seed,first_seat=seed%n)
                r=g.play()
                self.assertEqual(cards(g),Counter(build_deck(version)))
                self.assertEqual(money(g),n)
                self.assertEqual(sorted(g.person),list(range(n)))
                self.assertEqual(g.elim,sum(not a for a in g.alive))
                if r['win_type']=='clear':
                    self.assertEqual(g.hands[g.person.index(r['winner'])],[])
                elif r['win_type']=='survivor':
                    self.assertEqual([g.person[s] for s in g.alive_seats()],[r['winner']])
                else:
                    self.assertIsNone(r['winner'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
