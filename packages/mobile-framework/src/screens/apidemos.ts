import type { Browser } from 'webdriverio';
import { Screen } from './screen';

// Screen objects for Appium's ApiDemos 6.0.18: classic Android views (no React Native). IDs and
// messages come from its source (appium/android-apidemos, app/src/main): layouts under res/layout,
// strings in res/values/strings.xml, behaviour in java/io/appium/android/apis.

export const APIDEMOS = 'io.appium.android.apis';
const id = (name: string) => `${APIDEMOS}:id/${name}`;

/** Activities the specs open directly, as `mobile: startActivity` wants them. */
export const ACTIVITY = {
  home: '.ApiDemos',
  controls: '.view.Controls1',
  seekBar: '.view.SeekBar1',
  ratingBar: '.view.RatingBar1',
  popupMenu: '.view.PopupMenu1',
  expandableList: '.view.ExpandableList1',
  toast: '.app.NotifyWithText',
  dateWidgets: '.view.DateWidgets1',
  tabs: '.view.Tabs1',
  cheeseList: '.view.List1',
} as const;
export type ApiDemosActivity = keyof typeof ACTIVITY;

abstract class ApiDemosScreen extends Screen {
  protected byAppId(name: string) {
    return this.byResourceId(id(name));
  }
}

/** The start list: Accessibility, Animation, App, Content, Graphics, Media, NFC, OS, Preference, Text, Views. */
export class ApiDemosHome extends ApiDemosScreen {
  protected readonly marker = 'unused';

  override async waitUntilShown(timeout = 20_000): Promise<this> {
    await this.byText('Views').waitForDisplayed({ timeout, timeoutMsg: 'The ApiDemos list did not show' });
    return this;
  }

  async open(entry: string): Promise<void> {
    await this.byText(entry).click();
  }

  /**
   * Brings a list entry on screen with Android's UiScrollable: the scrolling happens on the device,
   * in one command, however long the list is. Works for any scrollable list in any app.
   */
  async scrollTo(text: string): Promise<void> {
    await this.driver
      .$(
        `android=new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().text(${JSON.stringify(text)}))`,
      )
      .waitForDisplayed();
  }

  async shows(text: string): Promise<boolean> {
    return this.byText(text).isDisplayed();
  }
}

/** Views > Controls > 1. Light Theme: check boxes, radio buttons, a toggle, a spinner, text fields. */
export class ControlsScreen extends ApiDemosScreen {
  protected readonly marker = 'unused';
  static readonly PLANETS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];

  override async waitUntilShown(timeout = 15_000): Promise<this> {
    await this.byAppId('check1').waitForDisplayed({ timeout });
    return this;
  }

  async type(text: string): Promise<void> {
    await this.byAppId('edit').setValue(text);
    await this.hideKeyboard();
  }

  async text(): Promise<string> {
    return this.byAppId('edit').getText();
  }

  /** Focuses the text field (for pasting), with the keyboard up. */
  async focusText(): Promise<void> {
    await this.byAppId('edit').click();
  }

  async toggle(
    name: 'check1' | 'check2' | 'radio1' | 'radio2' | 'star' | 'toggle1' | 'toggle2',
  ): Promise<void> {
    await this.byAppId(name).click();
  }

  async isChecked(
    name: 'check1' | 'check2' | 'radio1' | 'radio2' | 'star' | 'toggle1' | 'toggle2',
  ): Promise<boolean> {
    return (await this.byAppId(name).getAttribute('checked')) === 'true';
  }

  /** The toggle button shows ON or OFF as its text. */
  async toggleText(name: 'toggle1' | 'toggle2'): Promise<string> {
    return this.byAppId(name).getText();
  }

  async pickPlanet(planet: string): Promise<void> {
    await this.byAppId('spinner1').click();
    await this.byText(planet).click();
  }

  async planet(): Promise<string> {
    return this.byAppId('spinner1').$('android=new UiSelector().resourceId("android:id/text1")').getText();
  }

  async isDisabledSaveEnabled(): Promise<boolean> {
    return this.byAppId('button_disabled').isEnabled();
  }
}

