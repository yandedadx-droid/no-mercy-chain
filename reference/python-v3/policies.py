import numpy as np
from engine3 import (NUM, REV, SKIP, SE, P2, P4, DISC, B6, B10, BR4, BR8, JUDGE, BDISC, BEI, EYE,
                     BLACKS, PLUS, BOUNCE, DEF_KINDS, KIDX, CIDX)

F = 64


class Heuristic:
    def __init__(self, aggr=0.35, p_bet=0.3, p_follow=0.5, duel_bias=0.6, mercy_at=16, rng=None):
        self.aggr, self.p_bet, self.p_follow, self.duel_bias, self.mercy_at = aggr, p_bet, p_follow, duel_bias, mercy_at

    def play_scores(self, g, s, cands):
        h = g.hands[s]
        nx = g.nxt(s)
        nx_uno = g.uno(nx)
        hs = len(h)
        r = g.policy_rng
        attack_mood = r.random() < self.aggr
        out = []
        for p in cands:
            m, c = p['main'], p.get('carry')
            shed = 1 + (1 if c else 0) + len(p.get('extra', [])) + p.get('bei_n', 0)
            if (m[0] == DISC and not c) or (c is not None and c[0] == DISC and m[0] != BDISC):
                shed += sum(1 for x in h if x[1] == (c[1] if c is not None else m[1])) - 1
            if shed >= hs:
                out.append(1e6)
                continue
            sc = shed * 10.0
            atk = 0
            for x in (m, c):
                if x is None:
                    continue
                if x[0] in g.plus:
                    atk += g.plus[x[0]]
                if x[0] in (BR4, BR8) and x is m:
                    atk += g.bounce[x[0]]
            if m[0] == BEI:
                atk += p.get('bei_n', 0)
            lock = m[0] == JUDGE or (c is not None and c[0] == SKIP) or m[0] == SKIP
            if atk or lock:
                if nx_uno:
                    sc += 60 + atk * 3
                elif attack_mood:
                    sc += 25 + atk * 2
                else:
                    sc -= 10
            for x in (m, c):
                if x is not None and x[0] in DEF_KINDS and hs > 3:
                    sc -= 12
            if m[0] == EYE and hs > 2:
                sc -= 40
            if m[0] == REV and c is None:
                sc += 20 if nx_uno else -5
            if (m[0] == SE and c is None) or (c is not None and c[0] == SE):
                sc += 8 if hs <= 4 else -6
            act = p.get('act')
            if act == 'duel':
                rest = [x[2] for x in h if x[0] == NUM and x is not c]
                sc += (30 if (rest and max(rest) >= 9 and r.random() < self.duel_bias) else -50)
            elif act == 'swap':
                unos = any(g.uno(u) for u in g.alive_seats() if u != s)
                sc += 60 if (unos and hs >= 5) else -50
            elif act == 'shuffle':
                sc += (5 + r.random() * 20) if hs >= 9 else -50
            for x in (m, c):
                if x is not None and x[0] == NUM and x[2] in (0, 7, 9, 10) and not act:
                    sc -= 3
            if m[0] in BLACKS and c is None:
                sc -= 8
            sc += r.random() * 2
            out.append(sc)
        return out

    def resp_scores(self, g, t, ev, cands):
        D = g.D()
        h = g.hands[t]
        hs = len(h)
        gexp = 5 if ev.guess else 0
        lethal = ev.total + gexp >= D
        r = g.policy_rng
        out = []
        for a in cands:
            if a['t'] == 'take':
                if lethal:
                    sc = -1000
                else:
                    sc = 12 - 1.5 * ev.total - (6 if ev.guess else 0) + (4 if hs >= 6 else 0) - (8 if ev.lock and not ev.total and not ev.guess else 0)
                out.append(sc + r.random() * 4)
                continue
            used = 1 + (1 if a.get('carry') else 0) + len(a.get('extra', [])) + a.get('bei_n', 0)
            if used >= hs:
                out.append(1e6)
                continue
            c = a['card']
            k = c[0]
            v = a['v']
            if lethal:
                base = {'back': 30, 'let': 28, 'add': 26, 'lock': 25, 'guess': 22, 'bdisc': 24}[v]
                if k == BEI:
                    base = 20
            else:
                base = {'back': 18, 'let': 14, 'add': 15, 'lock': 17, 'guess': 12, 'bdisc': 16}[v]
                if k == BEI:
                    base = 5
                if k in (BR4, BR8):
                    base -= 2
            if v == 'guess' and a['carry'][0] in g.plus:
                base += 3
            if v == 'bdisc':
                base += len(a.get('extra', [])) * 2
            out.append(base + r.random() * 4)
        return out

    def choose_play(self, g, s, cands):
        sc = self.play_scores(g, s, cands)
        return int(np.argmax(sc))

    def choose_resp(self, g, t, ev, cands):
        sc = self.resp_scores(g, t, ev, cands)
        return int(np.argmax(sc))

    def want_bet(self, g, u, ev, nbets):
        if ev.total < 0.5 * g.D() or len(g.hands[u]) >= 12:
            return False
        return g.policy_rng.random() < (self.p_follow if nbets else self.p_bet)

    def want_mercy(self, g, s):
        return len(g.hands[s]) >= self.mercy_at


