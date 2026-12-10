export const slowBpm = 100;

export interface MenuTrackPick {
  stationId: string;
  trackIndex: number;
}

interface TrackTempo { bpm?: number }
interface StationTracks { id: string; tracks: readonly TrackTempo[] }

function usableBpm(track: TrackTempo): number | undefined {
  return typeof track.bpm === 'number' && Number.isFinite(track.bpm) ? track.bpm : undefined;
}

export function slowTrackIndexes(tracks: readonly TrackTempo[]): number[] {
  if (!tracks.length) return [];
  const slow = tracks.flatMap((track, index) => {
    const bpm = usableBpm(track);
    return bpm !== undefined && bpm <= slowBpm ? [index] : [];
  });
  if (slow.length) return slow;
  const ranked = tracks
    .map((track, index) => ({index, bpm: usableBpm(track) ?? Infinity}))
    .sort((a, b) => a.bpm - b.bpm || a.index - b.index);
  const count = Math.max(1, Math.ceil(tracks.length / 3));
  return ranked.slice(0, count).map(item => item.index).sort((a, b) => a - b);
}

export function menuTrackCandidates(stations: readonly StationTracks[]): MenuTrackPick[] {
  const all = stations.flatMap(station => station.tracks.map((track, trackIndex) =>
    ({stationId:station.id, trackIndex, bpm:usableBpm(track)})));
  if (!all.length) return [];
  const slow = all.filter(candidate => candidate.bpm !== undefined && candidate.bpm <= slowBpm);
  if (slow.length) return slow.map(({stationId, trackIndex}) => ({stationId, trackIndex}));

  const ranked = [...all].sort((a, b) => (a.bpm ?? Infinity) - (b.bpm ?? Infinity));
  const keep = ranked.slice(0, Math.max(1, Math.ceil(all.length / 3)));
  return keep.map(({stationId, trackIndex}) => ({stationId, trackIndex}));
}

export interface MenuTrackOptions {

  previousStation?: string;

  previousTrack?: number;
  random?: () => number;
}

export function pickMenuTrack(stations: readonly StationTracks[], options: MenuTrackOptions = {}): MenuTrackPick | undefined {
  const all = menuTrackCandidates(stations);
  if (!all.length) return undefined;
  let candidates = all;
  if (all.length > 1 && options.previousStation) {
    const withoutStation = all.filter(candidate => candidate.stationId !== options.previousStation);
    if (withoutStation.length) candidates = withoutStation;
    const withoutRepeat = candidates.filter(candidate =>
      candidate.stationId !== options.previousStation || candidate.trackIndex !== options.previousTrack);
    if (withoutRepeat.length) candidates = withoutRepeat;
  }
  const random = options.random ?? Math.random;
  const value = random();
  const position = Math.min(candidates.length - 1, Math.max(0, Math.floor((Number.isFinite(value) ? value : 0) * candidates.length)));
  return candidates[position];
}
