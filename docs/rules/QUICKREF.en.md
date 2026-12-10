# Quick Rules (in-game text, English)

English counterpart of `QUICKREF.md`, page for page. Terms follow `docs/i18n/GLOSSARY.md`.
Use verbatim (line breaks, bold and layout may change; wording may not). The "Basis" lines are for review only and are not shown in the game.

---

## Page 1 · Playing a Turn

**Goal**: the first player to empty their hand wins. If everyone else is eliminated, the last player standing also wins.

- **Play one card**: same color, or same number / symbol.
- **Wilds can be played any time**: alone, or carrying one colored card — both take effect. A Wild played alone needs a called color; a Wild carrying a card takes that card's color and symbol. **Death Eye and Last Stand are the exception: play them alone, never with a carry.**
- **If you can play, you must.** You may not draw by choice. Only with nothing playable do you draw 1: play it if you can (also together with a Wild from your hand), otherwise pass.
- **Play your last card**: you win at once — even in the middle of a chain.
- **When several effects happen together**: number effect → Wild effect → colored effect (Counter → Dodge → Ban) → draw.
- **Dodge on your turn**: once this play resolves, you play again; if you then have nothing playable, draw 1 and stop — that card can't be played right away.
- **Counter on your turn**: reverses direction. With only 2 players left, the turn still passes to the other player.
- **After 120 normal turns** with no winner: the player with the fewest cards wins.

> Basis: RULEBOOK §1, §4, §9; R-05, R-08, R-11, R-19, R-28, R-30.

## Page 2 · Chains

Playing a Draw card, a Ban or a Verdict passes the penalty to the **next player**. Whoever it hits is the **target**: answer with one card, or take it.
**Only the target plays — one card at a time, and it must fit: same color or same symbol as the card before it (exactly like a normal play). A Draw card stacks on any Draw card; Wilds always fit.**
Example: after a red Counter, a green +2 is illegal; a red +2, a Counter of any color, or any Wild is legal.

| Play | Effect |
|---|---|
| +2 / +4 / Wild +6 / Wild +10 | **Raise**: add to the total, pass it on |
| Counter | **Bounce back**: back to whoever passed it to you |
| Wild Parry +4 / +8 | **Raise and bounce**: total +4 / +8, back to whoever passed it to you |
| Dodge | **Dodge**: pass it on; until the penalty comes back round to your seat, you can't be hit |
| Ban / Verdict | **Lock**: pass it on and lock the chain (a Verdict also calls a color) |
| Wild Discard + a colored action card | Answer as that action card, then discard any number of cards of its color |
| Last Stand | Secretly discard up to half your hand (max 10); new total = cards discarded + old total; bounce back |
| **Take it** | With a Verdict in play, first flip cards until the called color and keep them all; then draw the total. You lose your turn |

- **While locked you may only play**: Dodge, Counter, Parry, Last Stand (a Wild Discard only with a Dodge or Counter). The lock lasts until the chain ends.
- **Bouncing back**: if the player to return it to is protected or out, keep going back up the table; if nobody can take it, you can't play that card.
- **Cards taken ≥ Kill Line** → Kill Moment. Flipped cards count too.

> Basis: RULEBOOK §5; R-01, R-06, R-12, R-13, R-14, R-15, R-16.

## Page 3 · Kill Moment

When the cards you take in one go reach the **Kill Line** (20 at the start, −5 per elimination, minimum 5), in order:

1. Holding **Death Eye**: reveal and discard it. You survive and keep every card.
2. Holding **Last Stand**: reveal and discard it. The whole stack goes to the chain's initiator, who must take it and can only save themselves with Death Eye or Mercy. You can't throw back a chain you started yourself (including a duel you started).
3. Neither: you're **eliminated**.

- Holding both, you choose which to reveal.
- If Death Eye or Last Stand is the only card left in your hand, revealing it empties your hand — **you win**.
- A Legend card inside the stack you just took can't save you this time.
- Mercy can't save you at a Kill Moment — except for an initiator hit by a Last Stand backlash.

**When someone is eliminated**: their hand goes to the bottom of the draw pile; the Kill Line drops by 5; the last raiser takes 1 coin from the Common Pool (if there is one); the eliminated player's coin goes to whoever bet right, else to the duel winner, else to the Common Pool.

> Basis: RULEBOOK §6, §7; R-02, R-17, R-18, R-25, R-26.

## Page 4 · Legend Cards

| Card | On your turn | In a chain | At a Kill Moment |
|---|---|---|---|
| Death Eye | Take the top 5 cards of the draw pile into your hand, then put back the same number in any order (only you see them). Play it alone, never with a carry | Can't be played | You survive and keep every card |
| Last Stand | Secretly discard up to half your hand (max 10) to the bottom of the pile; the next player takes the same number as a penalty. Play it alone, never with a carry | Discard up to half (max 10), add it to the total, bounce back; playable while locked | The whole stack goes to the initiator |

- "Half" counts the cards **left** after playing Last Stand (and any carried card), rounded down.
- With fewer than 5 cards in the draw pile, Death Eye takes what's there and puts back the same number.

> Basis: RULEBOOK §7; R-07, R-14, R-17, R-20.

## Page 5 · Coins

One each, used once; pick a side when you use it. **You can press it on someone else's turn too**: it applies at the next safe point (before the next turn starts, or before anyone's next decision).

**Mercy**: put your hand at the bottom of the draw pile and draw 10; your coin goes to the Common Pool. Using Mercy while hit by a chain, you're still the target.
Using Mercy against a Last Stand backlash: that stack is void, and you don't redraw.