/** Views > Seek Bar: a 0-100 slider starting at 50; the app reports "<n> from touch=true". */
export class SeekBarScreen extends ApiDemosScreen {
  protected readonly marker = 'unused';

  override async waitUntilShown(timeout = 15_000): Promise<this> {
    await this.byAppId('seek').waitForDisplayed({ timeout });
    return this;
  }

  /** Taps the slider at a fraction of its width (0 = left end, 1 = right end). */
  async tapAt(fraction: number): Promise<void> {
    const bar = this.byAppId('seek');
    const { x, y } = await bar.getLocation();
    const { width, height } = await bar.getSize();
    await this.driver.tap({ x: Math.round(x + width * fraction), y: Math.round(y + height / 2) });
  }

  /** The slider's own value, as Android reports it to accessibility services. */
  async value(): Promise<number> {
    return Number(await this.byAppId('seek').getText());
  }

  async progressText(): Promise<string> {
    return this.byAppId('progress').getText();
  }
}

/** Views > Rating Bar: two editable bars (3 and 5 stars); the app reports "Rating: <n>/<stars>". */
export class RatingBarScreen extends ApiDemosScreen {
  protected readonly marker = 'unused';

  override async waitUntilShown(timeout = 15_000): Promise<this> {
    await this.byAppId('ratingbar2').waitForDisplayed({ timeout });
    return this;
  }

  /** Taps the n-th star of the five-star bar, in its middle. */
  async rate(stars: number): Promise<void> {
    const bar = this.byAppId('ratingbar2');
    const { x, y } = await bar.getLocation();
    const { width, height } = await bar.getSize();
    await this.driver.tap({ x: Math.round(x + (width * (stars - 0.5)) / 5), y: Math.round(y + height / 2) });
  }

  async ratingText(): Promise<string> {
    return this.byAppId('rating').getText();
  }
}

/** Views > Popup Menu: a button opening a menu; each item shows a toast. */
export class PopupMenuScreen extends ApiDemosScreen {
  protected readonly marker = 'unused';

  override async waitUntilShown(timeout = 15_000): Promise<this> {
    await this.byText('Make a Popup!').waitForDisplayed({ timeout });
    return this;
  }

  async openMenu(): Promise<void> {
    await this.byText('Make a Popup!').click();
  }

  async menuItems(): Promise<string[]> {
    const items = await this.driver.$$('android=new UiSelector().resourceId("android:id/title")');
    const labels: string[] = [];
    for (const item of items) labels.push(await item.getText());
    return labels;
  }

  async choose(item: string): Promise<void> {
    await this.driver
      .$(`android=new UiSelector().resourceId("android:id/title").text(${JSON.stringify(item)})`)
      .click();
  }
}

/** Views > Expandable Lists > 1. Custom Adapter: groups of names; a long press opens a context menu. */
export class ExpandableListScreen extends ApiDemosScreen {
  protected readonly marker = 'unused';

  override async waitUntilShown(timeout = 15_000): Promise<this> {
    await this.byText('People Names').waitForDisplayed({ timeout });
    return this;
  }

  async expand(group: string): Promise<void> {
    await this.byText(group).click();
  }

  async isShowing(name: string): Promise<boolean> {
    return this.byText(name).isDisplayed();
  }

  async longPress(name: string): Promise<void> {
    await this.byText(name).longPress({ duration: 1500 });
  }

  /** The context menu's header; it shares android:id/title with the menu items, so it is found by its text. */
  async showsMenuHeader(header: string): Promise<boolean> {
    return this.byText(header).isDisplayed();
  }

  async chooseMenuItem(item: string): Promise<void> {
    await this.byText(item).click();
  }
}

/** App > Notification > NotifyWithText: two buttons that each show a toast. */
export class ToastScreen extends ApiDemosScreen {
  protected readonly marker = 'unused';

