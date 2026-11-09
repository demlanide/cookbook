import { describe, expect, it } from 'vitest';

import { spreadCreators, type Row } from './discover';

const row = (id: string, author: string) => ({ id, author, credit_name: null }) as unknown as Row;

describe('spreadCreators', () => {
  it('keeps one creator from taking cards in a row', () => {
    const ranked = [row('1', '@mom'), row('2', '@mom'), row('3', '@mom'), row('4', '@chef'), row('5', '@baker')];
    expect(spreadCreators(ranked).map((r) => r.id)).toEqual(['1', '4', '5', '2', '3']);
  });

  it('keeps the order when creators already alternate', () => {
    const ranked = [row('1', '@a'), row('2', '@b'), row('3', '@c'), row('4', '@a')];
    expect(spreadCreators(ranked).map((r) => r.id)).toEqual(['1', '2', '3', '4']);
  });
});
