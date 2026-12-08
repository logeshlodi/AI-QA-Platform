import type { Browser } from 'webdriverio';
import { describe, expect, it } from 'vitest';
import { Screen } from '../../src/screens/screen';

// A screen object built on a stand-in driver that returns the selector it was asked for, so the
// test reads which lookup each platform gets without a device.
class Probe extends Screen {
  protected readonly marker = 'probe';
  text = (t: string) => this.byText(t);
  containing = (t: string) => this.byTextContaining(t);
  resource = (id: string) => this.byResourceId(id);
  id = (id: string) => this.byId(id);
}

const probe = (isIOS: boolean) =>
  new Probe({ isIOS, isAndroid: !isIOS, $: (selector: string) => selector } as unknown as Browser);

describe('one screen object for Android and iOS', () => {
  it('finds by accessibility ID the same way on both', () => {
    expect(probe(false).id('input-email')).toBe('~input-email');
    expect(probe(true).id('input-email')).toBe('~input-email');
  });

  it('finds text through UiSelector on Android and a predicate on iOS', () => {
    expect(probe(false).text('Success')).toBe('android=new UiSelector().text("Success")');
    expect(probe(true).text('Success')).toBe(
      '-ios predicate string:label == "Success" OR value == "Success"',
    );
    expect(probe(true).containing('logged')).toBe(
      '-ios predicate string:label CONTAINS "logged" OR value CONTAINS "logged"',
    );
  });

  it('refuses an Android resource ID on iOS, naming the screen', () => {
    expect(() => probe(true).resource('android:id/button1')).toThrow(
      /Probe: "android:id\/button1" is an Android resource ID/,
    );
    expect(probe(false).resource('android:id/button1')).toContain('resourceId("android:id/button1")');
  });
});