  override async waitUntilShown(timeout = 15_000): Promise<this> {
    await this.byAppId('short_notify').waitForDisplayed({ timeout });
    return this;
  }

  async showShort(): Promise<void> {
    await this.byAppId('short_notify').click();
  }

  async showLong(): Promise<void> {
    await this.byAppId('long_notify').click();
  }
}

/**
 * Views > Date Widgets > 1. Dialog: a line showing the chosen date and time (`M-D-YYYY HH:MM`) and
 * buttons that open Android's own date and time picker dialogs. The dialogs are system views, so
 * they are found by Android's resource IDs.
 */
export class DateWidgetsScreen extends ApiDemosScreen {
  protected readonly marker = 'unused';

  override async waitUntilShown(timeout = 20_000): Promise<this> {
    await this.byAppId('pickDate').waitForDisplayed({ timeout, timeoutMsg: 'Date Widgets did not show' });
    return this;
  }

  async shownDateTime(): Promise<string> {
    return this.byAppId('dateDisplay').getText();
  }

  async openDatePicker(): Promise<void> {
    await this.byAppId('pickDate').click();
    await this.byResourceId('android:id/datePicker').waitForDisplayed();
  }

  async openTimePicker(): Promise<void> {
    await this.byAppId('pickTime').click();
    await this.byResourceId('android:id/timePicker').waitForDisplayed();
  }

  async nextMonth(): Promise<void> {
    await this.byResourceId('android:id/next').click();
  }

  /** Taps a day of the month the picker shows (only that month's days are in the UI tree). */
  async pickDay(day: number): Promise<void> {
    await this.driver
      .$(
        `android=new UiSelector().resourceId("android:id/month_view").childSelector(new UiSelector().text("${day}"))`,
      )
      .click();
  }

  /** The clock face's numbers are labelled for screen readers ("7", "30"), so they are found by that. */
  async pickTime(hour: number, minute: number, half: 'AM' | 'PM'): Promise<void> {
    await this.byResourceId(`android:id/${half.toLowerCase()}_label`).click();
    await this.byId(String(hour)).click();
    await this.byResourceId('android:id/minutes').waitForDisplayed();
    await this.byId(String(minute)).click();
  }

  async pickerHeaderDate(): Promise<string> {
    return this.byResourceId('android:id/date_picker_header_date').getText();
  }

  /** The dialog buttons by role: Android labels them in the app's language ("Cancel", "Annuler"). */
  async dialogButton(role: 'positive' | 'negative'): Promise<string> {
    return this.byResourceId(role === 'positive' ? 'android:id/button1' : 'android:id/button2').getText();
  }

  async confirm(): Promise<void> {
    await this.byResourceId('android:id/button1').click();
  }

  async cancel(): Promise<void> {
    await this.byResourceId('android:id/button2').click();
  }

  /**
   * The day of the first week that sits in the left-hand column: its weekday is the first day of
   * the week in the app's locale (Sunday in the US, Monday in France).
   */
  async dayInFirstColumn(): Promise<number> {
    let leftmost = { day: 1, x: Number.POSITIVE_INFINITY };
    for (let day = 1; day <= 7; day++) {
      const { x } = await this.driver
        .$(
          `android=new UiSelector().resourceId("android:id/month_view").childSelector(new UiSelector().text("${day}"))`,
        )
        .getLocation();
      if (x < leftmost.x) leftmost = { day, x };
    }
    return leftmost.day;
  }
}

/** Views > Tabs > 1. Content By Id: three tabs, each showing its own text ("tab1", "tab2", "tab3"). */
export class TabsScreen extends ApiDemosScreen {
  protected readonly marker = 'unused';

  override async waitUntilShown(timeout = 20_000): Promise<this> {
    await this.byResourceId('android:id/tabs').waitForDisplayed({ timeout, timeoutMsg: 'Tabs did not show' });
    return this;
  }

  async open(tab: 1 | 2 | 3): Promise<void> {
    await this.byText(`TAB${tab}`).click();
  }

