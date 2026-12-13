import { z } from 'zod';
import { luhnValid } from '../cards';
import type { Iso8583Message } from './message';

/**
 * Builders for the messages of one card authorisation: the request (0100), its response (0110),
 * a reversal when the authorisation must be undone (0400), and the network echo test (0800).
 * The input is checked with zod first, so a builder never makes a message the parser would refuse.
 */
const digits = (n: number) => z.string().regex(new RegExp(`^\\d{${n}}$`), `${n} digits`);

export const authorisationInput = z.object({
  pan: z
    .string()
    .regex(/^\d{12,19}$/, '12 to 19 digits')
    .refine(luhnValid, 'fails the Luhn check'),
  /** Minor units: 1234 is 12.34 in a two-decimal currency. */
  amountMinor: z.number().int().min(0).max(999_999_999_999),
  /** ISO 4217 numeric: 840 USD, 978 EUR, 356 INR. */
  currency: digits(3),
  /** System trace audit number, unique per acquirer per day. */
  stan: digits(6),
  /** When the message is sent. Field 7 is UTC; fields 12 and 13 use the terminal's local time. */
  at: z.date(),
  localTime: z.date().optional(),
  expiry: digits(4).optional(),
  terminalId: z.string().regex(/^[\x20-\x7E]{8}$/, '8 printable characters'),
  merchantId: z.string().regex(/^[\x20-\x7E]{15}$/, '15 printable characters'),
  merchantType: digits(4).default('5999'),
  /** 051 chip, 071 contactless chip, 010 keyed. */
  posEntryMode: digits(3).default('051'),
  /** 000000 purchase. */
  processingCode: digits(6).default('000000'),
});
export type AuthorisationInput = z.input<typeof authorisationInput>;

const two = (n: number) => String(n).padStart(2, '0');
const utc = (d: Date) =>
  `${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}`;
const localHms = (d: Date) => `${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
const localMmdd = (d: Date) => `${two(d.getMonth() + 1)}${two(d.getDate())}`;

/** A 0100 authorisation request. */
export function authorisationRequest(input: AuthorisationInput): Iso8583Message {
  const i = authorisationInput.parse(input);
  const local = i.localTime ?? i.at;
  const fields: Record<number, string> = {
    2: i.pan,
    3: i.processingCode,
    4: String(i.amountMinor).padStart(12, '0'),
    7: utc(i.at),
    11: i.stan,
    12: localHms(local),
    13: localMmdd(local),
    18: i.merchantType,
    22: i.posEntryMode,
    41: i.terminalId,
    42: i.merchantId,
    49: i.currency,
  };
  if (i.expiry) fields[14] = i.expiry;
  return { mti: '0100', fields };
}

/** The 0110 response to a request: the matching fields echoed, plus the response code and approval code. */
export function authorisationResponse(
  request: Iso8583Message,
  responseCode: string,
  approvalCode?: string,
): Iso8583Message {
  if (request.mti !== '0100') throw new Error(`a 0110 answers a 0100, not a ${request.mti}`);
  const fields: Record<number, string> = {};
  for (const n of [3, 4, 7, 11, 12, 13, 41, 42, 49])
    if (request.fields[n] !== undefined) fields[n] = request.fields[n]!;
  fields[39] = responseCode;
  if (responseCode === '00') fields[38] = approvalCode ?? '000000';
  return { mti: '0110', fields };
}

/**
 * A 0400 reversal of an earlier request. Field 90 identifies the original: its MTI, STAN and
 * transmission time, then the acquiring and forwarding institution ids (zeros when not used).
 */
export function reversal(original: Iso8583Message, stan: string, at: Date): Iso8583Message {
  if (original.mti !== '0100') throw new Error(`only a 0100 is reversed here, not a ${original.mti}`);
  const f = original.fields;
  return {
    mti: '0400',
    fields: {
      2: f[2]!,
      3: f[3]!,
      4: f[4]!,
      7: utc(at),
      11: stan,
      41: f[41]!,
      49: f[49]!,
      90: `${original.mti}${f[11]}${f[7]}${'0'.repeat(11)}${'0'.repeat(11)}`,
    },
  };
}

/** An 0800 echo test (network management code 301), the "are you there" between two hosts. */
export function echoTest(stan: string, at: Date): Iso8583Message {
  return { mti: '0800', fields: { 7: utc(at), 11: stan, 70: '301' } };
}

/** Does this response belong to that request? Same STAN, transmission time and terminal. */
export function matches(request: Iso8583Message, response: Iso8583Message): boolean {
  return [7, 11, 41].every((n) => request.fields[n] === response.fields[n]);
}
