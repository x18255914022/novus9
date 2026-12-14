import { describe, expect, it } from 'vitest';
import { formatNumber, formatTime } from '../src/ui/format';

describe('formatNumber', () => {
  it('999 999 не превращается в «1000.0 тыс»', () => {
    expect(formatNumber(999_999)).toBe('1.0 млн');
    expect(formatNumber(999_400)).toBe('999.4 тыс');
  });

  it('пороги остаются прежними', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(9_999)).toBe('9999');
    expect(formatNumber(10_000)).toBe('10.0 тыс');
    expect(formatNumber(999_999.6)).toBe('1.0 млн');
    expect(formatNumber(1_000_000)).toBe('1.0 млн');
    expect(formatNumber(2_450_000)).toBe('2.5 млн');
  });

  it('дробные значения внизу показываются целыми', () => {
    expect(formatNumber(12.7)).toBe('12');
  });
});

describe('formatTime', () => {
  it('показывает часы, минуты и секунды', () => {
    expect(formatTime(3_723_000)).toBe('01:02:03');
    expect(formatTime(-5)).toBe('00:00:00');
  });
});
