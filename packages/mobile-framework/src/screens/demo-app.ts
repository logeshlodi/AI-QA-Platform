import type { Browser } from 'webdriverio';
import type { ScreenHealer } from '../healing';
import { Screen } from './screen';

// Screen objects for WebdriverIO's native demo app 2.2.0 (React Native, Expo). The accessibility
// IDs come from the app's source: `testProperties(id)` in src/config/TestProperties.ts sets the
// Android content-desc, and buttons are `button-<text or testID>`.

/** Tabs in the bottom bar, by their accessibility label. Permissions and Data are in the side menu. */
export type Tab = 'Home' | 'Webview' | 'Login' | 'Forms' | 'Swipe' | 'Drag';
export type MenuItem =
  'home' | 'webview' | 'login' | 'forms' | 'swipe' | 'drag' | 'permissions' | 'data-management';

export class Navigation extends Screen {
  protected readonly marker = 'Menu';

  async open(tab: Tab): Promise<void> {
    await this.byId(tab).click();
  }

  /** The side menu lists every screen, including the two that are not in the tab bar. */
  async openFromMenu(item: MenuItem): Promise<void> {
    await this.byId('Menu').click();
    await this.byId('tab-side-menu-panel').waitForDisplayed();
    await this.byId(`side-menu-item-${item}`).click();
  }

  async isMenuOpen(): Promise<boolean> {
    return this.byId('tab-side-menu-panel').isDisplayed();
  }

  /** Android's system back button. */
  async back(): Promise<void> {
    await this.driver.back();
  }
}

export class HomeScreen extends Screen {
  protected readonly marker = 'Home-screen';
}

export type AppPermission = 'camera' | 'microphone' | 'location' | 'photos';

/**
 * Four switches that show the app's runtime permissions as Android reports them; the app re-reads
 * them when the screen opens and when it comes back to the foreground. Turning one on asks Android
 * (the system dialog); turning a granted one off only explains that revoking is done in Settings.
 * Reached from the side menu or the `wdio://permissions` deep link.
 */
export class PermissionsScreen extends Screen {
  protected readonly marker = 'Permissions-screen';

  private switchFor(permission: AppPermission) {
    return this.byId(`permission-switch-${permission}`);
  }

  async isOn(permission: AppPermission): Promise<boolean> {
    return (await this.switchFor(permission).getAttribute('checked')) === 'true';
  }

  async toggle(permission: AppPermission): Promise<void> {
    await this.switchFor(permission).click();
  }
}

/**
 * Android's runtime-permission dialog. It belongs to the permission controller, not to the app, so it
 * is found by that package's resource IDs (Android 11 and later).
 */
export class PermissionDialog extends Screen {
  protected readonly marker = 'unused';
  private static readonly BUTTONS = {
    whileUsing: 'com.android.permissioncontroller:id/permission_allow_foreground_only_button',
    onlyThisTime: 'com.android.permissioncontroller:id/permission_allow_one_time_button',
    deny: 'com.android.permissioncontroller:id/permission_deny_button',
  } as const;

  override async waitUntilShown(timeout = 10_000): Promise<this> {
    await this.message.waitForDisplayed({ timeout, timeoutMsg: 'No permission dialog appeared' });
    return this;
  }

  override async isShown(): Promise<boolean> {
    return this.message.isDisplayed();
  }

  private get message() {
    return this.byResourceId('com.android.permissioncontroller:id/permission_message');
  }

  async text(): Promise<string> {
    return this.message.getText();
  }

  async answer(choice: keyof typeof PermissionDialog.BUTTONS): Promise<void> {
    await this.byResourceId(PermissionDialog.BUTTONS[choice]).click();
  }
}

export type Store = 'memory' | 'async' | 'sqlite' | 'secure';

/**
 * Four ways an app keeps data: in memory (gone when the app stops), a key-value table and SQLite
 * (kept on disk until the app's data is cleared), and the Android Keystore. Each has an input, a
 * Save and a Clear button, and a read-out. Reached from the side menu or `wdio://data-management`.
 */
