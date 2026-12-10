import unittest
from collections import Counter
from engine3 import Game, Ev, build_deck, P2, P4, B6, B10, BR4, BR8, TIME_PRESETS
from tune_values import use_values
from run2 import metrics

class ExperimentControls(unittest.TestCase):
    def test_deck_and_initial_defaults(self):
        for name,n,lo,D in [('simple',4,106,20),('complex',6,192,30)]:
            g=Game(n,name,seed=1)
            self.assertEqual(len(build_deck(name)),lo)
            self.assertEqual([len(h) for h in g.hands],[10]*n)
            self.assertEqual(g.D(),D)
            self.assertEqual(sum(g.coins)+g.pool,n)
    def test_responses_use_configured_print_values(self):
        for kind in (P2,P4,B6,B10,BR4,BR8):
            g=Game(4,'simple',seed=8)
            use_values(g,{kind:3})
            e=Ev(1,1,0,0,0);g.apply_func(1,e,(kind,'R' if kind in (P2,P4) else None,None),set())
            self.assertEqual(e.total,4)
    def test_points_are_per_instance(self):
        a=Game(3,'simple',seed=0);b=Game(3,'simple',seed=0)
        use_values(a,{'p2':3,'br8':7})
        self.assertEqual((b.plus['p2'],b.bounce['br8']),(2,8))
    def test_clock_is_not_a_game_randomizer(self):
        fixed={k:(v[0] if isinstance(v,tuple) else v) for k,v in TIME_PRESETS['mid'].items()}
        for seed in range(8):
            a=Game(4,'simple',seed=seed).play()
            b=Game(4,'simple',seed=seed,time_level=fixed).play()
            self.assertEqual((a['winner'],a['turns'],a['elim_order'],a['chain_max']),
                             (b['winner'],b['turns'],b['elim_order'],b['chain_max']))
    def test_cutoff_does_not_become_a_winner_or_zero_minute_finish(self):
        g=Game(4,'simple',seed=9,max_turns=0)
        r=g.play();m=metrics([r],4)
        self.assertIsNone(r['winner']);self.assertIsNone(r['t_result'])
        self.assertIsNone(m['tres_p50']);self.assertIsNone(m['tend_p50'])
    def test_agreed_draw_and_natural_winner_are_separate(self):
        from play_one import table_result
        r=Game(4,'simple',seed=9,max_turns=0).play()
        self.assertEqual(table_result(r,'draw'),{'kind':'agreed_draw','winners':[]})
        self.assertEqual(table_result(r,'observe')['kind'],'unresolved')
        finished=Game(4,'simple',seed=9).play()
        self.assertEqual(table_result(finished,'draw')['winners'],[finished['winner']])
        self.assertIsNone(r['winner'])
    def test_conservation_after_actual_games(self):
        for name,seats in [('simple',3),('simple',4),('simple',6),('complex',4),('complex',6),('complex',8)]:
            for seed in range(12):
                g=Game(seats,name,seed=seed,first_seat=seed%seats);r=g.play()
                cards=Counter(g.disc+g.draw+[c for hand in g.hands for c in hand])
                self.assertEqual(cards,Counter(build_deck(name)),(name,seats,seed))
                self.assertEqual(sum(g.coins)+g.pool,seats,(name,seats,seed))
                self.assertNotIn(r['winner'],r['elim_order'])
if __name__=='__main__': unittest.main()
