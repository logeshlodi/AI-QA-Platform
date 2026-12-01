# Locator order, best first

1. `getByRole(role, { name })`: what assistive technology and users see.
2. `getByLabel` for form fields; `getByPlaceholder` when there is no label.
3. `getByText` for non-interactive text.
4. `getByTestId` when nothing user-facing is stable.
5. CSS as a last resort, scoped to a region; XPath never in a suite.

A healed locator must match exactly one element, keep the page object's `.describe()`, and leave the
specs unchanged. If users cannot find the element either, it is a product bug, not a heal.
