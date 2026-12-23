import fs from 'node:fs';
import path from 'node:path';

import { findStepTimer } from '@dinnershelf/shared';
import { expect, it } from 'vitest';

const dir = path.join(import.meta.dirname, 'locales');
const hint = 'Times like “bake 20 min” become timers in cook mode';

it.each(fs.readdirSync(dir))('the example of a time in %s does become a timer', (file) => {
  const catalog = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const text = Object.keys(catalog).find((k) => k.includes('20 min') && !k.includes('{'));
  expect(findStepTimer(catalog[text ?? hint] ?? '')).toBe(20 * 60);
});
