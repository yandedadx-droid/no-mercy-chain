from stations import STATIONS as ORIGINAL
from stations_extra import STATIONS as EXTRA
from stations_party import STATIONS as PARTY

from enrich import enrich


def _layered(fn, sid):
    def build():
        return enrich(fn(), sid)
    build.__name__ = fn.__name__
    return build


STATIONS = [(sid, name, desc, [_layered(f, sid) for f in fns]) for sid, name, desc, fns in ORIGINAL + EXTRA + PARTY]

STATION_EN = {
    "event-horizon": "Cinematic minimalism: pipe organ, ticking clocks, string spiccato and Shepard tones.",
    "new-world-overdrive": "Dvořák's New World, rebuilt in glass, steel and industrial percussion.",
    "high-noon-chain": "Spaghetti western: tremolo guitar, whistling and the Andalusian cadence.",
    "bund-after-dark": "1930s Shanghai jazz: clarinet, walking bass, brushed drums and record crackle.",
    "neon-multiverse": "Modern electronic: synthwave, drum & bass and electro-funk.",
    "wild-card-party": "Party time: ska brass, samba, chiptune funk and swing big band, 112-124 BPM, all major keys, locked to the pace of play.",
    "filter-disco": "French filter house sampled from your reference mix: filter sweeps, sidechain pump and a robot-voice synth (126 / 135 BPM, F major)."
}
