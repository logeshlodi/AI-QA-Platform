/**
 * A minimal Screenplay, for the pattern comparison (docs/adr/0018-page-objects-app-actions-screenplay.md):
 * an Actor with Abilities performs Tasks and asks Questions. Enough to show the shape; this repository
 * uses page objects and app actions, and the ADR says why.
 */
import type { Page } from '@playwright/test';

/** What an actor can do: browse the web with a page. */
export class BrowseTheWeb {
  constructor(readonly page: Page) {}
  static using(page: Page) {
    return new BrowseTheWeb(page);
  }
}

export interface Task {
  performAs(actor: Actor): Promise<void>;
}
export interface Question<T> {
  answeredBy(actor: Actor): Promise<T>;
}

export class Actor {
  private readonly abilities = new Map<unknown, unknown>();
  constructor(readonly name: string) {}
  static named(name: string) {
    return new Actor(name);
  }
  whoCan(ability: object): this {
    this.abilities.set(ability.constructor, ability);
    return this;
  }
  abilityTo<T>(type: new (...args: never[]) => T): T {
    const ability = this.abilities.get(type);
    if (!ability) throw new Error(`${this.name} cannot ${type.name}`);
    return ability as T;
  }
  async attemptsTo(...tasks: Task[]): Promise<void> {
    for (const task of tasks) await task.performAs(this);
  }
  asks<T>(question: Question<T>): Promise<T> {
    return question.answeredBy(this);
  }
}

// Tasks and questions for SauceDemo.
export const Login = {
  as: (username: string, password = 'secret_sauce'): Task => ({
    async performAs(actor) {
      const { page } = actor.abilityTo(BrowseTheWeb);
      await page.goto('/');
      await page.getByPlaceholder('Username').fill(username);
      await page.getByPlaceholder('Password').fill(password);
      await page.getByRole('button', { name: 'Login' }).click();
    },
  }),
};

export const AddToCart = {
  product: (name: string): Task => ({
    async performAs(actor) {
      const { page } = actor.abilityTo(BrowseTheWeb);
      await page
        .getByTestId('inventory-item')
        .filter({ hasText: name })
        .getByRole('button', { name: 'Add to cart' })
        .click();
    },
  }),
};

export const CartCount: Question<string> = {
  answeredBy: async (actor) =>
    (await actor.abilityTo(BrowseTheWeb).page.getByTestId('shopping-cart-badge').textContent()) ?? '0',
};
