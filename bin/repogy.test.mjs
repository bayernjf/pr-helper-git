import { describe, expect, it } from 'vitest';
import { parseArgs } from './repogy.mjs';

describe('repogy CLI arguments', () => {
  it('separates commands, positionals and value flags', () => {
    expect(parseArgs(['status', 'bayjf', '--json', '--limit', '10'])).toEqual({
      flags: { json: true, limit: '10' },
      positionals: ['status', 'bayjf'],
    });
  });

  it('supports equals syntax and boolean flags', () => {
    expect(parseArgs(['diff', 'src/App.tsx', '--repo=repogy', '--staged'])).toEqual({
      flags: { repo: 'repogy', staged: true },
      positionals: ['diff', 'src/App.tsx'],
    });
  });

  it('treats a missing value as a boolean flag', () => {
    expect(parseArgs(['status', '--repo', '--json'])).toEqual({
      flags: { repo: true, json: true },
      positionals: ['status'],
    });
  });
});
