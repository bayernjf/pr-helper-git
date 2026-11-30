import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from './fetch-all';

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('mapWithConcurrency', () => {
  it('keeps at most the requested number of promises in flight', async () => {
    let active = 0;
    let peak = 0;
    const items = [1, 2, 3, 4, 5, 6, 7];
    await mapWithConcurrency(items, 3, async (item) => {
      active += 1;
      peak = Math.max(peak, active);
      await tick(5);
      active -= 1;
      return item * 2;
    });
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);
  });

  it('returns results in input order and captures failures', async () => {
    const results = await mapWithConcurrency([3, 1, 2], 2, async (item) => {
      await tick(item);
      if (item === 1) throw new Error('boom');
      return item;
    });
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(results[0]).toMatchObject({ status: 'fulfilled', value: 3 });
    expect(results[2]).toMatchObject({ status: 'fulfilled', value: 2 });
  });

  it('treats a non-positive limit as one worker', async () => {
    let active = 0;
    let peak = 0;
    await mapWithConcurrency([1, 2, 3], 0, async (item) => {
      active += 1;
      peak = Math.max(peak, active);
      await tick(1);
      active -= 1;
      return item;
    });
    expect(peak).toBe(1);
  });
});
