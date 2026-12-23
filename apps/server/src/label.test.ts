import { describe, expect, it, vi } from 'vitest';

import { productFromLabel, type ProductLabel } from '@dinnershelf/shared';

import { deleteUser } from './auth';
import { createApp } from './app';
import { openDb } from './db';
import { saveProduct, sharedProduct } from './label';

const CODE = '96385074';
const label: ProductLabel = {
  name: 'Oat bar',
  brand: 'Mill',
  unit: 'g',
  per: 40,
  kcal: 180,
  protein: 4,
  carbs: 24,
  fat: 8,
  serving: 40,
  pack: 240,
};
const image = 'x'.repeat(200);

function setup() {
  const db = openDb(':memory:');
  const readLabel = vi.fn(async (): Promise<ProductLabel | null> => label);
  const findProduct = vi.fn(async () => ({ ok: false as const, error: 'not_found' as const }));
  const app = createApp({ db, readLabel, findProduct });
  const call = async (who: string, method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-ds-device': `device-1234567890-${who}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return res.json();
  };
  return { db, readLabel, findProduct, call };
}
const at = `/food/barcode/${CODE}`;

describe('adding a pack', () => {
  it('turns a serving into 100 g and refuses the impossible', () => {
    expect(productFromLabel(CODE, label)).toMatchObject({
      per100: { kcal: 450, protein: 10, carbs: 60, fat: 20 },
      serving: 40,
      source: 'label',
    });
    expect(productFromLabel(CODE, { ...label, kcal: 1800 })).toBeNull();
    expect(productFromLabel(CODE, { ...label, per: 0 })).toBeNull();
  });

  it('shares what was read from the photo, and takes one AI use', async () => {
    const { call } = setup();
    expect(await call('a', 'POST', `${at}/label`, { images: [image] })).toEqual({ ok: true, label });
    // Not kept before it is checked.
    expect(await call('b', 'GET', at)).toMatchObject({ ok: false, error: 'not_found' });
    expect(await call('a', 'PUT', at, label)).toMatchObject({ ok: true });
    expect(await call('b', 'GET', at)).toMatchObject({ ok: true, product: { name: 'Oat bar', source: 'label' } });
    expect(await call('a', 'GET', '/plan')).toMatchObject({ plan: { importsUsed: 1 } });
  });

  it('keeps typed or changed numbers to the person who entered them', async () => {
    const { call } = setup();
    await call('a', 'POST', `${at}/label`, { images: [image] });
    await call('a', 'PUT', at, { ...label, name: 'Something rude' });
    await call('c', 'PUT', at, label);
    expect(await call('a', 'GET', at)).toMatchObject({ ok: true, product: { name: 'Something rude' } });
    expect(await call('c', 'GET', at)).toMatchObject({ ok: true });
    expect(await call('b', 'GET', at)).toMatchObject({ ok: false });
  });

  it('charges nothing for a label it cannot read', async () => {
    const { call, readLabel } = setup();
    readLabel.mockResolvedValue(null);
    expect(await call('a', 'POST', `${at}/label`, { images: [image] })).toEqual({ ok: false, error: 'unreadable' });
    expect(await call('a', 'GET', '/plan')).toMatchObject({ plan: { importsUsed: 0 } });
  });

  it('still finds an added pack while Open Food Facts is down', async () => {
    const { call, findProduct } = setup();
    await call('a', 'POST', `${at}/label`, { images: [image] });
    await call('a', 'PUT', at, label);
    findProduct.mockRejectedValue(new Error('down'));
    expect(await call('b', 'GET', at)).toMatchObject({ ok: true });
  });

  it('forgets who added it when the account goes', () => {
    const { db } = setup();
    db.prepare(`INSERT INTO products VALUES (?, 'user:u1', ?, 1, 'now')`).run(CODE, JSON.stringify({ name: 'Kept' }));
    saveProduct(db, '3017620422003', 'user:u1', label);
    deleteUser(db, 'u1');
    expect(sharedProduct(db, CODE)).toEqual({ name: 'Kept' });
    expect(db.prepare(`SELECT count(*) AS n FROM products WHERE subject = 'user:u1'`).get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT count(*) AS n FROM products').get()).toEqual({ n: 1 });
  });
});