export class DataScreen extends Screen {
  protected readonly marker = 'DataManagement-screen';
  /** What an empty read-out says: memory and the disk-backed stores word it differently. */
  static readonly EMPTY_MEMORY = '— empty —';
  static readonly NOTHING_SAVED = '— nothing saved yet —';

  async save(store: Store, value: string): Promise<void> {
    await this.scrollUntilShown(this.byId(`data-${store}-input`), this.byId(this.marker));
    await this.byId(`data-${store}-input`).setValue(value);
    await this.hideKeyboard();
    await this.scrollUntilShown(this.byId(`button-data-${store}-save`), this.byId(this.marker));
    await this.byId(`button-data-${store}-save`).click();
  }

  async value(store: Store): Promise<string> {
    await this.scrollUntilShown(this.byId(`data-${store}-readout`), this.byId(this.marker));
    return this.byId(`data-${store}-readout`).getText();
  }
}

export class LoginScreen extends Screen {
  protected readonly marker = 'Login-screen';

  private get email() {
    return this.byId('input-email');
  }
  private get password() {
    return this.byId('input-password');
  }
  private get repeatPassword() {
    return this.byId('input-repeat-password');
  }

  async switchToSignUp(): Promise<void> {
    await this.byId('button-sign-up-container').click();
    await this.repeatPassword.waitForDisplayed();
  }

  async switchToLogin(): Promise<void> {
    await this.byId('button-login-container').click();
  }

  async fill(email: string, password: string, repeat?: string): Promise<void> {
    await (await this.locate('LoginScreen.email', 'byId', 'input-email')).setValue(email);
    await (await this.locate('LoginScreen.password', 'byId', 'input-password')).setValue(password);
    if (repeat !== undefined) await this.repeatPassword.setValue(repeat);
    await this.hideKeyboard();
  }

  async submitLogin(): Promise<void> {
    await (await this.locate('LoginScreen.loginButton', 'byId', 'button-LOGIN')).click();
  }

  /** The fingerprint button: the app shows it only when the device has a fingerprint enrolled. */
  async hasBiometricButton(): Promise<boolean> {
    return this.byId('button-biometric').isDisplayed();
  }

  async signInWithFingerprint(): Promise<void> {
    await this.byId('button-biometric').click();
  }

  async submitSignUp(): Promise<void> {
    await this.byId('button-SIGN UP').click();
  }

  async isSignUpShown(): Promise<boolean> {
    return this.repeatPassword.isDisplayed();
  }

  /** What the password field holds as the app sees it: Android reports dots for a secure field. */
  async passwordFieldIsSecure(): Promise<boolean> {
    return (await this.password.getAttribute('password')) === 'true';
  }
}

/** The app's validation messages, worded as the app words them. */
export const LOGIN_ERRORS = {
  email: 'Please enter a valid email address',
  password: 'Please enter at least 8 characters', // review-ok: the app's error message, not a password
  repeat: 'Please enter the same password',
} as const;

/**
 * The Webview tab's own error view, drawn natively when the page cannot load: "Error loading page"
 * with Chromium's error code (net::ERR_INTERNET_DISCONNECTED offline). The page itself, when it
 * loads, is read through the WEBVIEW context instead.
 */
export class WebviewScreen extends Screen {
  /** Not used: the tab's root has no accessibility ID; the error view is found by its text. */
  protected readonly marker = 'webview';

  async isErrorShown(): Promise<boolean> {
    return this.byTextContaining('Error loading page').isDisplayed();
  }

  /** The reason under the error, e.g. "Description: net::ERR_INTERNET_DISCONNECTED". */
  async errorDescription(): Promise<string> {
    return this.byTextContaining('Description:').getText();
  }
}

export class FormsScreen extends Screen {
  protected readonly marker = 'Forms-screen';

