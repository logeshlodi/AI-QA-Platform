// Unit tests for card helpers: the Luhn check, test card numbers and masking a PAN.
import { describe, expect, it } from 'vitest';
import { luhnCheckDigit, luhnValid, maskPan } from '../src';

describe('cards', () => {
  it('Luhn accepts published test cards and refuses a changed digit', () => {
    expect(luhnValid('4111111111111111')).toBe(true);
    expect(luhnValid('5555555555554444')).toBe(true);
    expect(luhnValid('4111111111111112')).toBe(false);
    expect(luhnValid('41111111111111x1')).toBe(false);
    expect(luhnCheckDigit('411111111111111')).toBe('1');
  });

  it('masks a PAN to its first six and last four digits', () => {
    expect(maskPan('4111111111111111')).toBe('411111******1111');
    expect(maskPan('1234')).toBe('****');
  });
});
