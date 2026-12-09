import type { Browser } from 'webdriverio';
import { selectorFor, type LocatorMethod, type ScreenHealer } from '../healing';

/**
 * The base of every screen object. Locator order, best first:
 *  1. accessibility ID (`~id`): Android's content-desc, iOS's accessibility identifier; the same
 *     selector on both platforms, and what a screen reader announces;
 *  2. resource ID or UiSelector text, for system views the app does not own (dialogs, pickers);
 *  3. XPath only with a comment saying why nothing else works. It is slow on Android and breaks
 *     when the layout changes.
 *
 * WebdriverIO 10's `$` is strict: a selector that matches two elements throws. Use `$$` when
 * several are expected, and narrow the selector when one is.
 *
 * Screen objects act and read; specs assert (with `expect.poll` for anything that changes).
 */
/** An Android selector and an iOS selector for the same thing on screen. */
export interface PlatformSelectors {
  android: string;
  ios: string;
}

export abstract class Screen {
  /** The accessibility ID on the screen's root view, used to tell that the screen is showing. */
  protected abstract readonly marker: string;

  constructor(
    protected readonly driver: Browser,
    /** Given by the `screens` fixture; screens built without it locate without healing. */
    protected readonly healer?: ScreenHealer,
  ) {}

  /**
   * A locator that heals: named (`LoginScreen.loginButton`) so its fingerprint can be kept, and
   * found again if the app renames it (see src/healing.ts). Without a healer, a plain lookup.
   */
  protected async locate(key: string, method: LocatorMethod, value: string) {
    if (this.healer) return this.healer.locate(key, method, value);
    return this.driver.$(selectorFor(method, value));
  }

  protected byId(id: string) {
    return this.driver.$(`~${id}`);
  }

  /**
   * Text on screen. Android finds it through UiAutomator's UiSelector; iOS through an XCUITest
   * predicate on the element's label or value. The same screen object then serves both platforms:
   * accessibility IDs need nothing, and text lookups are the only other kind this app's screens use.
   */
  protected byText(text: string) {
    const quoted = JSON.stringify(text);
    return this.driver.isIOS
      ? this.driver.$(`-ios predicate string:label == ${quoted} OR value == ${quoted}`)
      : this.driver.$(`android=new UiSelector().text(${quoted})`);
  }

  protected byTextContaining(text: string) {
    const quoted = JSON.stringify(text);
    return this.driver.isIOS
      ? this.driver.$(`-ios predicate string:label CONTAINS ${quoted} OR value CONTAINS ${quoted}`)
      : this.driver.$(`android=new UiSelector().textContains(${quoted})`);
  }

  /**
   * One element, located its own way on each platform: the screen object's methods stay the same,
   * and the platform picks the selector. For what the system draws (alerts, dialogs), where the
   * app's accessibility IDs do not reach.
   */
  protected byPlatform(selectors: PlatformSelectors) {
    return this.driver.$(this.driver.isIOS ? selectors.ios : selectors.android);
  }

  /** Android system views (permission dialogs, pickers) by resource ID; iOS has no such IDs. */
  protected byResourceId(id: string) {
    if (this.driver.isIOS)
      throw new Error(
        `${this.constructor.name}: "${id}" is an Android resource ID; give this screen an iOS locator.`,
      );
    return this.driver.$(`android=new UiSelector().resourceId(${JSON.stringify(id)})`);
  }

  async waitUntilShown(timeout = 20_000): Promise<this> {
    await this.byId(this.marker).waitForDisplayed({
      timeout,
      timeoutMsg: `${this.constructor.name} did not show`,
    });
    return this;
  }

  async isShown(): Promise<boolean> {
    return this.byId(this.marker).isDisplayed();
  }

  /** Whether some text is on screen now (no waiting; use with expect.poll). */
  async showsText(text: string): Promise<boolean> {
    return this.byText(text).isDisplayed();
  }

  /**
   * Scrolls a container until a target shows, with UiAutomator2's own scroll gesture
   * (`mobile: scrollGesture`): Android performs it inside the container, away from the screen edges
   * where a swipe would open the notification shade or go home. Hand-built W3C touch moves did not
   * scroll this React Native app on the emulator; the native gesture does. Down first; if the end
   * is reached without finding the target, it was above, so up. On iOS, XCUITest's `mobile: scroll`.
   */
  protected async scrollUntilShown(
    target: ReturnType<Screen['byId']>,
    container: ReturnType<Screen['byId']>,
    maxScrolls = 6,
  ): Promise<void> {
    for (const direction of ['down', 'up'] as const) {
      for (let i = 0; i < maxScrolls; i++) {
        if (await target.isDisplayed()) return;
        if (this.driver.isIOS) {
          // XCUITest's own scroll inside the element; it does not say whether the end was reached.
          await this.driver.execute('mobile: scroll', { elementId: await container.elementId, direction });
          continue;
        }
        const canScrollMore = await this.driver.execute('mobile: scrollGesture', {
          elementId: await container.elementId,
          direction,
          percent: 0.75,
        });
        if (canScrollMore === false) break;
      }
    }
    if (!(await target.isDisplayed())) throw new Error(`Not on screen after scrolling down and up`);
  }

  /** The soft keyboard covers the lower half of the screen; buttons under it cannot be tapped. */
  async hideKeyboard(): Promise<void> {
    if (await this.driver.isKeyboardShown()) await this.driver.hideKeyboard();
  }
}