  async type(text: string): Promise<void> {
    await this.byId('text-input').setValue(text);
    await this.hideKeyboard();
  }

  async clearInput(): Promise<void> {
    await this.byId('text-input').clearValue();
    await this.hideKeyboard();
  }

  /** Pastes what is on the clipboard into the input, as a long-press > Paste would (Android's paste key). */
  async paste(): Promise<void> {
    await this.byId('text-input').click();
    await this.driver.pressKeyCode(279); // KEYCODE_PASTE
    await this.hideKeyboard();
  }

  /** The app echoes the input into a separate text view; reading it proves the input event fired. */
  async echoedText(): Promise<string> {
    return this.byId('input-text-result').getText();
  }

  async toggleSwitch(): Promise<void> {
    await this.byId('switch').click();
  }

  async isSwitchOn(): Promise<boolean> {
    return (await this.byId('switch').getAttribute('checked')) === 'true';
  }

  async switchLabel(): Promise<string> {
    return this.byId('switch-text').getText();
  }

  /** Opens the native picker and taps an option by its label. */
  async choose(option: string): Promise<void> {
    await this.byId('Dropdown').click();
    await this.byText(option).waitForDisplayed();
    await this.byText(option).click();
  }

  /** The value shown in the closed dropdown (a read-only text field inside it). */
  async chosen(): Promise<string> {
    return this.byId('Dropdown').$('android=new UiSelector().className("android.widget.EditText")').getText();
  }

  async tapActive(): Promise<void> {
    await this.scrollToButtons();
    await this.byId('button-Active').click();
  }

  async tapInactive(): Promise<void> {
    await this.scrollToButtons();
    await this.byId('button-Inactive').click();
  }

  /** The buttons can sit below the fold on a small screen; the scroll target is the form itself. */
  private async scrollToButtons(): Promise<void> {
    await this.scrollUntilShown(this.byId('button-Active'), this.byId('Forms-screen'), 5);
  }
}

export class SwipeScreen extends Screen {
  protected readonly marker = 'Swipe-screen';

  /** The carousel has a testID, which React Native turns into a resource ID on Android. */
  private get carousel() {
    return this.byResourceId('Carousel');
  }

