import { describe, expect, it } from 'vitest';
import { sanitizeFullFlag } from '../src/sanitize';

describe('признак полноты снимка', () => {
  it('полный снимок распознаётся', () => {
    expect(sanitizeFullFlag(true)).toBe(true);
  });

  it('инкрементальный снимок распознаётся', () => {
    expect(sanitizeFullFlag(false)).toBe(false);
  });

  it('без поля full вид снимка неизвестен', () => {
    expect(sanitizeFullFlag(undefined)).toBeNull();
    expect(sanitizeFullFlag(null)).toBeNull();
  });

  it('непригодное значение поля full считается неизвестным', () => {
    expect(sanitizeFullFlag('да')).toBeNull();
    expect(sanitizeFullFlag(1)).toBeNull();
  });
});
