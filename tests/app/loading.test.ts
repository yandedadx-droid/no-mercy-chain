import { describe, expect, it, vi } from 'vitest';
import { dictionaries, translate } from '../../src/i18n';
import { assetUrl, defaultLoadingCue, loadingCueFromManifest, preloadLoadingAssets } from '../../src/ui/loading/preload';

describe('loading transition', () => {
  it('keeps the Chinese and English loading dictionaries in sync', () => {
    const zh = dictionaries.zh;
    const en = dictionaries.en;
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    expect(translate('zh', 'loading.progress', {percent:42})).toBe('加载中 42%');
    expect(translate('en', 'loading.progress', {percent:42})).toBe('Loading 42%');
  });

  it('uses the manifest hit point and falls back per skin', () => {
    expect(loadingCueFromManifest({loading:{comic:{file:'custom.m4a',hitMs:1234}}}, 'comic'))
      .toEqual({file:'custom.m4a', hitMs:1234});
    expect(loadingCueFromManifest({loading:{comic:{file:'broken.m4a',hitMs:-4}}}, 'comic'))
      .toEqual({file:'broken.m4a', hitMs:0});
    expect(defaultLoadingCue('vintage')).toEqual({file:'audio/music/_loading/vintage.m4a', hitMs:1878});
    expect(loadingCueFromManifest(undefined, 'vintage')).toEqual(defaultLoadingCue('vintage'));
  });

  it('joins Vite base paths without duplicating slashes', () => {
    expect(assetUrl('./', '/backgrounds/comic/cosmos.webp')).toBe('./backgrounds/comic/cosmos.webp');
    expect(assetUrl('/game/', 'audio/manifest.json')).toBe('/game/audio/manifest.json');
    expect(assetUrl('/game/', 'https://cdn.test/file.m4a')).toBe('https://cdn.test/file.m4a');
  });

  it('reports completion when the browser resource APIs are unavailable', async () => {
    const onProgress = vi.fn();
    const result = await preloadLoadingAssets({
      skin:'comic', loadingCue:defaultLoadingCue('comic'), timeoutMs:100,
      onProgress,
    });
    expect(result.percent).toBe(100);
    expect(result.completed).toBe(result.total);
    expect(onProgress).toHaveBeenCalledTimes(result.total);
  });
});