def state_feat(g, s, ev=None):
    f = np.zeros(F)
    h = g.hands[s]
    D = g.D()
    f[0] = 1
    f[1] = len(h) / 10
    f[2] = D / 15
    f[3] = sum(g.alive) / 8
    f[4] = g.elim / 4
    f[5] = g.coins[s]
    nx = g.nxt(s)
    f[6] = 1.0 if g.uno(nx) else 0.0
    f[7] = 1.0 if any(g.uno(u) for u in g.alive_seats() if u != s) else 0.0
    if ev is not None:
        f[8] = ev.total / D
        f[9] = 1.0 if ev.lock else 0.0
        f[10] = 1.0 if ev.guess else 0.0
    f[11] = sum(1 for c in h if c[0] in DEF_KINDS) / 4
    f[12] = 1.0 if (EYE, None, None) in h else 0.0
    f[13] = 1.0 if (BEI, None, None) in h else 0.0
    f[14] = 1.0 if g.version == 'complex' else 0.0
    f[15] = len(g.draw) / 60
    f[63] = max((c[2] for c in h if c[0] == NUM), default=0) / 10
    return f


def play_feats(g, s, cands):
    base = state_feat(g, s)
    h = g.hands[s]
    hs = len(h)
    X = np.repeat(base[None, :], len(cands), axis=0)
    for i, p in enumerate(cands):
        f = X[i]
        m, c = p['main'], p.get('carry')
        f[16] = 1
        f[23 + KIDX[m[0]]] = 1
        f[38 + CIDX[c[0] if c else None]] = 1
        act = p.get('act')
        if act:
            f[46 + ('duel', 'swap', 'shuffle').index(act)] = 1
        shed = 1 + (1 if c else 0) + len(p.get('extra', [])) + p.get('bei_n', 0)
        if (m[0] == DISC and not c) or (c is not None and c[0] == DISC and m[0] != BDISC):
            shed += sum(1 for x in h if x[1] == (c[1] if c is not None else m[1])) - 1
        f[49] = shed / 5
        f[50] = max(0, hs - shed) / 10
        atk = sum(g.plus.get(x[0], 0) for x in (m, c) if x is not None) + (g.bounce.get(m[0], 0) if m[0] in BLACKS else 0) + p.get('bei_n', 0)
        f[51] = atk / 10
        f[52] = 1.0 if shed >= hs else 0.0
        used = [m] + ([c] if c else [])
        f[55] = (sum(1 for x in h if x[0] in DEF_KINDS) - sum(1 for x in used if x[0] in DEF_KINDS)) / 4
        f[56] = 1.0 if (EYE, None, None) in h and m[0] != EYE else 0.0
        nv = [x[2] for x in used if x[0] == NUM]
        f[57] = (nv[0] / 10) if nv else 0
        f[58] = (sum(1 for x in h if x[0] == NUM and x[2] >= 9) - sum(1 for v in nv if v >= 9)) / 3
        f[59] = 1.0 if (m[0] in (JUDGE, SKIP) or (c is not None and c[0] == SKIP)) else 0.0
        f[60] = 1.0 if m[0] == JUDGE else 0.0
        f[61] = 1.0 if (m[0] == REV or (c is not None and c[0] == REV)) else 0.0
        f[62] = 1.0 if (m[0] == SE or (c is not None and c[0] == SE)) else 0.0
    return X


