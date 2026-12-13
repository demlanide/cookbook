import { describe, expect, it } from 'vitest';

import { createApp } from './app';

describe('server', () => {
  it('answers the health check', async () => {
    const res = await createApp().request('/health');
    expect(res.status).toBe(200);
    // commit is the deployed image's commit, null outside a deploy.
    expect(await res.json()).toEqual({ ok: true, commit: null });
  });
});