**Malice · Bet**: flip your coin to Malice and bet on the **next event** (the next chain or the next duel). One already under way doesn't count; one bet per player at a time.

| Event result | Effect |
|---|---|
| Someone is eliminated | Everyone who bet takes their coin back, then they take turns, in betting order, splitting the Malice Pot and the eliminated player's coins |
| Nobody is eliminated | The bet coins go into the Malice Pot |

- If a bettor is eliminated in that event, their coin goes to the Common Pool.

> Basis: RULEBOOK §8; R-18, R-25, R-26.

## Page 6 · Number Effects (a Wild carrying 0 / 7 / 10)

Only a 0 / 7 / 10 carried by a Wild can trigger its effect, and you may choose not to (then it's just a carried card).
**First-Round Protection** (on by default): no number effects during the first N normal turns (N = number of players).

**0 · Duel**
1. Pick an opponent. They can cancel with a Parry, or refuse with a Dodge.
2. Both commit one colored number card face down (if you have one, you must; with none, it counts as 0).
3. High wins. Starting with the opponent, players may take turns playing a colored Counter to switch to Low wins, and another to switch back; once two players in a row pass, both cards are revealed. No Wilds during a duel.
4. A tie goes against the player who started the duel.
5. The loser draws half the Kill Line (rounded down) + the Wild's draw value; if that reaches the Kill Line, it's a Kill Moment. The Wild's draw no longer hits the next player.

**7 · Swap**: pick a player and swap seats. Hands stay at their seats; coins and bets move with the players. They can cancel with a Dodge or bounce it with a Counter; if bounced, you need another Counter to push the swap through.

**10 · Big Shuffle**: everyone taking part mixes their hands together, shuffles, and draws back the same number they had. Play a Dodge: you sit out. Play a Counter: veto the Big Shuffle; others can Counter again to veto your veto.

> Basis: RULEBOOK Appendix B; R-03, R-09, R-21, R-22 (③ must commit, ④⑤ switch then reveal), R-23, R-24.

## Page 7 · Card Reference

(Each row shows the real card face.)

| Card | On your turn | In a chain | While locked |
|---|---|---|---|
| Number 0–10 | Match color or number | Can't be played | ✗ |
| Counter | Reverse direction | Bounce back | ✓ |
| Ban | Next player is locked: Dodge or bounce it back, or lose their turn | Pass it on and lock | ✗ |
| Dodge | Play again | Pass it on; you're protected | ✓ |
| +2 / +4 | Next player +2 / +4 | Raise | ✗ |
| Discard All | Discard every card of that color in your hand (no effect when carried by a Wild) | Can't be played | ✗ |
| Wild +6 / +10 | Next player +6 / +10 | Raise | ✗ |
| Wild Parry +4 / +8 | Next player +4 / +8 | Raise 4 / 8 and bounce back | ✓ |
| Verdict | Call a color; next player is locked | Lock and call a color | ✗ |
| Wild Discard | Call a color, then discard any number of that color | Answer with a carried colored action card, then discard that color | Only carrying a Dodge or Counter |
| Last Stand | Discard up to half; next player takes as many. Play it alone, never with a carry | Discard up to half, add the total, bounce back | ✓ |
| Death Eye | Take the top 5, put back 5. Play it alone, never with a carry | Can't be played | ✗ |

> Basis: RULEBOOK Appendix A; R-04, R-06, R-15.

## Page 8 · Kill Combos & Tips

**Kill combos**
- **Chokehold**: Wild +10 carrying a Ban. The next player faces 10 cards and is locked — no raising. Once the Kill Line is down to 10, it's lethal. Counter it: always keep a Dodge or Counter.
- **Borrowed Blade**: someone else's chain reaches you already ≥ the Kill Line: take it on purpose and reveal Last Stand at the Kill Moment — the whole stack goes to the initiator. Check whether their coin is still there first.
- **Midnight Duel**: Wild +10 carrying a 0. At Kill Line 20 the duel loser draws 10 + 10 = 20 — straight into a Kill Moment. Keep a big number and a colored Counter; a tie goes against you.
- **Switcheroo**: a Wild carrying a 7 — swap seats with the player on 1 card. Their last card becomes yours; your fistful becomes theirs.
- **Pile On**: bet with Malice first, then start the chain (a chain already running doesn't count).

**Tips**
1. Only four kinds of card work while locked: Dodge, Counter, Parry, Last Stand — and a Wild Discard carrying a Dodge or Counter. Always keep one.
2. Dodge does double duty: on your turn you play again; in a chain it passes and keeps you safe until the penalty comes back round.
3. Check before you Counter: protected or eliminated players are skipped; if nobody can take it, you can't play it.
4. Last Stand's "half" counts the cards left after playing it: the bigger your hand, the more you dump — up to 10.
5. Mercy is the antidote to a Last Stand backlash — don't waste it.
6. When you play a Verdict on your turn, carry a +2 / +4: your opponent flips, then draws.
7. Keep a reaction card for last: when a chain hits you, play your Dodge / Counter / Parry and win on the spot.
8. If Death Eye or Last Stand is your last card, a Kill Moment wins you the game.

> Basis: poster "Kill combos" and "Tips" (checked against R-02, R-05, R-08, R-17, R-18, R-21, R-23, R-26).

## Optional Rules (Settings; apply from the next game)

| Rule | Default | What it does |
|---|---|---|
| First-Round Protection | On | No number effects during the first N normal turns |
| Bet Boost | Off | Each bet adds +3 to the next event's penalty |
| Last Stand Cap 5 | Off | Last Stand discards at most 5 cards |

> Basis: RULEBOOK Appendix D; R-03, R-26.
