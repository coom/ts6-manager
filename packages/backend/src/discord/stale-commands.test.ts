import { describe, it, expect } from 'vitest';
import { staleGlobalCommands } from './stale-commands.js';

describe('staleGlobalCommands', () => {
  it('returns an empty list for no commands', () => {
    expect(staleGlobalCommands([])).toEqual([]);
  });

  it('keeps the Activities entry point (type 4) and removes the others, in order', () => {
    const cmds = [
      { id: '1', name: 'commands', type: 1 },
      { id: '2', name: 'launch', type: 4 },
      { id: '3', name: 'Profile', type: 2 },
      { id: '4', name: 'Quote', type: 3 },
    ];
    expect(staleGlobalCommands(cmds)).toEqual([
      { id: '1', name: 'commands' },
      { id: '3', name: 'Profile' },
      { id: '4', name: 'Quote' },
    ]);
  });
});
