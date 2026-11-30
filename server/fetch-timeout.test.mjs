import { describe, expect, it } from 'vitest';
import {
  FETCH_TIMEOUT_MAX_MS,
  FETCH_TIMEOUT_MIN_MS,
  resolveFetchTimeout,
} from './routes-git-write-network.mjs';

describe('resolveFetchTimeout', () => {
  it('defaults to the network cap when the field is absent', () => {
    expect(resolveFetchTimeout(undefined)).toBeUndefined();
    expect(resolveFetchTimeout(null)).toBeUndefined();
  });

  it('accepts an integer inside the allowed window', () => {
    expect(resolveFetchTimeout(FETCH_TIMEOUT_MIN_MS)).toBe(FETCH_TIMEOUT_MIN_MS);
    expect(resolveFetchTimeout(20_000)).toBe(20_000);
    expect(resolveFetchTimeout(FETCH_TIMEOUT_MAX_MS)).toBe(FETCH_TIMEOUT_MAX_MS);
  });

  it('rejects non-integers and out-of-range values', () => {
    expect(resolveFetchTimeout(1.5)).toBeNull();
    expect(resolveFetchTimeout('20000')).toBeNull();
    expect(resolveFetchTimeout(FETCH_TIMEOUT_MIN_MS - 1)).toBeNull();
    expect(resolveFetchTimeout(FETCH_TIMEOUT_MAX_MS + 1)).toBeNull();
  });
});
