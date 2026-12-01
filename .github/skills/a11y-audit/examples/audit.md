# Example finding

- serious — `button.icon-only` (cart remove) has no accessible name — WCAG 4.1.2. Fix: `aria-label="Remove {item}"`. Test: `getByRole('button', { name: /remove/i })`.
