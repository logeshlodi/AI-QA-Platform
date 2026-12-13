import { z } from 'zod';
import { bicValid, ibanValid } from './identifiers';
import { decimal, document, minorUnits, parseDocument, type Node } from './xml';

/**
 * Two ISO 20022 credit-transfer messages and the hop between them:
 *
 *   pain.001.001.09  a customer asks its bank to pay (CustomerCreditTransferInitiation)
 *   pacs.008.001.08  the bank sends the payment to the next bank (FIToFICustomerCreditTransfer)
 *
 * Inputs are checked with zod (IBAN check digits and BIC shape, which the XSD can only check by
 * pattern); the XML is written in the schema's element order and checked against the XSD in tests.
 * Amounts are minor units in, decimals in the XML.
 */
const iban = z.string().refine(ibanValid, 'is not a valid IBAN (check digits)');
const bic = z.string().refine(bicValid, 'is not a valid BIC');
const text = (max: number) => z.string().min(1).max(max);
const currency = z.string().regex(/^[A-Z]{3}$/, 'an ISO 4217 code such as EUR');

export const party = z.object({ name: text(140), iban, bic });

export const transfer = z.object({
  endToEndId: text(35),
  amountMinor: z.number().int().positive(),
  currency,
  creditor: party,
  remittance: text(140).optional(),
});

export const pain001Input = z.object({
  messageId: text(35),
  createdAt: z.date(),
  initiatingParty: text(140),
  paymentInfoId: text(35),
  executionDate: z.iso.date(),
  debtor: party,
  transfers: z.array(transfer).min(1),
});
export type Pain001Input = z.input<typeof pain001Input>;

const isoDateTime = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
const sumMinor = (transfers: { amountMinor: number }[]) => transfers.reduce((s, t) => s + t.amountMinor, 0);
const agent = (b: string): Node => ['FinInstnId', [['BICFI', b]]];
const account = (i: string): Node[] => [['Id', [['IBAN', i]]]];

/** A pain.001.001.09 credit transfer initiation (one payment information block). */
export function buildPain001(input: Pain001Input): string {
  const i = pain001Input.parse(input);
  const total = decimal(sumMinor(i.transfers));
  return document('pain.001.001.09', [
    'CstmrCdtTrfInitn',
    [
      [
        'GrpHdr',
        [
          ['MsgId', i.messageId],
          ['CreDtTm', isoDateTime(i.createdAt)],
          ['NbOfTxs', String(i.transfers.length)],
          ['CtrlSum', total],
          ['InitgPty', [['Nm', i.initiatingParty]]],
        ],
      ],
      [
        'PmtInf',
        [
          ['PmtInfId', i.paymentInfoId],
          ['PmtMtd', 'TRF'],
          ['NbOfTxs', String(i.transfers.length)],
          ['CtrlSum', total],
          ['ReqdExctnDt', [['Dt', i.executionDate]]],
          ['Dbtr', [['Nm', i.debtor.name]]],
          ['DbtrAcct', account(i.debtor.iban)],
          ['DbtrAgt', [agent(i.debtor.bic)]],
          ['ChrgBr', 'SLEV'],
          ...i.transfers.map((t): Node => [
            'CdtTrfTxInf',
            [
              ['PmtId', [['EndToEndId', t.endToEndId]]],
              ['Amt', [['InstdAmt', decimal(t.amountMinor), { Ccy: t.currency }]]],
              ['CdtrAgt', [agent(t.creditor.bic)]],
              ['Cdtr', [['Nm', t.creditor.name]]],
              ['CdtrAcct', account(t.creditor.iban)],
              t.remittance ? ['RmtInf', [['Ustrd', t.remittance]]] : undefined,
            ],
          ]),
        ],
      ],
    ],
  ]);
}

/** What a pain.001 says, read back from XML. */
export interface Pain001 {
  messageId: string;
  numberOfTransactions: number;
  controlSumMinor: number;
  debtor: { name: string; iban: string; bic: string };
  executionDate: string;
  transfers: {
    endToEndId: string;
    amountMinor: number;
    currency: string;
    creditor: { name: string; iban: string; bic: string };
    remittance?: string;
  }[];
}

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- parsed XML; read field by field below

export function parsePain001(xml: string): Pain001 {
  const root = parseDocument(xml, 'pain.001.001.09').CstmrCdtTrfInitn as Any;
  const header = root.GrpHdr as Any;
  const info = (root.PmtInf as Any[])[0]!;
  return {
    messageId: header.MsgId,
    numberOfTransactions: Number(header.NbOfTxs),
    controlSumMinor: minorUnits(header.CtrlSum ?? '0'),
    debtor: { name: info.Dbtr.Nm, iban: info.DbtrAcct.Id.IBAN, bic: info.DbtrAgt.FinInstnId.BICFI },
    executionDate: info.ReqdExctnDt.Dt,
    transfers: (info.CdtTrfTxInf as Any[]).map((t) => ({
      endToEndId: t.PmtId.EndToEndId,
      amountMinor: minorUnits(t.Amt.InstdAmt['#text']),
      currency: t.Amt.InstdAmt['@Ccy'],
      creditor: { name: t.Cdtr.Nm, iban: t.CdtrAcct.Id.IBAN, bic: t.CdtrAgt.FinInstnId.BICFI },
      ...(t.RmtInf ? { remittance: t.RmtInf.Ustrd[0] } : {}),
    })),
  };
}

