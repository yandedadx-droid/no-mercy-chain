import argparse
import json
from cardval3 import V3
from redesign import RedesignGame
from cap_factorial import SplitCapGame
from tune_values import PROFILES,use_values
from coin_policy import CoinPolicy

class TableGame(RedesignGame, SplitCapGame):
    pass


def table_result(result, rule):
    if result['winner'] is not None:
        return {'kind': result['win_type'], 'winners': [result['winner']]}
    if rule == 'observe':
        return {'kind': 'unresolved', 'winners': []}
    return {'kind': 'agreed_draw', 'winners': []}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--deck',choices=V3,default='simple')
    p.add_argument('--players',type=int)
    p.add_argument('--seed',type=int,default=0)
    p.add_argument('--coins',choices=('legacy','aware'),default='legacy')
    p.add_argument('--eye',choices=('legacy','exchange'),default='legacy')
    p.add_argument('--bei',choices=('legacy','stake'),default='legacy')
    p.add_argument('--points',choices=PROFILES,default='reference')
    p.add_argument('--first-seat',type=int)
    p.add_argument('--active-cap',type=int,choices=range(6),default=5,help='legacy Last Stand active discard limit')
    p.add_argument('--response-cap',type=int,choices=range(6),default=5,help='legacy Last Stand response discard limit')
    p.add_argument('--turn-limit',type=int,default=600,
                   help='Stop after this many active turns; finish their response windows.')
    p.add_argument('--at-limit',choices=('observe','draw'),default='observe')
    args=p.parse_args()
    if args.turn_limit < 1: p.error('turn-limit must be positive')
    n=args.players if args.players is not None else (4 if args.deck=='simple' else 6)
    lower,upper=(3,6) if args.deck=='simple' else (4,8)
    if not lower<=n<=upper: p.error(f'{args.deck}: players must be in [{lower}, {upper}]')
    first=args.seed%n if args.first_seat is None else args.first_seat
    if not 0<=first<n: p.error('first-seat must name a current seat, counted from zero')
    policies=None if args.coins=='legacy' else [CoinPolicy(name='aware',seed=f'coin/{args.seed}/{i}') for i in range(n)]
    g=TableGame(active_cap=args.active_cap,response_cap=args.response_cap,n=n,version=args.deck,seed=args.seed,first_seat=first,policies=policies,
                   eye_mode=args.eye,bei_mode=args.bei,max_turns=args.turn_limit,**V3[args.deck])
    use_values(g,PROFILES[args.points])
    result=g.play()
    result['table_outcome']=table_result(result, args.at_limit)
    print(json.dumps(result,indent=2,ensure_ascii=False))
if __name__=='__main__': main()
