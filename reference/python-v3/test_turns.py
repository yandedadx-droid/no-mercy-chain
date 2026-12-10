from collections import Counter
import unittest
from engine3 import (
    B6, B10, BDISC, BEI, BR4, BR8, DISC, EYE, JUDGE, NUM, P2, P4,
    REV, SE, SKIP, Game, GameOver, build_deck,
)
from policies import Heuristic


def n(value, color='R'):
    return NUM, color, value


def c(kind, color=None):
    return kind, color, None


def play(main, carry=None, **more):
    return dict(t='play', main=main, carry=carry, **more)


class Script(Heuristic):
    target = None

    def __init__(self):
        super().__init__()
        self.calls = []
        self.reply = None
        self.pick = None

    def want_mercy(self, game, seat):
        return False

    def want_bet(self, game, seat, event, count):
        return False

    def choose_play(self, game, seat, choices):
        self.calls.append((seat, choices, game.rounds))
        return self.pick(choices) if self.pick else 0

    def choose_resp(self, game, seat, ev, choices):
        return next(i for i, choice in enumerate(choices) if choice['t'] == 'take')

    def choose_digit_target(self, game, seat, action, candidates):
        return self.target if self.target in candidates else candidates[0]

    def choose_digit_reply(self, game, seat, phase, options, context):
        return self.reply(phase, options, context) if self.reply else None


