// Unit tests for ISO 20022 messages: identifiers, pain.001 and pacs.008.
import { describe, expect, it } from 'vitest';
import {
  bicValid,
  buildPacs008,
  buildPain001,
  ibanValid,
  pacs008FromPain001,
  pain001BusinessRules,
  parsePacs008,
  parsePain001,
  validateAgainstXsd,
  withIbanCheckDigits,
  type Pain001Input,
} from '../src';

// Example IBANs and BICs from public documentation (the ISO 13616 and SWIFT examples), not real accounts.
const DEBTOR = { name: 'Example Debtor GmbH', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX' };
const CREDITOR = { name: 'Example Creditor Ltd', iban: 'GB82WEST12345698765432', bic: 'NWBKGB2L' };

const pain: Pain001Input = {
  messageId: 'MSG-2026-12-09-001',
  createdAt: new Date(Date.UTC(2026, 11, 9, 10, 0, 0)),
  initiatingParty: 'Example Debtor GmbH',
  paymentInfoId: 'PMT-001',
  executionDate: '2026-12-10',
  debtor: DEBTOR,
  transfers: [
    {
      endToEndId: 'E2E-1',
      amountMinor: 12_50,
      currency: 'EUR',
      creditor: CREDITOR,
      remittance: 'Invoice 1 <&> "A"',
    },
    { endToEndId: 'E2E-2', amountMinor: 1_000_00, currency: 'EUR', creditor: CREDITOR },
  ],
};
const uetr = (n: number) => `${'0'.repeat(7)}${n}-0000-4000-8000-000000000000`;

describe('identifiers', () => {
  it('IBAN check digits (mod 97)', () => {
    expect(ibanValid('DE89370400440532013000')).toBe(true);
    expect(ibanValid('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(ibanValid('DE88370400440532013000')).toBe(false);
    expect(ibanValid('DE89')).toBe(false);
    expect(withIbanCheckDigits('DE', '370400440532013000')).toBe('DE89370400440532013000');
  });

  it('BIC shape', () => {
    expect(bicValid('NWBKGB2L')).toBe(true);
    expect(bicValid('COBADEFFXXX')).toBe(true);
    expect(bicValid('NWBKGB2')).toBe(false);
    expect(bicValid('nwbkgb2l')).toBe(false);
  });
});

describe('pain.001.001.09 (customer credit transfer initiation)', () => {
  it('is valid against the official XSD', async () => {
    const result = await validateAgainstXsd(buildPain001(pain), 'pain.001.001.09');
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('reads back what was written, escaped text included', () => {
    const read = parsePain001(buildPain001(pain));
    expect(read).toMatchObject({
      messageId: 'MSG-2026-12-09-001',
      numberOfTransactions: 2,
      controlSumMinor: 1_012_50,
      executionDate: '2026-12-10',
      debtor: DEBTOR,
    });
    expect(read.transfers[0]).toEqual({
      endToEndId: 'E2E-1',
      amountMinor: 12_50,
      currency: 'EUR',
      creditor: CREDITOR,
      remittance: 'Invoice 1 <&> "A"',
    });
    expect(pain001BusinessRules(read)).toEqual([]);
  });

  it('the XSD refuses a message missing a mandatory element, naming the line', async () => {
    const result = await validateAgainstXsd(
      buildPain001(pain).replace('<PmtMtd>TRF</PmtMtd>', ''),
      'pain.001.001.09',
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/line \d+: .*NbOfTxs/);
  });

  it('the XSD refuses an amount with more than five decimals; the business rules catch a wrong control sum', async () => {
    const tooPrecise = buildPain001(pain).replace('>12.50<', '>12.500001<');
    expect((await validateAgainstXsd(tooPrecise, 'pain.001.001.09')).valid).toBe(false);

    const wrongSum = parsePain001(
      buildPain001(pain).replace(/<CtrlSum>1012.50<\/CtrlSum>/g, '<CtrlSum>99.00</CtrlSum>'),
    );
    expect(pain001BusinessRules(wrongSum)).toContain('CtrlSum says 99.00, the transfers add up to 1012.50');
  });

  it('refuses an IBAN with wrong check digits before writing any XML', () => {
    expect(() => buildPain001({ ...pain, debtor: { ...DEBTOR, iban: 'DE88370400440532013000' } })).toThrow(
      /not a valid IBAN/,
    );
  });
});

describe('pacs.008.001.08 (FI to FI customer credit transfer)', () => {
  it('a pain.001 becomes a pacs.008 that is valid against its XSD, keeping ids and amounts', async () => {
    const xml = pacs008FromPain001(parsePain001(buildPain001(pain)), {
      messageId: 'BANK-MSG-1',
      createdAt: new Date(Date.UTC(2026, 11, 9, 11, 0, 0)),
      settlementDate: '2026-12-10',
      uetr: (e2e) => uetr(Number(e2e.slice(-1))),
    });
    expect((await validateAgainstXsd(xml, 'pacs.008.001.08')).errors).toEqual([]);

    const read = parsePacs008(xml);
    expect(read.totalMinor).toBe(1_012_50);
    expect(read.transactions.map((t) => [t.endToEndId, t.amountMinor, t.uetr])).toEqual([
      ['E2E-1', 12_50, uetr(1)],
      ['E2E-2', 1_000_00, uetr(2)],
    ]);
    expect(read.transactions[0]).toMatchObject({ debtorIban: DEBTOR.iban, creditorIban: CREDITOR.iban });
  });

  it('leaves the total out when transactions are in different currencies', async () => {
    const xml = buildPacs008({
      messageId: 'BANK-MSG-2',
      createdAt: new Date(Date.UTC(2026, 11, 9, 11, 0, 0)),
      settlementDate: '2026-12-10',
      instructingAgent: DEBTOR.bic,
      instructedAgent: CREDITOR.bic,
      transactions: [
        {
          endToEndId: 'A',
          transactionId: 'T1',
          uetr: uetr(1),
          amountMinor: 100,
          currency: 'EUR',
          debtor: DEBTOR,
          creditor: CREDITOR,
        },
        {
          endToEndId: 'B',
          transactionId: 'T2',
          uetr: uetr(2),
          amountMinor: 200,
          currency: 'GBP',
          debtor: DEBTOR,
          creditor: CREDITOR,
        },
      ],
    });
    expect((await validateAgainstXsd(xml, 'pacs.008.001.08')).valid).toBe(true);
    expect(parsePacs008(xml).totalMinor).toBeUndefined();
  });

  it('refuses a document of the other message type', () => {
    expect(() => parsePacs008(buildPain001(pain))).toThrow(/expected a pacs.008.001.08 document/);
  });

  it('the XSD refuses a UETR that is not a version 4 UUID', async () => {
    const xml = pacs008FromPain001(parsePain001(buildPain001(pain)), {
      messageId: 'BANK-MSG-3',
      createdAt: new Date(Date.UTC(2026, 11, 9, 11, 0, 0)),
      settlementDate: '2026-12-10',
      uetr: () => uetr(1),
    }).replace(uetr(1), 'not-a-uuid');
    expect((await validateAgainstXsd(xml, 'pacs.008.001.08')).valid).toBe(false);
  });
});
