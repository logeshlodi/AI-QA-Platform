# Naming guide for this repository

- **Files**: kebab-case with the kind: `cart.page.ts`, `booking.client.ts`, `order-flow.spec.ts`.
- **Classes**: PascalCase nouns for what they model: `CartPage`, `BookingClient`, `KafkaBus`.
- **Methods**: verbs for the user's intent: `addToCart(item)`, `checkout()`, `createBooking(data)`.
- **Locators**: the element as a user sees it: `checkoutButton`, `totalLabel`, `errorMessage`.
- **Booleans**: questions: `isLoaded`, `hasErrors`, `canRetry`.
- **Test data**: what makes it special: `lockedOutUser`, `expiredDiscount`, `emptyCart`.
- **Titles**: what the user gets: "a locked-out user is refused with a reason".
- **One idea, one word**: the glossary in `memories/repo/domain/glossary.jsonl` and the docs decide.
