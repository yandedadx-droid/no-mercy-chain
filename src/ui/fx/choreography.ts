import type { GameEvent, PlayerView } from '../../app';
import { addVoiceAccent, impactBoundary, measure, onFrame, refreshInterval } from './clock';
import { takeHandOrigins } from './handOrigin';
import { acquireFlights, releaseFlights } from './flightPool';
import type { FlightAnchor } from './flights';
import { scenes, type Beat } from './score';
import './highlights.css';

const lampModes: Partial<Record<Beat['key'],string>> = {
  'chain.start':'chain','kill.warning':'warning','kill.moment':'kill','kill.eliminated':'out',
  'uno.call':'uno','game.victory':'victory','game.defeat':'defeat',
};

export function choreograph(root: HTMLElement, event: GameEvent, view: PlayerView) {
  const scene = scenes.get(event);
  if (!scene?.beats.length) return;
  const motion = scene.motion;
  const table = root.closest<HTMLElement>('.table-page')!;
  const doc = root.ownerDocument;
  const hand = event.type === 'cardPlayed' && event.seat === view.seat ? takeHandOrigins(table) : undefined;
  const preference = table.closest<HTMLElement>('[data-reduced]')!;
  const reduced = () => preference.dataset.reduced === 'true';
  const actors: Animation[] = [];
  const marked: [Element,string][] = [];
  function mark(el: Element | null, name: string) {
    if (!el) return;
    el.classList.add(name);
    marked.push([el,name]);
  }
  let mounted = true;
  function animate(el: Element | null, frames: Keyframe[], duration: number, start: number,
    fill: FillMode = 'none') {
    if (!el || reduced() || doc?.hidden) return;
    const animation = el.animate(frames,{duration:Math.max(1,duration),fill});
    animation.startTime = start;
    actors.push(animation);
    return animation;
  }
  const seat = (n: number) => table.querySelector<HTMLElement>('[data-fx-seat="'+n+'"]')!;
  const rectangles = new Map<number, DOMRect>();
  function seatRect(n:number) {
    const cached = rectangles.get(n);
    if (cached) return cached;
    const rect = seat(n).getBoundingClientRect();
    rectangles.set(n,rect);
    return rect;
  }

  if (scene.deal) view.seats.forEach((_,n) => seatRect(n));
  const target = event.type === 'chainStarted' ? event.chain.target : event.type === 'chainPassed' || event.type === 'chainBounced' ? event.to :
    event.type === 'chainLocked' ? view.chain?.target : 'seat' in event ? event.seat : undefined;
  const focus = target === undefined ? null : seat(target);
  const origin = root.getBoundingClientRect();
  const draw = table.querySelector('.draw-anchor img')!.getBoundingClientRect();
  const discard = table.querySelector('.discard-anchor img')!.getBoundingClientRect();
  root.style.setProperty('--pile-x',discard.left + discard.width/2 - origin.left + 'px');
  root.style.setProperty('--pile-y',discard.top + discard.height/2 - origin.top + 'px');
  const flights = [...root.querySelectorAll<HTMLElement>('.fx-flight')];
  const pooled = motion ? acquireFlights(root, motion.flights) : [];
  function rectFor(anchor: FlightAnchor, seatNumber?: number) {
    if (anchor === 'draw') return draw;
    if (anchor === 'discard') return discard;
    if (anchor === 'hand') return (table.querySelector<HTMLElement>('[data-testid="hand"]') ?? table.querySelector<HTMLElement>('.hand')!).getBoundingClientRect();
    return seatRect(seatNumber ?? 0);
  }
  function fadeFlight(flight: HTMLElement, start: number) {
    if (doc?.hidden) return;
    flight.setAttribute('data-fade','true');
    const animation = flight.animate([{opacity:0},{offset:.25,opacity:.9},{opacity:0}],{duration:150});
    animation.startTime = start;
    actors.push(animation);
  }
  const progress = table.querySelector<HTMLOutputElement>('.deal-progress output');
  const deal = scene.deal;
  const word = root.querySelector('.fx-word');
  const debug = new URLSearchParams(location.search).get('debug') === '1';
  const pending = new Set(scene.beats);
  interface Plan { boundary:number; witness?:Animation; animations:Animation[]; observed?:number }
  const plans = new Map<Beat,Plan>();
  function record(beat: Beat, frame: number) {
    if (!debug || !beat.playback) return;
    beat.observedFrame = frame;
    const offset = beat.offset ?? 0;
    measure(beat.key,beat.playback.outputStart+offset,beat.hitMs,frame,beat.playback.contextStart+offset/1000);
    if (beat.accentAt !== undefined) addVoiceAccent(beat);
  }
  const first = scene.beats[0];
  if (first) root.style.setProperty('--windup',Math.max(1,first.at-performance.now())+'ms');

  function schedule(beat: Beat, i: number) {
    if (!mounted || scene!.abort.signal.aborted) return;
    const at = impactBoundary(beat.at,refreshInterval());
    const begin = actors.length;
    const plan: Plan = {boundary:at,animations:[]};
    plans.set(beat,plan);

    function hit(el: Element | null, frames: Keyframe[], duration: number, fill: FillMode = 'none') {
      const animation = animate(el,frames,duration,at,fill);
      plan.witness ??= animation;
    }

    function bump(frames: Keyframe[], duration: number) {
      table.querySelectorAll('.arena .piles, .arena .opponents').forEach(el => hit(el, frames, duration));
    }
    const mainLanding = beat.key === 'card.play' || beat.key === 'card.play.alt';
    const landing = event.type === 'cardPlayed'
      ? mainLanding ? event.card : beat.key === 'card.carry' ? event.carry : null : null;
    if (landing?.kind === 'wild10') {
      hit(root.querySelector('.plus-ten-impact'),[
        {opacity:1,transform:'translate(-50%,-50%) scale(.72)'},
        {offset:.42,opacity:1,transform:'translate(-50%,-65%) scale(1.35) rotate(-5deg)'},
        {opacity:0,transform:'translate(-50%,-80%) scale(1.05)'},
      ],225);
    }
    if (landing?.kind === 'counter' || landing?.kind === 'parry4' || landing?.kind === 'parry8'
      || beat.key === 'chain.counter' || beat.key === 'chain.parry') {
      hit(root.querySelector('.parry-arrow'),[
        {opacity:1,transform:'translate(-50%,-50%) rotate(-100deg) scale(.8)'},
        {offset:.6,opacity:1,transform:'translate(-50%,-50%) rotate(65deg) scale(1.08)'},
        {opacity:0,transform:'translate(-50%,-50%) rotate(110deg) scale(.96)'},
      ],240);
    }
    if (beat.key === 'chain.flip') {
      const face = root.querySelector('.peel-card');
      animate(face,[{transform:'scale(1)'},{offset:.7,transform:'scale(.93)'},{transform:'scale(.93)'}],
        at-scene!.start,scene!.start);
      hit(face,[{transform:'scale(.93)'},{transform:'scale(1.04)'},{transform:'none'}],155);
    }
    if (beat.key === 'kill.laststand') {
      bump([{transform:'translateY(2px)'},{transform:'translateY(-2px)'},{transform:'none'}],155);
    }

    if (beat.key === 'chain.start' || beat.key === 'chain.plus' || beat.key === 'chain.pass') {
      hit(table.querySelector('.polygon-table .chain-count'),
        [{transform:'scale(.88)'},{offset:.45,transform:'scale(1.12)'},{transform:'none'}],260);
    }
    if (beat.key.startsWith('egg.')) {
      hit(table.querySelector('.egg-banner span') ?? word ?? table.querySelector('.discard-anchor'),
        [{scale:'1.06'},{scale:'1'}],125);
    }
    const flightIndex = beat.flight;
    const flight = flightIndex !== undefined ? pooled[flightIndex] : flights[beat.flight ?? i];
    if (flight) {
      let from: DOMRect;
      let to: DOMRect;
      let inspectedFace: DOMRect | undefined;
      if (motion && flightIndex !== undefined) {
        const leg = motion.flights[flightIndex];
        from = rectFor(leg.from, leg.fromSeat);
        to = rectFor(leg.to, leg.toSeat);
      } else {
        inspectedFace = landing ? hand?.get(landing.id) : undefined;
        from = inspectedFace || (event.type === 'cardPlayed' ? seatRect(event.seat) : draw);
        to = deal ? seatRect(deal.seats[i]) : event.type === 'drew' ? seatRect(event.seat) : discard;
      }
      const x = from.x+from.width/2, y = from.y+from.height/2;
      const dx = to.x+to.width/2-x, dy = to.y+to.height/2-y;
      flight.style.left = x-origin.x+'px';
      flight.style.top = y-origin.y+'px';
      const pose = (x:number,y:number,r:number,s:number) => 'translate(-50%,-50%) translate('+x+'px,'+y+'px) rotate('+r+'deg) scale('+s+')';
      flight.style.willChange = 'transform, opacity';
      const start = motion && flightIndex !== undefined ? at-motion.flightMs
        : deal ? at-deal.flight
        : scene!.start + (i ? (first.at-scene!.start)*.75 : 0);
      if (reduced()) {

        fadeFlight(flight, at-60);
      } else {
        const initialScale = inspectedFace ? inspectedFace.width / Math.max(1,flight.offsetWidth) : .84;
        const flightAnimation = animate(flight,[{transform:pose(0,0,inspectedFace ? 0 : -9,initialScale),opacity:inspectedFace ? 1 : 0},{offset:.18,transform:pose(dx*.06,dy*.06-16,-14,1),opacity:1},
          {offset:.55,transform:pose(dx*.53,dy*.53-40,8,1.08),opacity:1},{transform:pose(dx,dy,4,1),opacity:1}],at-start,start,inspectedFace ? 'backwards' : 'none');
        if (flightAnimation) flightAnimation.onfinish = () => flight.style.removeProperty('will-change');
      }
    }
    const mode = lampModes[beat.key];
    if (mode) hit(root.querySelector('[data-light="'+mode+'"]'),[{opacity:1},{offset:.35,opacity:.72},{opacity:1}],160,'forwards');
    if (event.type === 'gameOver' || event.type === 'killMoment') {
      hit(root.querySelector('.screen-burst'),[{opacity:1,transform:'scale(.65) rotate(-10deg)'},{transform:'scale(1.1)'},{opacity:1,transform:'none'}],180,'forwards');
      hit(root.querySelector('.kill-stamp'),[{opacity:0},{offset:.45,opacity:0,transform:'scale(1.5)'},{opacity:1,transform:'rotate(-8deg)'}],220,'forwards');
    }
    if (deal) {
      hit(seat(deal.seats[i]),[{transform:'scale(.97)'},{transform:'scale(1.02)'},{transform:'none'}],110);
      if (i === deal.seats.length-1) {
        table.querySelectorAll('.hand-card').forEach((el,n) => {
          if (table.dataset.quality === 'light' && n >= 3) return;
          animate(el,[{transform:'perspective(480px) rotateY(90deg)',opacity:0},{offset:.7,transform:'perspective(480px) rotateY(-9deg)',opacity:1},
            {transform:'none',opacity:1}],Math.min(160,deal.flight*.4),at+n*Math.min(18,deal.step),'both');
        });
      }
    } else if (mainLanding || beat.key === 'card.carry') {
      hit(table.querySelector('.discard-anchor'),[{transform:'scale(.92) translateY(4px)'},{transform:'scale(1.04)'},{transform:'none'}],180);
      hit(root.querySelector('.dust'),[{opacity:1,transform:'scale(.45)'},{opacity:0,transform:'scale(1.6)'}],210);
      bump([{transform:'translateX(2px)'},{transform:'translateX(-2px)'},{transform:'none'}],150);
      hit(table.querySelector('.previous-top'),[{opacity:0},{opacity:0}],1,'forwards');
      const opacity = mainLanding ? 1 : 0;
      hit(table.querySelector('.carried-top'),[{opacity},{opacity}],1,'forwards');
    } else {
      if (event.type === 'killMoment' && focus) {
        const rect = seatRect(event.seat);
        root.style.setProperty('--focus-x',rect.x+rect.width/2+'px');
        root.style.setProperty('--focus-y',rect.y+rect.height/2+'px');
        animate(focus,[{transform:'scale(1)'},{transform:'scale(1.14)'}],at-scene!.start,scene!.start);
      }
      if (event.type === 'eliminated' && focus) {
        const pieces = target === view.seat ? table.querySelectorAll('.hand-card .face') : focus.querySelectorAll('.backs img');
        pieces.forEach((el,n) => {
          if (table.dataset.quality === 'light' && n >= 3) return;
          const side = n%2 ? 1 : -1;
          hit(el,[{opacity:1},{transform:'translate('+side*12+'px,8px) rotate('+side*24+'deg)',opacity:.15}],200);
        });
      }
      if (focus && ['chainStarted','chainPassed','chainBounced','took','killMoment','eliminated','drew'].includes(event.type)) {
        const count = 'count' in event ? event.count : 'total' in event ? event.total : view.chain?.total ?? 1;
        const shift = Math.min(12,2+count/3);
        const frames = [{transform:'translateX('+shift+'px)'},{transform:'translateX('+(-shift)+'px)'},{transform:'none'}];
        hit(focus,frames,200);
        if (target === view.seat) hit(table.querySelector('.hand'),frames,200);
      }
      hit(word ?? root.querySelector('.fx-reveal, .riffle'),[{transform:'scale(1.12)',opacity:1},{transform:'scale(.97)'},{transform:'scale(1)',opacity:1}],160,'forwards');
    }
    plan.animations = actors.slice(begin);
  }

  for (const el of [...flights, ...pooled]) { el.style.animation='none'; el.style.opacity='0'; }
  const counter = root.querySelector<HTMLElement>('.fx-counter');
  let landedFlights = 0;
  scene.beats.forEach((beat,i) => {
    if (!deal && (hand || !beat.ready)) schedule(beat,i);
    if (!beat.ready) return;
    void beat.ready.then(() => {
      const plan = plans.get(beat);
      if (!plan) { if (!deal) schedule(beat,i); return; }

      if (plan.observed !== undefined) { record(beat,plan.observed); return; }
      if (!mounted || !beat.playback) return;
      const boundary = impactBoundary(beat.at,refreshInterval());
      for (const animation of plan.animations) {
        if (typeof animation.startTime === 'number') animation.startTime += boundary-plan.boundary;
      }
      plan.boundary = boundary;
    });
  });
  let landed = 0;
  const stop = onFrame(frame => {
    for (const beat of pending) {

      if (deal && beat.at-frame > deal.flight + 16) continue;
      if (!plans.has(beat)) schedule(beat,scene.beats.indexOf(beat));
      const plan = plans.get(beat);
      if (!plan || frame < plan.boundary) continue;
      const sampled = plan.witness?.currentTime;
      if (typeof sampled === 'number' && sampled < 0) continue;
      pending.delete(beat);
      if (root.dataset.hit !== beat.key) root.dataset.hit = beat.key;
      if (beat.key === 'chain.start') root.dataset.chain = 'true';
      if (beat.key === 'chain.lock') {
        root.dataset.lockLanded = 'true';
        mark(focus,'lock-landed');
      }
      if (beat.key === 'kill.laststand') {
        root.dataset.standLanded = 'true';
        const light = table.dataset.quality === 'light';
        for (const selector of ['.hand-card .face','.opponent .backs img','.card-symbol-layer']) {
          const nodes = table.querySelectorAll(selector);

          nodes.forEach((el,n) => {
            if (!light || n < 3 || el.closest('.discard-anchor')) {
              mark(el,selector === '.card-symbol-layer' ? 'stand-symbol' : 'stand-bounce');
            }
          });
        }
      }
      if (event.type === 'cardPlayed') {
        mark(table.querySelector('.previous-top'),'landed');
        const carried = table.querySelector('.carried-top');
        if (beat.key === 'card.play' || beat.key === 'card.play.alt') mark(carried,'landed');
        if (beat.key === 'card.carry') carried?.classList.remove('landed');
      }
      if (beat.key === 'kill.warning') root.dataset.warning = 'true';
      if (deal && progress) {
        progress.value = ++landed+' / '+deal.seats.length;
        if (landed === deal.seats.length) progress.parentElement!.hidden = true;
      }
      if (motion && beat.flight !== undefined) {
        landedFlights++;
        if (counter) counter.textContent = '+' + Math.round(motion.total * landedFlights / motion.flights.length);
        root.dataset.flightLanded = String(landedFlights);
      }
      plan.observed = frame;
      record(beat,frame);
    }
    if (!pending.size) stop();
  });
  const cancelMotion = () => actors.forEach(a => a.cancel());
  const hide = () => { if (doc?.hidden) cancelMotion(); };
  doc?.addEventListener('visibilitychange',hide);
  const observer = new MutationObserver(() => { if (reduced()) cancelMotion(); });
  observer.observe(preference,{attributes:true,attributeFilter:['data-reduced']});
  return () => {
    mounted=false;
    stop();
    observer.disconnect();
    doc?.removeEventListener('visibilitychange',hide);
    cancelMotion();
    for (const [el,name] of marked) el.classList.remove(name);
    releaseFlights(pooled);
  };
}