  /** Which tab's content is showing: the content views are `view1` to `view3`. */
  async showing(): Promise<string | undefined> {
    for (const n of [1, 2, 3]) if (await this.byAppId(`view${n}`).isDisplayed()) return `tab${n}`;
    return undefined;
  }
}

/** Views > Lists > 01. Array: a long, sorted list of cheeses in an ordinary Android ListView. */
export class CheeseListScreen extends ApiDemosScreen {
  protected readonly marker = 'unused';
  private readonly list = this.byResourceId('android:id/list');

  override async waitUntilShown(timeout = 20_000): Promise<this> {
    await this.list.waitForDisplayed({ timeout, timeoutMsg: 'The cheese list did not show' });
    return this;
  }

  async firstVisible(): Promise<string> {
    const rows: { text: () => Promise<string>; height: number }[] = [];
    for (const row of await this.driver.$$('android=new UiSelector().resourceId("android:id/text1")')) {
      rows.push({ text: () => row.getText(), height: (await row.getSize()).height });
    }
    const full = Math.max(0, ...rows.map((r) => r.height));
    // A row scrolled half off the top is still in the tree; the first row at least half shown is
    // the one a user reads first. Relative to a full row, so it holds at any screen density.
    for (const row of rows) if (row.height >= full / 2) return row.text();
    return '';
  }

  /**
   * A fling: a fast flick that keeps the list moving after the finger lifts (Android's own gesture,
   * `mobile: flingGesture`). Returns whether the list can still move that way.
   */
  async fling(direction: 'up' | 'down'): Promise<boolean> {
    return (await this.driver.execute('mobile: flingGesture', {
      elementId: await this.list.elementId,
      direction,
      speed: 7_500,
    })) as boolean;
  }

  /** One scroll of `percent` of the list's height. Returns whether the list can still move that way. */
  async scroll(direction: 'up' | 'down', percent = 0.5): Promise<boolean> {
    return (await this.driver.execute('mobile: scrollGesture', {
      elementId: await this.list.elementId,
      direction,
      percent,
    })) as boolean;
  }
}

/**
 * The notification shade, which belongs to Android's System UI, not to the app. Opened with
 * Appium's openNotifications; closed with Back.
 */
export class NotificationShade extends Screen {
  protected readonly marker = 'unused';

  async open(): Promise<void> {
    await this.driver.openNotifications();
  }

  /**
   * Closes the shade and waits until it has gone. Collapsing is animated, and a tap made while the
   * shade still holds the screen lands on it, not on the app (15 Dec: the SMS test's tap on the
   * Forms tab was lost this way). While the shade is open, it is the window that has the focus.
   */
  async close(): Promise<void> {
    await this.driver.execute('mobile: statusBar', { command: 'collapse' });
    await this.driver.waitUntil(
      async () => {
        const windows = String(
          await this.driver.execute('mobile: shell', { command: 'dumpsys', args: ['window', 'windows'] }),
        );
        const focus = windows.split('\n').find((line) => line.includes('mCurrentFocus')) ?? '';
        return !focus.includes('NotificationShade');
      },
      { timeout: 10_000, interval: 500, timeoutMsg: 'The notification shade did not close' },
    );
  }

  /** The text of the first notification that contains `words`, once it shows. */
  async textContaining(words: string, timeout = 20_000): Promise<string> {
    // A new message shows twice in the shade (the heads-up and the list row), so take the first.
    const matches = () => this.driver.$$(`android=new UiSelector().textContains(${JSON.stringify(words)})`);
    await this.driver.waitUntil(async () => (await matches()).length > 0, {
      timeout,
      timeoutMsg: `No notification saying "${words}"`,
    });
    return (await matches())[0]!.getText();
  }

  /** A notification whose title is this text (the sender, for a message). */
  /**
   * A lone notification shows its title in `android:id/title`; once an app has several, System UI
   * bundles them and each row's title moves to `com.android.systemui:id/notification_title`.
   */
  notificationTitled(title: string) {
    return this.driver.$(
      `android=new UiSelector().resourceIdMatches(".*:id/(title|notification_title)").text(${JSON.stringify(title)})`,
    );
  }

