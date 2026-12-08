import { describe, expect, it } from 'vitest';
import { TOOLS } from './repogy-mcp.mjs';

describe('Repogy MCP tool surface', () => {
  it('exposes read-only tools only', () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual([
      'repogy_health',
      'repogy_repos',
      'repogy_status',
      'repogy_log',
      'repogy_diff',
      'repogy_flows',
    ]);
    for (const tool of TOOLS) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.description.length).toBeGreaterThan(10);
    }
  });
});