/** Problems a schema cannot see: the counts and control sum must match the transactions. */
export function pain001BusinessRules(message: Pain001): string[] {
  const problems: string[] = [];
  if (message.numberOfTransactions !== message.transfers.length)
    problems.push(
      `NbOfTxs says ${message.numberOfTransactions}, the message has ${message.transfers.length}`,
    );
  const sum = sumMinor(message.transfers);
  if (message.controlSumMinor !== sum)
    problems.push(
      `CtrlSum says ${decimal(message.controlSumMinor)}, the transfers add up to ${decimal(sum)}`,
    );
  for (const t of message.transfers) {
    if (!ibanValid(t.creditor.iban))
      problems.push(`${t.endToEndId}: creditor IBAN ${t.creditor.iban} fails its check digits`);
    if (!bicValid(t.creditor.bic))
      problems.push(`${t.endToEndId}: creditor BIC ${t.creditor.bic} is not a BIC`);
  }
  if (!ibanValid(message.debtor.iban))
    problems.push(`debtor IBAN ${message.debtor.iban} fails its check digits`);
  return problems;
}

export const pacs008Input = z.object({
  messageId: text(35),
  createdAt: z.date(),
  settlementDate: z.iso.date(),
  instructingAgent: bic,
  instructedAgent: bic,
  transactions: z
    .array(
      z.object({
        endToEndId: text(35),
        transactionId: text(35),
        uetr: z.uuidv4(),
        amountMinor: z.number().int().positive(),
        currency,
        debtor: party,
        creditor: party,
        remittance: text(140).optional(),
      }),
    )
    .min(1),
});
export type Pacs008Input = z.input<typeof pacs008Input>;

/** A pacs.008.001.08, settled through a clearing system (CLRG), charges shared (SLEV). */
export function buildPacs008(input: Pacs008Input): string {
  const i = pacs008Input.parse(input);
  const currencies = new Set(i.transactions.map((t) => t.currency));
  const single = currencies.size === 1 ? [...currencies][0]! : undefined;
  return document('pacs.008.001.08', [
    'FIToFICstmrCdtTrf',
    [
      [
        'GrpHdr',
        [
          ['MsgId', i.messageId],
          ['CreDtTm', isoDateTime(i.createdAt)],
          ['NbOfTxs', String(i.transactions.length)],
          // The total is only meaningful in one currency; with several, it is left out.
          single ? ['TtlIntrBkSttlmAmt', decimal(sumMinor(i.transactions)), { Ccy: single }] : undefined,
          ['IntrBkSttlmDt', i.settlementDate],
          ['SttlmInf', [['SttlmMtd', 'CLRG']]],
          ['InstgAgt', [agent(i.instructingAgent)]],
          ['InstdAgt', [agent(i.instructedAgent)]],
        ],
      ],
      ...i.transactions.map((t): Node => [
        'CdtTrfTxInf',
        [
          [
            'PmtId',
            [
              ['EndToEndId', t.endToEndId],
              ['TxId', t.transactionId],
              ['UETR', t.uetr],
            ],
          ],
          ['IntrBkSttlmAmt', decimal(t.amountMinor), { Ccy: t.currency }],
          ['ChrgBr', 'SLEV'],
          ['Dbtr', [['Nm', t.debtor.name]]],
          ['DbtrAcct', account(t.debtor.iban)],
          ['DbtrAgt', [agent(t.debtor.bic)]],
          ['CdtrAgt', [agent(t.creditor.bic)]],
          ['Cdtr', [['Nm', t.creditor.name]]],
          ['CdtrAcct', account(t.creditor.iban)],
          t.remittance ? ['RmtInf', [['Ustrd', t.remittance]]] : undefined,
        ],
      ]),
    ],
  ]);
}

export interface Pacs008 {
  messageId: string;
  settlementDate: string;
  totalMinor?: number;
  transactions: {
    endToEndId: string;
    uetr: string;
    amountMinor: number;
    currency: string;
    debtorIban: string;
    creditorIban: string;
  }[];
}

export function parsePacs008(xml: string): Pacs008 {
  const root = parseDocument(xml, 'pacs.008.001.08').FIToFICstmrCdtTrf as Any;
  const header = root.GrpHdr as Any;
  return {
    messageId: header.MsgId,
    settlementDate: header.IntrBkSttlmDt,
    ...(header.TtlIntrBkSttlmAmt ? { totalMinor: minorUnits(header.TtlIntrBkSttlmAmt['#text']) } : {}),
    transactions: (root.CdtTrfTxInf as Any[]).map((t) => ({
      endToEndId: t.PmtId.EndToEndId,
      uetr: t.PmtId.UETR,
      amountMinor: minorUnits(t.IntrBkSttlmAmt['#text']),
      currency: t.IntrBkSttlmAmt['@Ccy'],
      debtorIban: t.DbtrAcct.Id.IBAN,
      creditorIban: t.CdtrAcct.Id.IBAN,
    })),
  };
}

/**
 * The debtor's bank turning a customer's pain.001 into the interbank pacs.008: every transfer
 * keeps its end-to-end id and amount, and gets a transaction id and a UETR for tracking.
 */
export function pacs008FromPain001(
  pain: Pain001,
  options: {
    messageId: string;
    createdAt: Date;
    settlementDate: string;
    uetr: (endToEndId: string) => string;
  },
): string {
  return buildPacs008({
    messageId: options.messageId,
    createdAt: options.createdAt,
    settlementDate: options.settlementDate,
    instructingAgent: pain.debtor.bic,
    instructedAgent: pain.transfers[0]!.creditor.bic,
    transactions: pain.transfers.map((t, n) => ({
      endToEndId: t.endToEndId,
      transactionId: `${options.messageId}-${n + 1}`,
      uetr: options.uetr(t.endToEndId),
      amountMinor: t.amountMinor,
      currency: t.currency,
      debtor: pain.debtor,
      creditor: t.creditor,
      ...(t.remittance ? { remittance: t.remittance } : {}),
    })),
  });
}
