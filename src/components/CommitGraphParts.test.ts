import { describe, expect, it } from 'vitest';
import { summarizeRefBadges } from './CommitGraphParts';
import type { Ref } from '../types';

const ref = (name: string, shortName: string): Ref => ({
  hash: 'h1',
  type: 'commit',
  name,
  shortName,
  upstream: null,
  ahead: 0,
  behind: 0,
});

const all = [
  ref('refs/heads/dev', 'dev'),
  ref('refs/heads/main', 'main'),
  ref('refs/remotes/origin/HEAD', 'origin'),
  ref('refs/remotes/origin/dev', 'origin/dev'),
  ref('refs/remotes/origin/main', 'origin/main'),
  ref('refs/tags/v1.0.0', 'v1.0.0'),
  ref('refs/stash', 'stash'),
];

const names = (refs: Ref[]) => refs.map((r) => r.shortName);

describe('summarizeRefBadges', () => {
  it('drops stash and the remote symbolic HEAD', () => {
    const summary = summarizeRefBadges(all, 'h1', 'dev');
    const every = [...summary.visible, ...summary.hidden].map((r) => r.name);
    expect(every).not.toContain('refs/stash');
    expect(every).not.toContain('refs/remotes/origin/HEAD');
  });

  it('keeps the current branch and a tag inline when HEAD takes a slot', () => {
    const summary = summarizeRefBadges(all, 'h1', 'dev');
    expect(summary.isHead).toBe(true);
    expect(names(summary.visible)).toEqual(['dev', 'v1.0.0']);
    expect(names(summary.hidden)).toEqual(['main', 'origin/dev', 'origin/main']);
  });

  it('shows three chips and collapses the rest when HEAD is elsewhere', () => {
    const elsewhere = all.filter((r) => r.name !== 'refs/heads/dev');
    const summary = summarizeRefBadges(elsewhere, 'h1', 'dev');
    expect(summary.isHead).toBe(false);
    expect(names(summary.visible)).toEqual(['v1.0.0', 'main', 'origin/dev']);
    expect(names(summary.hidden)).toEqual(['origin/main']);
  });

  it('ignores refs pointing at other commits', () => {
    const summary = summarizeRefBadges(all, 'other', 'dev');
    expect(summary.visible).toEqual([]);
    expect(summary.hidden).toEqual([]);
  });
});
