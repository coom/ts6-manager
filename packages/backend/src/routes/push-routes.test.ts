import { describe, it, expect } from 'vitest';
import { keepAccessibleIds } from './push.routes.js';

describe('keepAccessibleIds', () => {
  it('keeps accessible integers, drops non-integers, unknown ids and duplicates', () => {
    expect(keepAccessibleIds([1, 2, '3', 2, 9], new Set([1, 2, 3]))).toEqual([1, 2]);
  });
  it('returns an empty list for a non-array', () => {
    expect(keepAccessibleIds('1', new Set([1]))).toEqual([]);
    expect(keepAccessibleIds(undefined, new Set([1]))).toEqual([]);
  });
});