class TurnTests(unittest.TestCase):
    def setUp(self):
        self.games = []

    def game(self, hands=None, *, top=None, next_cards=(), **settings):
        seats = len(hands) if hands else settings.pop('n', 4)
        game = Game(seats, seed=1234, policies=[Script() for _ in range(seats)], **settings)
        self.games.append(game)
        if hands is None:
            return game
        top = top or n(2)
        deck = build_deck(game.version)
        for card in [top, *next_cards, *(card for hand in hands for card in hand)]:
            deck.remove(card)
        game.hands = [list(hand) for hand in hands]
        game.disc = [top]
        game.color = top[1]
        game.sym = ('n', top[2]) if top[0] == NUM else ('k', top[0])
        game.draw = deck + list(reversed(next_cards))
        return game

    def tearDown(self):
        for game in self.games:
            actual = Counter(game.draw + game.disc + [x for hand in game.hands for x in hand])
            self.assertEqual(actual, Counter(build_deck(game.version)))
            self.assertEqual(sum(game.coins) + game.pool, game.n)

    def test_setup_versions_threshold_and_first_seat(self):
        for version, count, seats, line in [('simple', 106, 4, 20), ('complex', 192, 6, 30)]:
            for first in range(seats):
                g = self.game(n=seats, version=version, first_seat=first, max_turns=1)
                self.assertEqual(len(g.draw), count - seats * 10 - 1)
                self.assertEqual([len(hand) for hand in g.hands], [10] * seats)
                self.assertEqual(g.disc[0][0], NUM)
                self.assertEqual(g.D(), line)
                g.play()
                self.assertEqual(g.pol[first].calls[0][0], first)

    def test_extra_turn_not_end_of_first_round(self):
        g = self.game([[c(SE, 'R'), n(4), c(B6), n(7, 'G')], [n(5), n(9)],
                       [n(3), n(8)], [n(4, 'B'), n(2, 'B')]])
        self.assertEqual(g.take_turn(0), 0)
        g.take_turn(0)
        self.assertEqual(g.rounds, 0)
        self.assertFalse(any(x.get('act') for x in g.pol[0].calls[-1][1]))
        for seat in (1, 2, 3):
            g.take_turn(seat)
        g.take_turn(0)
        self.assertEqual(g.rounds, 1)
        self.assertTrue(any(x.get('act') == 'swap' for x in g.pol[0].calls[-1][1]))

    def test_preexisting_black_can_carry_the_drawn_nonmatching_number(self):
        g = self.game([[c(JUDGE), c(BDISC)], [n(1)], [n(5)], [n(4)]],
                      next_cards=[n(8, 'G')])
        self.assertEqual(g.play_cands(0), [])
        g.resolve = lambda ev: ev.target
        g.take_turn(0)
        choices = g.pol[0].calls[0][1]
        self.assertEqual({p['main'][0] for p in choices}, {JUDGE, BDISC})
        self.assertTrue(all(p['carry'] == n(8, 'G') for p in choices))
        self.assertEqual(g.color, 'G')

    def test_drawn_black_can_carry_a_preexisting_color(self):
        g = self.game([[n(8, 'G'), n(6,'Y')], [n(1)], [n(4)], [n(5)]],
                      next_cards=[c(JUDGE)])
        g.resolve = lambda ev: ev.target
        g.take_turn(0)
        self.assertEqual({p['carry'] for p in g.pol[0].calls[0][1]}, {n(8,'G'),n(6,'Y')})

    def test_eye_and_bei_can_activate_all_special_numbers(self):
        for black in (EYE, BEI):
            g = self.game([[c(black), n(0), n(7), n(10), n(3)], [n(1)],[n(5)],[n(4)]],
                          no_act_rounds=0)
            self.assertEqual({p['act'] for p in g.play_cands(0) if p.get('act')},
                             {'duel', 'swap', 'shuffle'})

    def test_carrying_a_colored_discard_performs_its_full_effect(self):
        g = self.game([[c(EYE), c(DISC,'R'), c(P2,'R'), n(5), n(8,'B')],
                       [n(1)], [n(4)], [n(6)]])
        g.execute(0,play(c(EYE),c(DISC,'R')))
        self.assertEqual(g.hands[0], [n(8,'B')])
        self.assertEqual((g.color,g.sym,g.disc[-1]),('R',('k',DISC),c(DISC,'R')))

    def test_black_discard_exact_subset_including_duplicate_and_function(self):
        g = self.game([[c(BDISC), n(3), n(3), c(REV,'R'), c(P2,'R'), n(6,'Y')],
                       [n(1)], [n(4)], [n(5)]])
        g.pol[0].choose_bdisc_extra = lambda game, seat, main, carry, eligible: [n(3), c(P2,'R')]
        choices = [p for p in g.play_cands(0,only=n(3)) if p['main']==c(BDISC)]
        selected = next(p for p in choices if p['extra']==[n(3),c(P2,'R')])
        g.execute(0,selected)
        self.assertEqual(g.hands[0], [c(REV,'R'),n(6,'Y')])

    def test_black7_then_black_discard_uses_new_hand_and_person(self):
        g = self.game([[c(BDISC), n(7), n(4,'B')], [n(2,'Y')], [n(5)], [n(5,'B')]],
                      no_act_rounds=0)
        g.pol[0].target = 2
        g.coins = [2,1,0,1]
        with self.assertRaises(GameOver):
            g.execute(0,play(c(BDISC),n(7),act='swap'))
        self.assertEqual((g.person, g.coins), ([2,1,0,3],[0,1,2,1]))
        self.assertEqual(g.hands[0], [n(4,'B')])
        self.assertEqual((g.winner,g.win_type), (0,'clear'))

    def test_black7_attack_follows_actor_to_new_seat(self):
        g = self.game([[c(B6), n(7), n(4,'B')], [n(2,'Y')], [n(5)], [n(5,'B')]],
                      no_act_rounds=0)
        g.pol[0].target = 2
        trace = []
        def record(ev):
            trace.append((ev.init,ev.deliv,ev.target,ev.last,ev.total))
            return ev.target
        g.resolve = record
        self.assertEqual(g.execute(0,play(c(B6),n(7),act='swap')),0)
        self.assertEqual(trace,[(2,2,3,2,6)])

    def test_pair_clear_precedes_swap_and_all_other_effects(self):
        g = self.game([[c(B6),n(7)], [n(1)], [n(4)], [n(5)]])
        with self.assertRaises(GameOver):
            g.execute(0,play(c(B6),n(7),act='swap'))
        self.assertEqual((g.winner,g.person),(0,[0,1,2,3]))

    def test_swap_parry_and_counter_can_continue_until_cards_run_out(self):
        g = self.game([[c(EYE),n(7),c(REV,'R'),n(8)], [c(REV,'G'),c(REV,'B'),n(6)],
                       [n(1)], [n(4)]])
        for seat in (0,1):
            g.pol[seat].reply = lambda phase,options,context: next((x for x in options if x),None)
        g.execute(0,play(c(EYE),n(7),act='swap'))
        self.assertEqual(g.person, [0,1,2,3])
        self.assertEqual(g.st['swap7_parry'],3)
        self.assertEqual(g.disc[-1],n(7))

    def test_third_party_can_counter_veto_and_flash_opts_out(self):
        g = self.game([[c(EYE),n(10),n(6),n(8)], [c(REV,'G'),n(1),n(9)],
                       [c(REV,'Y'),n(4),n(2,'G')], [c(SE,'B'),n(7,'B')]])
        def veto(phase, options, ctx):
            return next((x for x in options if x is not None),None) if phase == 'shuffle_veto' else None
        g.pol[1].reply = g.pol[2].reply = veto
        g.pol[3].reply = lambda phase,options,ctx: c(SE,'B') if phase=='shuffle_exit' else None
        g.execute(0,play(c(EYE),n(10),act='shuffle'))
        self.assertEqual(g.st['shuffle10_votes'],2)
        self.assertEqual(g.st['shuffle10_done'],1)
        self.assertEqual([len(h) for h in g.hands],[2,2,2,1])
        self.assertEqual(g.hands[3],[n(7,'B')])
        self.assertEqual(g.disc[-1],n(10))

    def test_choice_to_discard_zero_or_any_amount_up_to_cap(self):
        hand=[c(BEI),n(1),n(2,'G'),n(3),n(4),n(5)]
        g=self.game([hand,[n(2,'Y')],[n(6)],[n(7)]])
        plans=[p for p in g.play_cands(0) if p['main']==c(BEI) and p['carry'] is None]
        self.assertEqual({p['bei_n'] for p in plans},{0,1,2})
        g.pol[0].choose_bei_cards = lambda game,seat,k,eligible:[n(2,'G')]
        g.resolve = lambda ev: ev.target
        g.execute(0,next(p for p in plans if p['bei_n']==1))
        self.assertNotIn(n(2,'G'),g.hands[0])
        self.assertEqual(g.draw[0],n(2,'G'))

    def test_black7_then_bei_recalculates_limit_in_actual_new_hand(self):
        g=self.game([[c(BEI),n(7),n(1)],[n(5),n(6),n(8),n(9),n(10)],
                     [n(4)],[n(2,'G')]],no_act_rounds=0)
        seen=[]
        g.resolve=lambda ev: seen.append((ev.init,ev.total)) or ev.target
        g.execute(0,play(c(BEI),n(7),act='swap'))
        self.assertEqual(seen,[(1,2)])
        self.assertEqual(len(g.hands[1]),3)

    def test_eye_can_reorder_exactly_five_only(self):
        g=self.game([[c(EYE),n(7)],[n(5)],[n(4)],[n(2,'Y')]],
                    next_cards=[n(1),n(3),n(5,'G'),n(8),n(0)])
        before=list(g.draw)
        g.pol[0].choose_eye_order=lambda game,s,top: list(reversed(top))
        g.execute(0,play(c(EYE)))
        self.assertEqual(g.draw[:-5],before[:-5])
        self.assertEqual(g.draw[-5:],list(reversed(before[-5:])))

    def test_duel_simultaneous_last_numbers_tie_to_defender(self):
        g=self.game([[c(EYE),n(0),n(5)], [n(5,'G')], [n(4)], [n(7)]])
        with self.assertRaises(GameOver):
            g.execute(0,play(c(EYE),n(0),act='duel'))
        self.assertEqual(g.winner,1)
        self.assertEqual(g.st['eye_active'],0)

    def test_duel_one_commitment_clears_before_losing_by_value(self):
        g=self.game([[c(B6),n(0),n(3)], [n(9,'G'),n(4)], [n(1)], [n(7)]])
        with self.assertRaises(GameOver):
            g.execute(0,play(c(B6),n(0),act='duel'))
        self.assertEqual(g.winner,0)
        self.assertEqual(g.elim,0)

    def test_refusal_only_cancels_digit_not_the_black(self):
        g=self.game([[c(B6),n(0),n(3)], [c(BR4),n(9,'G')], [n(1)], [n(7)]])
        g.pol[1].reply=lambda phase,options,ctx:c(BR4) if phase=='duel_refuse' else None
        events=[]
        g.resolve=lambda ev:events.append((ev.init,ev.total)) or ev.target
        g.execute(0,play(c(B6),n(0),act='duel'))
        self.assertEqual(events,[(0,6)])
        self.assertEqual(g.elim,0)
        self.assertEqual(g.disc[-1],n(0))

    def test_zero_duel_without_numbers_ties_against_actor_and_advances(self):
        g=self.game([[c(JUDGE),n(0),c(P2,'B')],[c(SKIP,'R'),c(P2,'G')],[n(1)],[n(7)]])
        after=g.execute(0,play(c(JUDGE),n(0),act='duel'))
        self.assertFalse(g.alive[0])
        self.assertEqual(g.elim_order,[0])
        self.assertEqual((after,g.st['judge_active']), (1,0))

    def test_duel_half_variant_lethal_receipt_uses_half_plus_not_full_plus(self):
        g=self.game([[c(B6),n(0),n(9),n(1)], [n(2,'G'),c(EYE),n(3,'G')], [n(4)],[n(7)]],
                    Dstart=10,duel_pen='half')
        g.execute(0,play(c(B6),n(0),act='duel'))
        self.assertTrue(g.alive[1])
        self.assertEqual(len(g.hands[1]),3-1-1+11)
        self.assertEqual(g.st['chains'],0)

    def test_bonus_turn_is_consumed_when_actor_receives_own_penalty(self):
        g=self.game([[c(B6),c(SE,'R'),n(8)], [c(REV,'R'),n(4)], [n(1)], [n(7)]])
        g.resolve=lambda ev:0
        self.assertEqual(g.execute(0,play(c(B6),c(SE,'R'))),1)

    def test_regular_attack_elimination_skips_dead_bearer(self):
        g=self.game([[c(B6),n(8)], [n(4)], [n(1)], [n(7)]], Dstart=5)
        self.assertEqual(g.execute(0,play(c(B6))),2)
        self.assertEqual(g.elim_order,[1])
        self.assertFalse(g.alive[1])
        self.assertEqual(g.D(), 5)


    def test_random_full_games_conserve_deck_and_coins_at_each_stable_turn(self):
        stats = conservation_sample(12)
        self.assertEqual(sum(row['games'] for row in stats.values()), 24)


def conservation_sample(games_per_version):
    result = {}
    for version, seats in (('simple', 4), ('complex', 6)):
        row = Counter()
        expected = Counter(build_deck(version))
        for index in range(games_per_version):
            game = Game(seats, version=version, first_seat=index % seats, seed=170300 + index)
            seat = game.first_seat
            while game.turns < game.max_turns and game.winner is None:
                if not game.alive[seat]:
                    raise AssertionError(('inactive normal-turn seat', version, index, seat))
                try:
                    seat = game.take_turn(seat)
                except GameOver:
                    if game.winner is None:
                        raise AssertionError(('winner missing', version, index))
                cards = game.draw + game.disc + [x for hand in game.hands for x in hand]
                if Counter(cards) != expected or sum(game.coins) + game.pool != seats:
                    raise AssertionError(('resources changed', version, index, game.turns))
                if sorted(game.person) != list(range(seats)):
                    raise AssertionError(('seat mapping corrupt', version, index, game.turns))
                row['turn_boundaries'] += 1
            row['games'] += 1
            row[game.win_type or 'timeout'] += 1
            row['eliminations'] += game.elim
            row['swaps'] += game.st['swap7_done']
        result[version] = dict(row)
    return result


if __name__=='__main__':
    unittest.main()
