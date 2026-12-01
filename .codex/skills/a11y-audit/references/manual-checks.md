# The checks axe cannot do

- Keyboard: every control reachable with Tab, in a sensible order, focus always visible, no trap,
  Escape closes dialogs.
- Names: every control's accessible name says what it does (`getByRole(role, { name })` finds it).
- Feedback: errors announced (aria-live, or focus moved to them), not shown by colour alone.
- Zoom: 200 % without losing content; reflow at 320 px wide.
  WCAG 2.2 AA criteria most often hit: 1.1.1 (text alternatives), 1.4.3 (contrast), 2.1.1 (keyboard),
  2.4.7 (focus visible), 3.3.1 (error identification), 4.1.2 (name, role, value).
