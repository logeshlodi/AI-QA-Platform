import type { Browser } from 'webdriverio';

/**
 * What the device's network really does, read from Android itself (the server's `adb_shell`
 * feature). Appium's `mobile: getConnectivity` reads the saved settings instead: in airplane mode it
 * still says Wi-Fi and data are on (Android keeps `wifi_on` as 3, "on, but airplane mode"), while
 * the radios are off and nothing can be reached.
 */

async function shell(driver: Browser, command: string, args: string[]): Promise<string> {
  return String(
    await driver
      .execute('mobile: shell', { command, args, timeout: 20_000 })
      .catch((error: unknown) => (error instanceof Error ? error.message : String(error))),
  );
}

/**
 * Whether Android has a network to send traffic through (`dumpsys connectivity`: "Active default
 * network: 104", or "none" in airplane mode). Asked of Android rather than with a ping: cloud CI
 * runners (GitHub's among them) drop ping packets, so a ping says nothing there.
 */
export async function isOnline(driver: Browser): Promise<boolean> {
  const state = await shell(driver, 'dumpsys', ['connectivity']);
  const active = /Active default network:\s*(\S+)/.exec(state)?.[1];
  return active !== undefined && active !== 'none';
}

/** Whether the Wi-Fi radio is on (`cmd wifi status`), whatever the settings say. */
export async function wifiRadioOn(driver: Browser): Promise<boolean> {
  return /Wifi is enabled/.test(await shell(driver, 'cmd', ['wifi', 'status']));
}
