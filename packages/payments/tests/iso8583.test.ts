import { describe, expect, it } from 'vitest';
import {
  authorisationRequest,
  authorisationResponse,
  bitmapFor,
  describeResponse,
  echoTest,
  fieldsInBitmap,
  Iso8583Error,
  luhnValid,
  matches,
  pack,
  reversal,
  unpack,
  validate,
} from '../src';

// A published test card number (it passes Luhn and belongs to no one).
const TEST_PAN = '4111111111111111';
const AT = new Date(Date.UTC(2026, 11, 9, 4, 5, 6));
const request = () =>
  authorisationRequest({
    pan: TEST_PAN,
    amountMinor: 12_34,
    currency: '840',
    stan: '000123',
    at: AT,
    localTime: new Date(2026, 11, 9, 9, 35, 6),
    expiry: '2812',
    terminalId: 'TERM0001',
    merchantId: 'MERCHANT0000001',
  });

describe('bitmaps', () => {
  it('a primary bitmap has one bit per field present', () => {
    expect(bitmapFor([2, 3, 4]).toString('hex')).toBe('7000000000000000');
    expect(fieldsInBitmap(bitmapFor([2, 3, 4, 64]))).toEqual([2, 3, 4, 64]);
  });

  it('a field over 64 adds the secondary bitmap and sets bit 1', () => {
    const bitmap = bitmapFor([7, 11, 70]);
    expect(bitmap).toHaveLength(16);
    expect(bitmap.toString('hex')).toBe('82200000000000000400000000000000');
    expect(fieldsInBitmap(bitmap)).toEqual([7, 11, 70]);
  });

  it('refuses a field number no bitmap can carry', () => {
    expect(() => bitmapFor([129])).toThrow(Iso8583Error);
    expect(() => bitmapFor([65])).toThrow(/cannot be carried/);
  });
});

describe('an authorisation request (0100)', () => {
  it('has the fields the standard asks for, in their formats', () => {
    const m = request();
    expect(m.mti).toBe('0100');
    expect(m.fields).toMatchObject({
      2: TEST_PAN,
      4: '000000001234',
      7: '1209040506',
      11: '000123',
      12: '093506',
      13: '1209',
      14: '2812',
      49: '840',
    });
    expect(validate(m, luhnValid)).toEqual([]);
  });

  it('packs to bytes and unpacks to the same message', () => {
    const m = request();
    const bytes = pack(m);
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('0100');
    // Field 2 is LLVAR: its two-digit length comes first.
    expect(bytes.subarray(12, 14).toString('ascii')).toBe('16');
    expect(unpack(bytes)).toEqual(m);
  });

  it('refuses a card number that fails Luhn before building anything', () => {
    expect(() =>
      authorisationRequest({
        pan: '4111111111111112',
        amountMinor: 100,
        currency: '840',
        stan: '000001',
        at: AT,
        terminalId: 'TERM0001',
        merchantId: 'MERCHANT0000001',
      }),
    ).toThrow(/Luhn/);
  });
});

describe('responses, reversals and network messages', () => {
  it('a 0110 echoes the request and carries the response code', () => {
    const req = request();
    const approved = authorisationResponse(req, '00', 'A1B2C3');
    expect(approved.mti).toBe('0110');
    expect(approved.fields[39]).toBe('00');
    expect(approved.fields[38]).toBe('A1B2C3');
    expect(matches(req, approved)).toBe(true);
    expect(validate(approved, luhnValid)).toEqual([]);
    expect(unpack(pack(approved))).toEqual(approved);

    const declined = authorisationResponse(req, '51');
    expect(declined.fields[38]).toBeUndefined();
    expect(describeResponse('51')).toEqual({
      code: '51',
      meaning: 'Insufficient funds',
      outcome: 'declined',
    });
  });

  it('an unknown response code is a decline, never an approval', () => {
    expect(describeResponse('Z9').outcome).toBe('declined');
    expect(describeResponse('91').outcome).toBe('retry');
  });

  it('a reversal names the original in field 90 and uses the secondary bitmap', () => {
    const original = request();
    const rev = reversal(original, '000124', new Date(Date.UTC(2026, 11, 9, 4, 6, 0)));
    expect(rev.fields[90]).toBe(`0100000123${original.fields[7]}${'0'.repeat(22)}`);
    expect(validate(rev, luhnValid)).toEqual([]);
    const bytes = pack(rev);
    expect(bytes[4]! & 0x80).toBe(0x80); // secondary bitmap present
    expect(unpack(bytes)).toEqual(rev);
  });

  it('an echo test is an 0800 with network code 301', () => {
    const echo = echoTest('000777', AT);
    expect(validate(echo, luhnValid)).toEqual([]);
    expect(unpack(pack(echo)).fields[70]).toBe('301');
  });
});

describe('validation and malformed input', () => {
  it('names each missing mandatory field', () => {
    const m = request();
    delete m.fields[41];
    delete m.fields[49];
    expect(validate(m, luhnValid)).toEqual([
      'field 41 (Card acceptor terminal identification) is mandatory in 0100',
      'field 49 (Currency code, transaction (ISO 4217 numeric)) is mandatory in 0100',
    ]);
  });

  it('refuses a field of the wrong type or length, naming the field', () => {
    expect(() => pack({ mti: '0100', fields: { 4: '12.34' } })).toThrow(/field 4 .* not of type n/);
    expect(() => pack({ mti: '0100', fields: { 3: '0000' } })).toThrow(/must be 6 characters, got 4/);
    expect(() => pack({ mti: '0100', fields: { 2: '1'.repeat(20) } })).toThrow(/at most 19/);
    expect(() => pack({ mti: '0100', fields: { 52: 'abcd' } })).toThrow(/upper-case hex/);
  });

  it('refuses a message type that is not a 1987 MTI', () => {
    expect(() => pack({ mti: '1100', fields: {} })).toThrow(/not a 1987 message type/);
    expect(() => pack({ mti: '0190', fields: {} })).toThrow(Iso8583Error);
  });

  it('refuses a byte with its top bit set instead of reading it as a digit (found by a property test)', () => {
    const bytes = pack(request());
    bytes[0] = 0xb0; // '0' with the top bit flipped
    expect(() => unpack(bytes)).toThrow(/not a 1987 message type/);
  });

  it('refuses bytes that are cut short or have something left over', () => {
    const bytes = pack(request());
    expect(() => unpack(bytes.subarray(0, bytes.length - 3))).toThrow(/needs \d+ bytes/);
    expect(() => unpack(Buffer.concat([bytes, Buffer.from('X')]))).toThrow(/1 bytes left/);
    expect(() => unpack(Buffer.from('0100'))).toThrow(/at least 12 bytes/);
  });

  it('flags a PAN that fails Luhn even when its format is fine', () => {
    const m = request();
    m.fields[2] = '4111111111111112';
    expect(validate(m, luhnValid)).toContain('field 2 (PAN) fails the Luhn check');
  });
});
