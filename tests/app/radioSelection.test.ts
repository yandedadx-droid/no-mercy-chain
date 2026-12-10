import { describe, expect, it } from 'vitest';
import { menuTrackCandidates, pickMenuTrack, slowTrackIndexes } from '../../src/ui/start/radioSelection';

const stations = [
  {id:'fast', tracks:[{bpm:120}, {bpm:140}]},
  {id:'slow', tracks:[{bpm:72}, {bpm:96}, {bpm:132}]},
  {id:'mid', tracks:[{bpm:100}, {bpm:101}]},
];

describe('T-033 menu radio draws slow cover tracks', () => {
  it('keeps only tracks at or below 100 BPM', () => {
    expect(slowTrackIndexes(stations[1].tracks)).toEqual([0, 1]);
    expect(slowTrackIndexes(stations[2].tracks)).toEqual([0]);
    expect(slowTrackIndexes([{bpm:120}, {bpm:140}])).toEqual([0]);
    expect(slowTrackIndexes([])).toEqual([]);
  });

  it('falls back to the slowest third when a station has no slow track', () => {
    const six = [{bpm:150}, {bpm:110}, {bpm:135}, {bpm:101}, {bpm:170}, {bpm:120}];

    expect(slowTrackIndexes(six)).toEqual([1, 3]);
    expect(slowTrackIndexes([{bpm:130}, {bpm:105}, {bpm:140}])).toEqual([1]);

    expect(slowTrackIndexes([{bpm:150}, {}, {bpm:160}])).toEqual([0]);
  });

  it('lists only slow candidates across stations', () => {
    expect(menuTrackCandidates(stations)).toEqual([
      {stationId:'slow', trackIndex:0},
      {stationId:'slow', trackIndex:1},
      {stationId:'mid', trackIndex:0},
    ]);

    expect(menuTrackCandidates([{id:'fast', tracks:[{bpm:120}]}, {id:'calm', tracks:[{bpm:90}]}]))
      .toEqual([{stationId:'calm', trackIndex:0}]);
  });

  it('uses the slowest third of the whole catalog only when nothing is slow', () => {
    const none = [
      {id:'a', tracks:[{bpm:130}, {bpm:110}]},
      {id:'b', tracks:[{bpm:120}, {bpm:140}]},
    ];
    expect(menuTrackCandidates(none)).toEqual([
      {stationId:'a', trackIndex:1},
      {stationId:'b', trackIndex:0},
    ]);
  });

  it('avoids an immediate station repeat and an immediate track repeat', () => {
    const pair = [{id:'a', tracks:[{bpm:80}]}, {id:'b', tracks:[{bpm:90}]}];
    expect(pickMenuTrack(pair, {previousStation:'a', random:() => 0})).toEqual({stationId:'b', trackIndex:0});
    const single = [{id:'a', tracks:[{bpm:80}, {bpm:90}]}];
    expect(pickMenuTrack(single, {previousStation:'a', previousTrack:0, random:() => 0}))
      .toEqual({stationId:'a', trackIndex:1});
    expect(pickMenuTrack(single, {previousStation:'a', previousTrack:1, random:() => .999}))
      .toEqual({stationId:'a', trackIndex:0});
  });

  it('handles an empty station list without throwing', () => {
    expect(pickMenuTrack([])).toBeUndefined();
  });
});
