# @aiqa/payments

Cards and payments messages, written from public standards only, with their own tests. It shows how
to test the messages a payments system lives on: build them, parse them, and refuse anything that
breaks the standard.

| Standard            | What is here                                                                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ISO 8583:1987       | Field dictionary (`src/iso8583/fields.ts`); pack and unpack with primary and secondary bitmaps; MTI and field checks; mandatory fields per message type; builders for 0100, 0110, 0400 and 0800; response codes (field 39) and what they mean |
| ISO/IEC 7812        | Luhn check digit; PCI DSS-style masking of the PAN (first six, last four)                                                                                                                                                                     |
| ISO 13616, ISO 9362 | IBAN check digits (mod 97), BIC shape                                                                                                                                                                                                         |
| ISO 20022           | pain.001.001.09 and pacs.008.001.08: build, parse, business rules the schema cannot see (counts, control sum), the pain.001 to pacs.008 hop, and validation against the official XSDs in `schemas/`                                           |

```ts
import { authorisationRequest, pack, unpack, buildPain001, validateAgainstXsd } from '@aiqa/payments';

const bytes = pack(
  authorisationRequest({
    pan: '4111111111111111',
    amountMinor: 1234,
    currency: '840',
    stan: '000123',
    at: new Date(),
    terminalId: 'TERM0001',
    merchantId: 'MERCHANT0000001',
  }),
);
const { valid, errors } = await validateAgainstXsd(buildPain001(input), 'pain.001.001.09');
```

Tests: `pnpm test:unit -- packages/payments`. Besides examples, `tests/properties.test.ts` checks rules
that must hold for every input, over hundreds of seeded inputs (`AIQA_SEED` replays a failure): pack
then unpack gives the same message; random bytes never crash the parser; a changed byte is never
read back as the same message. That last one found a real bug while the package was written: Node's
`ascii` decoder drops a byte's top bit, so a corrupted `0xB0` read back as `0`.
