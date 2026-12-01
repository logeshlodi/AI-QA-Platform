# Example: Vitest for a pure function

```ts
import { describe, expect, it } from 'vitest';
import { nodeSupported } from '../quickstart.mjs';

describe('nodeSupported', () => {
  it('accepts the 22 line from 22.22.0', () => expect(nodeSupported('22.22.0')).toBe(true));
  it('refuses an older 22', () => expect(nodeSupported('22.1.0')).toBe(false));
});
```
