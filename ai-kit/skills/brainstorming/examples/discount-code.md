# Brainstorm: apply one discount code

Inputs: empty ★, spaces around, lower case, 64+ characters, emoji, SQL-looking text.
States: code expired ★, code used up, cart empty, cart below minimum ★.
Concurrency: two tabs apply different codes ★.
Errors: service times out → message and retry; no double discount ★.
A11y: error announced to screen readers; focus returns to the field.
Questions: Is a second code an error or a replacement? Do codes stack with sale prices?
