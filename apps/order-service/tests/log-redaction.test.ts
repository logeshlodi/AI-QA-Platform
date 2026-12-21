import { describe, expect, it } from 'vitest';
import { scrub, scrubFields } from '../src/log-redaction';

// Compliance: no personal data or secrets in the service's log. The values here are test values: the
// card numbers are the networks' published test numbers, and the token is not signed by anyone.

describe('order service: what reaches the log', () => {
  it('replaces email addresses and keeps the rest of the message', () => {
    expect(scrub('duplicate key: customer priya.raman@example.org already exists')).toBe(
      'duplicate key: customer [email] already exists',
    );
  });

  it('masks card numbers however they are written, keeping only the last four digits', () => {
    expect(scrub('card 4111111111111111 declined')).toBe('card [card ending 1111] declined');
    expect(scrub('card 4111 1111 1111 1111 declined')).toBe('card [card ending 1111] declined');
    expect(scrub('card 5555-5555-5555-4444 declined')).toBe('card [card ending 4444] declined');
  });

  it('leaves long numbers that are not card numbers alone', () => {
    // 1796990511753 is a millisecond timestamp and 4111111111111112 fails the Luhn check.
    expect(scrub('at 1796990511753 total 4111111111111112')).toBe('at 1796990511753 total 4111111111111112');
  });

  it('removes bearer tokens, JWTs and credentials inside URLs', () => {
    const jwt = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0In0.';
    expect(scrub(`authorization: Bearer ${jwt}`)).toBe('authorization: Bearer [token]');
    expect(scrub(`token ${jwt} expired`)).toBe('token [token] expired');
    expect(scrub('POST https://user:secret@hooks.example.test/in failed')).toBe(
      'POST https://[credentials]@hooks.example.test/in failed',
    );
  });

  it('removes an API key sent in the query string, and keeps the other parameters', () => {
    expect(scrub('GET /partner/stock/LAMP-1?api_key=unit-test-partner-key&x=1 failed')).toBe(
      'GET /partner/stock/LAMP-1?api_key=[key]&x=1 failed',
    );
    expect(scrub('GET /partner/stock/LAMP-1?x=1&api_key=unit-test-partner-key')).toBe(
      'GET /partner/stock/LAMP-1?x=1&api_key=[key]',
    );
  });

  it('scrubs every string in a log line, however deep, and leaves other values as they are', () => {
    expect(
      scrubFields({ error: 'for a@b.co', attempt: 2, nested: [{ url: 'https://u:p@h.test/' }], ok: true }),
    ).toEqual({
      error: 'for [email]',
      attempt: 2,
      nested: [{ url: 'https://[credentials]@h.test/' }],
      ok: true,
    });
  });
});
