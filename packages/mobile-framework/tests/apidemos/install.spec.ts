// Installing and removing the ApiDemos app: gone when uninstalled, and working after a reinstall.
import { APP_STATE, expect, test } from '../../src/fixtures';
import { APPS, appPath } from '../../src/apps';
import { mobileConfig } from '../../src/config';

test.describe('Installing and removing the app', { tag: ['@mobile', '@android'] }, () => {
  test('an uninstalled app is gone, and a reinstall brings it back and it starts', async ({
    app,
    api,
    driver,
  }) => {
    const id = APPS.apidemos.appPackage;
    expect(await driver.isAppInstalled(id)).toBe(true);

    await driver.removeApp(id);
    expect(await driver.isAppInstalled(id)).toBe(false);

    await driver.installApp(await appPath(APPS.apidemos, mobileConfig().appsDir));
    expect(await driver.isAppInstalled(id)).toBe(true);
    // Right after a reinstall a start request can be ignored, as it can right after Clear storage
    // (fixtures.ts): on 15 Dec the list never showed after the first start. The app is asked to
    // start again until it is in front; an app that cannot start still fails after 30 seconds.
    await driver.waitUntil(
      async () => {
        await app.activate();
        return (await app.state()) === APP_STATE.foreground;
      },
      { timeout: 30_000, interval: 2_000, timeoutMsg: `${id} did not start after the reinstall` },
    );
    await api.home.waitUntilShown(30_000);
  });
});
