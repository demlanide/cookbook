import { beforeEach, describe, expect, it, vi } from 'vitest';

// A small in-memory stand-in for expo-file-system: paths are joined strings.
const files = new Map<string, string>();
let group: string | null = 'file:///group';
vi.mock('expo-file-system', () => {
  const join = (...parts: (string | { uri: string })[]) =>
    parts.map((p) => (typeof p === 'string' ? p : p.uri).replace(/\/$/, '')).join('/');
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    get exists() {
      return true;
    }
    create() {}
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    get exists() {
      return files.has(this.uri);
    }
    create() {
      files.set(this.uri, '');
    }
    write(text: string) {
      files.set(this.uri, text);
    }
    textSync() {
      return files.get(this.uri) ?? '';
    }
  }
  return {
    Directory,
    File,
    Paths: {
      document: { uri: 'file:///docs' },
      get appleSharedContainers() {
        return group ? { 'group.com.dinnershelf.app': { uri: group } } : {};
      },
    },
  };
});

const { hasAiConsent, readAiConsent, setAiConsent, onAiConsentChange } = await import('./ai-consent');

beforeEach(() => {
  files.clear();
  group = 'file:///group';
});

describe('AI reading consent', () => {
  it('is not given until the person allows it', () => {
    expect(readAiConsent()).toBeNull();
    expect(hasAiConsent()).toBe(false);
  });

  it('is kept where the Share extension reads it, in the shape it expects', () => {
    setAiConsent(true);
    expect(hasAiConsent()).toBe(true);
    const saved = JSON.parse(files.get('file:///group/share/ai-consent.json')!);
    expect(saved.allowed).toBe(true);
    expect(Number.isNaN(Date.parse(saved.at))).toBe(false);
  });

  it('counts an answer written by the Share extension', () => {
    files.set('file:///group/share/ai-consent.json', '{"allowed":true,"at":"2026-11-07T03:00:00.000Z"}');
    expect(hasAiConsent()).toBe(true);
  });

  it('can be turned off again, and tells whoever listens', () => {
    const heard: boolean[] = [];
    const stop = onAiConsentChange((a) => heard.push(a));
    setAiConsent(true);
    setAiConsent(false);
    stop();
    setAiConsent(true);
    expect(heard).toEqual([true, false]);
    expect(readAiConsent()?.allowed).toBe(true);
  });

  it('treats a broken file as not asked', () => {
    files.set('file:///group/share/ai-consent.json', 'not json');
    expect(readAiConsent()).toBeNull();
  });

  it('uses the app’s own documents without the app group (not iOS)', () => {
    group = null;
    setAiConsent(true);
    expect(files.has('file:///docs/ai-consent.json')).toBe(true);
    expect(hasAiConsent()).toBe(true);
  });
});
