import { APPS } from '../../src/apps';
import { APP_STATE, expect, onGrid, test } from '../../src/fixtures';

// A user on the previous release gets the update from the store: Android installs the new build over
// the old one and keeps the app's data and the permissions the user granted. The app must open
// after the update, keep what the user decided, and offer what the new release added.

test.describe(
  'Updating from the previous release',
  { tag: ['@mobile', '@android', '@regression', '@team-mobile'] },
  () => {
    // Installing builds needs the pinned files on this machine; the grids take one uploaded app.
    test.skip(onGrid(), 'Installs local builds: emulator and local devices only.');

    test('after the update the app opens, keeps the camera permission, and has the new Data screen', async ({
      app,
      screens,
    }) => {
      // Two installs of a 120 MB app and a permission dialog: about two minutes on the emulator.
      test.slow();
      try {
        await test.step('the previous release, with the camera allowed', async () => {
          await app.installFresh(APPS.demoPrevious);
          expect((await app.packageInfo()).versionName).toBe(APPS.demoPrevious.version);
          await app.activate();
          await screens.home.waitUntilShown(30_000);
          await screens.nav.openFromMenu('permissions');
          await screens.permissions.waitUntilShown();
          await screens.permissions.toggle('camera');
          await screens.permissionDialog.waitUntilShown();
          await screens.permissionDialog.answer('whileUsing');
          await expect.poll(() => screens.permissions.isOn('camera')).toBe(true);
        });
        const before = await app.packageInfo();

        await test.step('the update, installed over it', async () => {
          await app.upgradeTo(APPS.demo);
          const after = await app.packageInfo();
          expect(after.versionName).toBe(APPS.demo.version);
          // Updated, not reinstalled: Android keeps the first install time, so the data was kept too.
          expect(after.firstInstallTime).toBe(before.firstInstallTime);
          expect(after.lastUpdateTime).not.toBe(before.lastUpdateTime);
        });

        await test.step('the updated app', async () => {
          await app.activate();
          await expect.poll(() => app.state()).toBe(APP_STATE.foreground);
          await screens.home.waitUntilShown(30_000);
          await screens.nav.openFromMenu('permissions');
          await screens.permissions.waitUntilShown();
          await expect.poll(() => screens.permissions.isOn('camera')).toBe(true);
          await app.deepLink('wdio://data-management');
          await screens.data.waitUntilShown(30_000);
          await screens.data.save('sqlite', 'saved after the update');
          await expect.poll(() => screens.data.value('sqlite')).toBe('saved after the update');
        });
      } finally {
        // Whatever happened, the next test finds the current release with clean data.
        await app.upgradeTo(APPS.demo).catch(() => app.installFresh(APPS.demo));
        await app.reset();
      }
    });
  },
);
