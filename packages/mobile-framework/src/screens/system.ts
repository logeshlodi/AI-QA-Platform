import type { Browser } from 'webdriverio';
import { NotificationShade } from './apidemos';
import { Screen } from './screen';

/**
 * Android's own screens that the device-feature specs pass through: fingerprint setup in Settings,
 * the system's fingerprint prompt, and the notification shade. They belong to Android, not the app,
 * so they are found by their visible text or System UI's resource IDs (seen on the API 34 Google
 * Play image, 8 Dec), not by the app's accessibility IDs.
 */

/** Settings > Security > Fingerprint: the steps a user taps through to add a fingerprint. */
export class FingerprintSetup extends Screen {
  /** Not used: Settings has no accessibility ID on these pages; each step is found by its text. */
  protected readonly marker = 'fingerprint-setup';

  /**
   * Gets past the lock screen. Setting a PIN can lock the device at once (seen on the emulator):
   * the lock screen then asks for the PIN before anything else can be tapped.
   */
  async unlock(pin: string): Promise<void> {
    await this.driver.execute('mobile: shell', { command: 'wm', args: ['dismiss-keyguard'] });
    const prompt = this.byText('Enter your PIN');
    if (
      await prompt.waitForDisplayed({ timeout: 3_000 }).then(
        () => true,
        () => false,
      )
    ) {
      await this.driver.execute('mobile: shell', { command: 'input', args: ['text', pin] });
      await this.driver.pressKeyCode(66); // KEYCODE_ENTER
      await prompt.waitForDisplayed({ reverse: true, timeout: 10_000, timeoutMsg: 'The lock screen stayed' });
    }
  }

  /**
   * Opens fingerprint setup. Android asks for the screen-lock PIN first, unless the PIN was just
   * entered on the lock screen (seen on the emulator: setup then opens at its consent page).
   */
  async open(pin: string): Promise<void> {
    await this.unlock(pin);
    await this.driver.execute('mobile: shell', {
      command: 'am',
      args: ['start', '-a', 'android.settings.FINGERPRINT_ENROLL'],
    });
    const askPin = this.byText('Re-enter your PIN');
    const consent = this.byText('Set up Pixel Imprint'); // the Google Play image's name for fingerprint unlock
    await this.driver.waitUntil(async () => (await askPin.isDisplayed()) || (await consent.isDisplayed()), {
      timeout: 15_000,
      timeoutMsg: 'Fingerprint setup did not open',
    });
    if (await askPin.isDisplayed()) {
      await this.driver.execute('mobile: shell', { command: 'input', args: ['text', pin] });
      await this.driver.pressKeyCode(66); // KEYCODE_ENTER
    }
  }

  /**
   * The consent page: "MORE" scrolls the text until "I AGREE" appears. The number of pages of
   * text differs between images, so it taps MORE while there is one.
   */
  async agree(): Promise<void> {
    const agree = this.byText('I AGREE');
    await this.driver.waitUntil(
      async () => {
        if (await agree.isDisplayed()) return true;
        const more = this.byText('MORE');
        if (await more.isDisplayed()) await more.click();
        return false;
      },
      { timeout: 30_000, interval: 1_000, timeoutMsg: 'Fingerprint setup showed no I AGREE button' },
    );
    await agree.click();
    await this.byText('Touch the sensor').waitForDisplayed({
      timeout: 15_000,
      timeoutMsg: 'Fingerprint setup did not ask to touch the sensor',
    });
  }

  /** Whether setup has saved the fingerprint ("Fingerprint added"). */
  async isAdded(): Promise<boolean> {
    return this.byText('Fingerprint added').isDisplayed();
  }

  async done(): Promise<void> {
    await this.byText('DONE').click();
  }
}

/** The system's fingerprint prompt that an app opens (BiometricPrompt, drawn by System UI). */
export class BiometricPrompt extends Screen {
  /** Not used: System UI's views have resource IDs, not accessibility IDs. */
  protected readonly marker = 'biometric-prompt';

  private get icon() {
    return this.byResourceId('com.android.systemui:id/biometric_icon');
  }

  override async waitUntilShown(timeout = 15_000): Promise<this> {
    await this.icon.waitForDisplayed({ timeout, timeoutMsg: 'No fingerprint prompt appeared' });
    return this;
  }

  override async isShown(): Promise<boolean> {
    return this.icon.isDisplayed();
  }

  async title(): Promise<string> {
    return this.byResourceId('com.android.systemui:id/title').getText();
  }

  /**
   * Whether the prompt shows that it refused a finger ("Fingerprint not recognized"). The message
   * is matched by its words, case-insensitively, so the check does not depend on which System UI
   * view holds it.
   */
  async saysNotRecognized(): Promise<boolean> {
    return this.driver
      .$('android=new UiSelector().packageName("com.android.systemui").textMatches("(?i).*not recognized.*")')
      .isDisplayed();
  }

  async cancel(): Promise<void> {
    await this.byResourceId('com.android.systemui:id/button_negative').click();
  }
}

export function systemScreens(driver: Browser) {
  return {
    fingerprintSetup: new FingerprintSetup(driver),
    biometricPrompt: new BiometricPrompt(driver),
    notifications: new NotificationShade(driver),
  };
}

export type SystemScreens = ReturnType<typeof systemScreens>;