def resp_feats(g, t, ev, cands):
    base = state_feat(g, t, ev)
    h = g.hands[t]
    hs = len(h)
    D = g.D()
    X = np.repeat(base[None, :], len(cands), axis=0)
    for i, a in enumerate(cands):
        f = X[i]
        if a['t'] == 'take':
            f[18] = 1
            f[50] = (hs + ev.total) / 10
            f[54] = (ev.total + (5 if ev.guess else 0)) / D
            f[55] = sum(1 for x in h if x[0] in DEF_KINDS) / 4
            continue
        f[17] = 1
        c = a['card']
        x = a.get('carry')
        f[23 + KIDX[c[0]]] = 1
        f[38 + CIDX[x[0] if x else None]] = 1
        used = 1 + (1 if x else 0) + len(a.get('extra', [])) + a.get('bei_n', 0)
        f[49] = used / 5
        f[50] = max(0, hs - used) / 10
        add = g.plus.get(c[0], 0) + g.bounce.get(c[0], 0) + (g.plus.get(x[0], 0) if x else 0)
        f[51] = add / 10
        f[52] = 1.0 if used >= hs else 0.0
        f[53] = 1.0
        newtot = (a.get('bei_n', 0) + min(ev.total, g.bei_harvest)) if c[0] == BEI else ev.total + add
        f[54] = newtot / D
        dk = [y for y in (c, x) if y is not None and y[0] in DEF_KINDS]
        f[55] = (sum(1 for y in h if y[0] in DEF_KINDS) - len(dk)) / 4
        f[56] = 1.0 if (EYE, None, None) in h else 0.0
        f[59] = 1.0 if (c[0] in (SKIP, JUDGE) or (x is not None and x[0] == SKIP)) else 0.0
        f[60] = 1.0 if c[0] == JUDGE else 0.0
        f[61] = 1.0 if (a['v'] == 'back') else 0.0
        f[62] = 1.0 if (c[0] == SE or (x is not None and x[0] == SE)) else 0.0
    return X


class NNPolicy(Heuristic):
    HID = 24

    def __init__(self, theta=None, **kw):
        super().__init__(**kw)
        self.P = F * self.HID + self.HID + self.HID + 1 + 4
        self.set(theta if theta is not None else np.zeros(self.P))

    def set(self, theta):
        self.theta = theta
        H = self.HID
        i = 0
        self.W1 = theta[i:i + F * H].reshape(F, H); i += F * H
        self.b1 = theta[i:i + H]; i += H
        self.W2 = theta[i:i + H]; i += H
        self.b2 = theta[i]; i += 1
        self.bet_b, self.bet_w, self.mer_b, self.mer_w = theta[i:i + 4]

    def mlp(self, X):
        return np.tanh(X @ self.W1 + self.b1) @ self.W2 + self.b2

    def choose_play(self, g, s, cands):
        hs = np.asarray(self.play_scores(g, s, cands), dtype=float)
        win = hs >= 1e5
        if win.any():
            return int(np.argmax(hs))
        sc = hs / 10 + self.mlp(play_feats(g, s, cands))
        return int(np.argmax(sc))

    def choose_resp(self, g, t, ev, cands):
        hs = np.asarray(self.resp_scores(g, t, ev, cands), dtype=float)
        if (hs >= 1e5).any():
            return int(np.argmax(hs))
        sc = hs / 10 + self.mlp(resp_feats(g, t, ev, cands))
        return int(np.argmax(sc))

    def want_bet(self, g, u, ev, nbets):
        if ev.total < 0.5 * g.D() or len(g.hands[u]) >= 14:
            return False
        z = self.bet_b * 3 + self.bet_w * 3 * (ev.total / g.D() - 0.5)
        base = self.p_follow if nbets else self.p_bet
        p = min(1.0, max(0.0, base + 0.25 * np.tanh(z)))
        return g.policy_rng.random() < p

    def want_mercy(self, g, s):
        thr = self.mercy_at - 4 * np.tanh(self.mer_b) - 2 * np.tanh(self.mer_w) * (g.D() / 15 - 1)
        return len(g.hands[s]) >= thr