  /**
   * Swipes the carousel with UiAutomator2's own gesture (`mobile: swipeGesture`): `left` brings the
   * next card. Checked on the emulator, where hand-built W3C touch moves did not move this carousel.
   */
  async swipeCarousel(direction: 'left' | 'right'): Promise<void> {
    const before = await this.settledCardTitle();
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.driver.execute('mobile: swipeGesture', {
        elementId: await this.carousel.elementId,
        direction,
        percent: 0.75,
      });
      // The carousel sometimes ignores a swipe, or (on a slow, software-rendered CI emulator) starts
      // to move and springs back, so read mid-animation it looks moved when it is not. Count it as
      // moved only when another card is still in the middle a second later; swipe again only when
      // the card did not change, so a swipe that worked is never doubled.
      const settled = async () => {
        const now = await this.currentCardTitle();
        if (now === before) return false;
        await this.driver.pause(1_000); // review-ok: let the snap animation finish before re-reading
        return (await this.currentCardTitle()) === now;
      };
      const moved = await this.driver
        .waitUntil(settled, { timeout: 8_000, interval: 300 })
        .catch(() => false);
      if (moved) return;
    }
  }

  /**
   * The card in the middle once the carousel has stopped moving: the same title twice, a second
   * apart. Just after the screen opens, a slow (software-rendered) emulator is still animating the
   * carousel in, and a title read then is not the card a swipe starts from.
   */
  async settledCardTitle(): Promise<string> {
    // Right after the screen opens the carousel can still be empty (15 Dec: "No carousel item on
    // screen"), so the first read waits until a card is there.
    let last = '';
    await this.driver.waitUntil(
      async () => {
        last = await this.currentCardTitle().catch(() => '');
        return last !== '';
      },
      { timeout: 15_000, interval: 500, timeoutMsg: 'No carousel card appeared' },
    );
    for (let i = 0; i < 10; i++) {
      await this.driver.pause(1_000); // review-ok: the carousel has no "done moving" signal to wait for
      const now = await this.currentCardTitle();
      if (now === last) return now;
      last = now;
    }
    return last;
  }

  /**
   * The title of the card in the middle of the screen. The carousel keeps its neighbours in the UI
   * tree (partly visible), so "is this text displayed" cannot say which card is current: the item
   * nearest the centre is. Each item (`__CAROUSEL_ITEM_n__`) holds the `card` view, an icon glyph,
   * the title (upper-cased by the app) and a line of text, side by side rather than nested.
   */
  async currentCardTitle(): Promise<string> {
    const { width } = await this.driver.getWindowSize();
    const items = await this.driver.$$(
      'android=new UiSelector().resourceIdMatches("__CAROUSEL_ITEM_[0-9]+__")',
    );
    const rects = [];
    for (const item of items) rects.push({ ...(await item.getLocation()), ...(await item.getSize()) });
    const centre = pickNearestToCentre(rects, width);
    if (centre < 0) throw new Error('No carousel item on screen');
    const texts = await items[centre]!.$$('android=new UiSelector().className("android.widget.TextView")');
    for (const text of texts) {
      const value = await text.getText();
      if (isCardTitle(value)) return value;
    }
    throw new Error('The centre carousel item has no title');
  }

  /**
   * Scrolls the screen down until the hidden logo and its caption show. The caption sits below the
   * logo: stopping at the logo left it just under the fold on GitHub's emulator (30 Nov), so scroll
   * until the caption is in view, which brings the logo with it.
   */
  async scrollToHiddenLogo(): Promise<void> {
    await this.scrollUntilShown(this.byText(HIDDEN_LOGO_CAPTION), this.byId('Swipe-screen'));
  }

  async isLogoShown(): Promise<boolean> {
    return this.byId('WebdriverIO logo').isDisplayed();
  }
}

/** The text under the hidden logo on the Swipe screen. */
export const HIDDEN_LOGO_CAPTION = 'You found me!!!';

/** A card title: upper-case words, not an icon glyph (a single private-use character). */
export function isCardTitle(text: string): boolean {
  return /[A-Z]{2}/.test(text) && text === text.toUpperCase();
}