  /**
   * Posts a notification from Android's shell (`cmd notification post`). Used because ApiDemos'
   * own notifications never show on Android 13+: it targets SDK 33 without declaring
   * POST_NOTIFICATIONS, so Android blocks them (a defect in the app, recorded in STATUS).
   * Needs the server's `adb_shell` feature (see fixtures.ts).
   */
  async post(tag: string, title: string, text: string): Promise<void> {
    await this.driver.execute('mobile: shell', {
      command: 'cmd',
      args: ['notification', 'post', '-t', shellQuote(title), shellQuote(tag), shellQuote(text)],
    });
  }

  /**
   * Removes a notification by flicking its row to the side, as a user would. The fling runs across
   * the row's width at the title's height (the title text alone is too narrow for Android to take
   * it as a dismiss) and stays 10% clear of the screen edges, which are the back gesture. Once in
   * 4 runs the shade ignored the gesture, so it is repeated, up to 3 times, only while the
   * notification is still there.
   */
  async dismiss(title: string): Promise<void> {
    for (let attempt = 1; attempt <= 3 && (await this.has(title)); attempt++) {
      const row = await this.driver.getElementRect(await this.notificationTitled(title).elementId);
      const screen = await this.driver.getWindowSize();
      await this.driver.execute('mobile: flingGesture', {
        left: Math.round(screen.width * 0.1),
        top: row.y,
        width: Math.round(screen.width * 0.8),
        height: Math.max(row.height, 1),
        direction: 'right',
      });
      // The row slides away before it leaves the UI tree.
      await this.driver
        .waitUntil(async () => !(await this.has(title)), { timeout: 3_000, interval: 300 })
        .catch(() => undefined);
    }
  }

  async has(title: string): Promise<boolean> {
    return this.notificationTitled(title).isDisplayed();
  }

  async tap(title: string): Promise<void> {
    await this.notificationTitled(title).click();
  }
}

/**
 * Toasts: short system messages with no ID of their own. UiAutomator2 exposes the one on screen as
 * an android.widget.Toast element, which only XPath can name. The element goes stale as soon as it
 * is found (reading its text fails), so the text is matched inside the XPath and only existence is
 * checked. A toast lasts 2 to 3.5 s; it was found within half a second on the emulator.
 */
export async function waitForToast(driver: Browser, text: string, timeout = 5_000): Promise<string> {
  const toast = driver.$(`//android.widget.Toast[@text=${xpathLiteral(text)}]`);
  await driver.waitUntil(() => toast.isExisting(), {
    timeout,
    interval: 100,
    timeoutMsg: `No toast "${text}" within ${timeout / 1000} s`,
  });
  return text;
}

/** A string as an XPath 1.0 literal, quotes included (XPath has no escape character). */
export function xpathLiteral(text: string): string {
  if (!text.includes('"')) return `"${text}"`;
  if (!text.includes("'")) return `'${text}'`;
  return `concat(${text
    .split('"')
    .map((part) => `"${part}"`)
    .join(`, '"', `)})`;
}

/** One argument for the device's shell: `mobile: shell` joins arguments with spaces, so quote each. */
export function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** All ApiDemos screens, built on one session. */
export function apiDemos(driver: Browser) {
  return {
    home: new ApiDemosHome(driver),
    controls: new ControlsScreen(driver),
    seekBar: new SeekBarScreen(driver),
    ratingBar: new RatingBarScreen(driver),
    popupMenu: new PopupMenuScreen(driver),
    expandableList: new ExpandableListScreen(driver),
    toast: new ToastScreen(driver),
    dateWidgets: new DateWidgetsScreen(driver),
    tabs: new TabsScreen(driver),
    cheeseList: new CheeseListScreen(driver),
    shade: new NotificationShade(driver),
  };
}

export type ApiDemos = ReturnType<typeof apiDemos>;
