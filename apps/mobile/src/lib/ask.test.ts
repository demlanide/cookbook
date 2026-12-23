import { describe, expect, it } from 'vitest';

import { historyFor, localIntent, type AskMessage } from './ask';

describe('localIntent', () => {
  it('understands water, links and the week without AI', () => {
    expect(localIntent('2 glasses of water')).toEqual({ kind: 'water', glasses: 2 });
    expect(localIntent('Plan my week')).toEqual({ kind: 'plan' });
    expect(localIntent('Look! https://www.tiktok.com/@a/video/1 so good')).toMatchObject({ kind: 'link' });
    expect(localIntent('site.com/pasta')).toMatchObject({ kind: 'link' });
  });
  it('leaves the rest to the assistant', () => {
    for (const t of ['2 eggs and toast', 'plan my week with no meat', 'e.g. pasta', '1.5 cups rice'])
      expect(localIntent(t)).toBeNull();
  });
});

describe('historyFor', () => {
  it('skips failed turns and starts with the person', () => {
    const list: AskMessage[] = [
      { id: 1, role: 'assistant', text: 'old' },
      { id: 2, role: 'user', text: 'a' },
      { id: 3, role: 'assistant', text: '', status: 'failed' },
      { id: 4, role: 'user', text: 'b' },
      { id: 5, role: 'assistant', text: 'c' },
    ];
    expect(historyFor(list)).toEqual([
      { role: 'user', text: 'b' },
      { role: 'assistant', text: 'c' },
    ]);
  });
});
