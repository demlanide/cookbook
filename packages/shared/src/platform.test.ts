import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseRecipeUrl } from './platform';

describe('parseRecipeUrl on React Native', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('works with a URL class whose properties are read-only', () => {
    const Real = URL;
    // React Native's URL has getters but no setters for protocol and hash.
    class ReadOnlyURL extends Real {
      get protocol() {
        return super.protocol;
      }
      set protocol(_: string) {
        throw new TypeError('not implemented');
      }
      get hash() {
        return super.hash;
      }
      set hash(_: string) {
        throw new TypeError('not implemented');
      }
    }
    vi.stubGlobal('URL', ReadOnlyURL);
    expect(parseRecipeUrl('http://WWW.TikTok.com/@maya/video/1?_r=1&lang=en#top').href).toBe(
      'https://www.tiktok.com/@maya/video/1?lang=en',
    );
  });

  it('keeps meaningful query parameters', () => {
    expect(parseRecipeUrl('https://www.youtube.com/watch?v=PkNOR6BtWkg&si=abc').href).toBe(
      'https://www.youtube.com/watch?v=PkNOR6BtWkg',
    );
  });
});