/** Index of the rectangle whose horizontal centre is closest to the screen's, or -1 when none. */
export function pickNearestToCentre(rects: { x: number; width: number }[], screenWidth: number): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  rects.forEach((r, i) => {
    const distance = Math.abs(r.x + r.width / 2 - screenWidth / 2);
    if (r.width > 0 && distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return best;
}

/** The nine puzzle pieces and where each one goes. */
export const PUZZLE_PIECES = ['l1', 'l2', 'l3', 'c1', 'c2', 'c3', 'r1', 'r2', 'r3'] as const;
export type Piece = (typeof PUZZLE_PIECES)[number];

/**
 * A piece dropped on its own place turns invisible and the app counts it; a wrong drop snaps
 * back. Nothing on screen shows the count until all nine are placed.
 */
export class DragScreen extends Screen {
  protected readonly marker = 'Drag-drop-screen';

  async drag(piece: Piece, to: Piece = piece): Promise<void> {
    await this.byId(`drag-${piece}`).dragAndDrop(this.byId(`drop-${to}`), { duration: 400 });
  }

  /**
   * The success view is in the UI tree only while all nine pieces are placed. Presence is checked,
   * not visibility: the confetti drawn over it makes "displayed" flicker.
   */
  async isSolved(): Promise<boolean> {
    return this.byText('Congratulations').isExisting();
  }

  /**
   * Taps Retry until the puzzle comes back. The success view fires a confetti animation drawn on
   * top of it, which swallows taps for about three seconds, so a single tap can land on the confetti.
   */
  async retry(): Promise<void> {
    await this.driver.waitUntil(
      async () => {
        if (await this.byId('button-Retry').isExisting()) await this.byId('button-Retry').click();
        return !(await this.isSolved());
      },
      { timeout: 12_000, interval: 1_500, timeoutMsg: 'Retry did not bring the puzzle back' },
    );
  }
}

/**
 * The app's alert dialog. React Native shows it with AndroidX, so the title's ID belongs to the app
 * (`com.wdiodemoapp:id/alert_title`, checked on the emulator) while the message and the buttons keep
 * Android's own IDs: button1 is positive (the last one given), button2 negative, button3 neutral.
 * Android draws button labels in capitals, and UiAutomator2 reports them as drawn.
 */
export class NativeAlert extends Screen {
  /** Not used: the dialog has no accessibility ID; the methods below find it per platform. */
  protected readonly marker = 'alert';

  /**
   * The same alert, as each platform draws it: Android's AlertDialog with its resource IDs, iOS's
   * XCUIElementTypeAlert (title first, then the message, as static texts in that order).
   */
  static readonly LOCATORS = {
    title: {
      android: 'android=new UiSelector().resourceIdMatches(".*:id/(alert_title|alertTitle)")',
      ios: '-ios class chain:**/XCUIElementTypeAlert/**/XCUIElementTypeStaticText[1]',
    },
    message: {
      android: 'android=new UiSelector().resourceId("android:id/message")',
      ios: '-ios class chain:**/XCUIElementTypeAlert/**/XCUIElementTypeStaticText[2]',
    },
  } as const;

  private get titleView() {
    return this.byPlatform(NativeAlert.LOCATORS.title);
  }

  override async waitUntilShown(timeout = 10_000): Promise<this> {
    await this.titleView.waitForDisplayed({ timeout, timeoutMsg: 'No alert appeared' });
    return this;
  }

  override async isShown(): Promise<boolean> {
    return this.titleView.isDisplayed();
  }

  async title(): Promise<string> {
    return this.titleView.getText();
  }

  async message(): Promise<string> {
    return this.byPlatform(NativeAlert.LOCATORS.message).getText();
  }

  /** The button labels, left to right, as drawn (capitals on Android). */
  async buttons(): Promise<string[]> {
    if (this.driver.isIOS) {
      const labels: string[] = [];
      for (const button of await this.driver.$$(
        '-ios class chain:**/XCUIElementTypeAlert/**/XCUIElementTypeButton',
      ))
        labels.push(await button.getText());
      return labels;
    }
    const labels: string[] = [];
    for (const id of ['android:id/button3', 'android:id/button2', 'android:id/button1']) {
      const button = this.byResourceId(id);
      if (await button.isExisting()) labels.push(await button.getText());
    }
    return labels;
  }

  /** Taps a button by its label, in any letter case. */
  async tap(label: string): Promise<void> {
    if (this.driver.isIOS) {
      // XCUITest predicates compare without case with [c].
      await this.driver
        .$(`-ios predicate string:type == "XCUIElementTypeButton" AND label ==[c] ${JSON.stringify(label)}`)
        .click();
      return;
    }
    const pattern = `(?i)^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
    await this.driver
      .$(
        `android=new UiSelector().resourceIdMatches("android:id/button[123]").textMatches(${JSON.stringify(pattern)})`,
      )
      .click();
  }
}

/** All screens of the demo app, built on one session. */
export function demoApp(driver: Browser, healer?: ScreenHealer) {
  return {
    nav: new Navigation(driver),
    home: new HomeScreen(driver),
    permissions: new PermissionsScreen(driver),
    permissionDialog: new PermissionDialog(driver),
    data: new DataScreen(driver),
    login: new LoginScreen(driver, healer),
    forms: new FormsScreen(driver),
    swipe: new SwipeScreen(driver),
    drag: new DragScreen(driver),
    alert: new NativeAlert(driver),
    webview: new WebviewScreen(driver),
  };
}

export type DemoApp = ReturnType<typeof demoApp>;
