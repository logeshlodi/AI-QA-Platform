// Unit tests for the advice the generator's check adds above a Playwright error.
import { describe, expect, it } from 'vitest';
import { failureAdvice } from '../src/commands/agents';

const onSelect = `Error: expect(locator).toHaveText(expected) failed
Expected: "Price (low to high)"
Received: "Name (A to Z)Name (Z to A)Price (low to high)Price (high to low)"
    17 × locator resolved to <select aria-label="Sort products" data-test="product-sort-container">…</select>`;

describe('failureAdvice', () => {
  it('points to toHaveValue when toHaveText read a dropdown', () => {
    expect(failureAdvice(onSelect)).toContain('toHaveValue');
  });

  it('says nothing about wrong text on any other element, which can be a product bug', () => {
    expect(failureAdvice(onSelect.replaceAll('select', 'span'))).toBe('');
  });

  it('says nothing about a dropdown that failed another way', () => {
    expect(failureAdvice(onSelect.replace('toHaveText', 'toBeEnabled'))).toBe('');
  });

  it('says how to check a text when a Locator is used like a page object, or a tag like a role', () => {
    const member = "x.spec.ts(9,46): error TS2339: Property 'price' does not exist on type 'Locator'.";
    expect(failureAdvice(member)).toContain('toContainText');
    const made = "x.spec.ts(9,46): error TS2339: Property 'tax' does not exist on type 'CheckoutPage'.";
    expect(failureAdvice(made)).toContain('CheckoutPage has no tax');
    const tag = `error TS2345: Argument of type '"span"' is not assignable to parameter of type '"none" | "search"'.`;
    expect(failureAdvice(tag)).toContain('"span" is an HTML tag');
  });
});
