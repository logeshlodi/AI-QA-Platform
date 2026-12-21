import type { Browser } from 'webdriverio';

/**
 * Performance readings from Android itself, through Appium (the server's `adb_shell` feature):
 *
 *  - **cold start**: `am start -W -S` stops the app, starts it, and reports TotalTime, the time
 *    from the launch to the first frame of the activity (what Android Vitals calls time to initial
 *    display);
 *  - **memory**: `dumpsys meminfo`'s TOTAL PSS, the app's share of the RAM it uses;
 *  - **CPU**: the app's share of the CPU over a few seconds of use, from `top`.
 *
 * An emulator is slower and noisier than a phone, so the budgets in the specs are wide: they catch
 * a large regression, not a few percent. The numbers go into the report on every run.
 */

export interface StartTiming {
  totalTimeMs: number;
  waitTimeMs?: number;
  launchState?: string;
}

/** `am start -W` output: `LaunchState: COLD`, `TotalTime: 812`, `WaitTime: 830`. */
export function parseAmStart(output: string): StartTiming {
  const total = /TotalTime:\s*(\d+)/.exec(output)?.[1];
  if (!total) throw new Error(`No TotalTime in am start output:\n${output}`);
  const wait = /WaitTime:\s*(\d+)/.exec(output)?.[1];
  return {
    totalTimeMs: Number(total),
    waitTimeMs: wait ? Number(wait) : undefined,
    launchState: /LaunchState:\s*(\w+)/.exec(output)?.[1],
  };
}

/** `dumpsys meminfo <package>`: the `TOTAL PSS:` summary line (Android 10+), else the TOTAL row. */
export function parseMeminfoPssKb(output: string): number {
  const summary = /TOTAL PSS:\s*(\d+)/.exec(output)?.[1];
  if (summary) return Number(summary);
  const row = /^\s*TOTAL\s+(\d+)/m.exec(output)?.[1];
  if (row) return Number(row);
  throw new Error(`No TOTAL PSS in dumpsys meminfo output:\n${output.slice(0, 500)}`);
}

/** `top -b -n 1 -p <pid>`: the %CPU column of the process's row. */
export function parseTopCpu(output: string, pid: number): number {
  const lines = output.split('\n');
  const header = lines.find((l) => /\bPID\b/.test(l) && /%CPU/.test(l));
  if (!header) throw new Error(`No header in top output:\n${output}`);
  // Android's top (toybox) heads two columns as one word, `S[%CPU]`: the state and the CPU share.
  const columns = header
    .trim()
    .split(/\s+/)
    .flatMap((c) => (c === 'S[%CPU]' ? ['S', '%CPU'] : [c]));
  const cpuIndex = columns.findIndex((c) => c.includes('%CPU'));
  const row = lines.find((l) => l.trim().split(/\s+/)[0] === String(pid));
  if (!row) throw new Error(`Process ${pid} is not in top's output`);
  return Number(row.trim().split(/\s+/)[cpuIndex]);
}

export interface FrameStats {
  totalFrames: number;
  jankyFrames: number;
  jankyPercent: number;
  /** 90th percentile frame time in ms: nine frames in ten were drawn at least this fast. */
  p90Ms?: number;
}

/**
 * `dumpsys gfxinfo <package>`: how many frames the app drew since the last reset and how many missed
 * their deadline ("Janky frames: 42 (8.03%)"), the measure Android Vitals uses for smoothness.
 */
export function parseGfxinfo(output: string): FrameStats {
  const total = /Total frames rendered:\s*(\d+)/.exec(output)?.[1];
  const janky = /Janky frames:\s*(\d+)\s*\(([\d.]+)%\)/.exec(output);
  if (!total || !janky) throw new Error(`No frame stats in dumpsys gfxinfo output:\n${output.slice(0, 500)}`);
  const p90 = /90th percentile:\s*(\d+)ms/.exec(output)?.[1];
  return {
    totalFrames: Number(total),
    jankyFrames: Number(janky[1]),
    jankyPercent: Number(janky[2]),
    p90Ms: p90 ? Number(p90) : undefined,
  };
}

/** How much memory grew from the first sample to the last, as a share of the first (0.1 = 10 %). */
export function memoryGrowth(samplesKb: number[]): number {
  if (samplesKb.length < 2) throw new Error('Memory growth needs at least two samples');
  return (samplesKb.at(-1)! - samplesKb[0]!) / samplesKb[0]!;
}

async function shell(driver: Browser, command: string, args: string[]): Promise<string> {
  return String(await driver.execute('mobile: shell', { command, args, timeout: 60_000 }));
}

export async function coldStart(driver: Browser, appPackage: string, activity: string): Promise<StartTiming> {
  return parseAmStart(await shell(driver, 'am', ['start', '-W', '-S', '-n', `${appPackage}/${activity}`]));
}

export async function memoryPssKb(driver: Browser, appPackage: string): Promise<number> {
  return parseMeminfoPssKb(await shell(driver, 'dumpsys', ['meminfo', appPackage]));
}

export async function pidOf(driver: Browser, appPackage: string): Promise<number> {
  const pid = Number((await shell(driver, 'pidof', [appPackage])).trim().split(/\s+/)[0]);
  if (!pid) throw new Error(`${appPackage} is not running`);
  return pid;
}

/**
 * The CPU time a process has used so far, in clock ticks: utime + stime from `/proc/<pid>/stat`
 * (fields 14 and 15). The name field can hold spaces, so the fields are counted after its `)`.
 */
export function parseProcStatTicks(stat: string): number {
  const rest = stat
    .slice(stat.lastIndexOf(')') + 2)
    .trim()
    .split(/\s+/);
  // rest[0] is field 3 (the state), so field n is rest[n - 3].
  const utime = Number(rest[11]);
  const stime = Number(rest[12]);
  if (!Number.isFinite(utime) || !Number.isFinite(stime))
    throw new Error(`Not a /proc/<pid>/stat line: ${stat.slice(0, 200)}`);
  return utime + stime;
}

/**
 * The app's average CPU share while `work` runs, as % of one core (200 = two cores busy): the
 * process's CPU time before and after, over the time it took. Two reads, nothing in between: an
 * earlier version ran `top` in a loop beside the gestures, which slowed them past the test's time
 * limit on the emulator (8 Dec).
 */
export async function cpuWhile(
  driver: Browser,
  appPackage: string,
  work: () => Promise<void>,
): Promise<number> {
  const pid = await pidOf(driver, appPackage);
  const ticks = async () => parseProcStatTicks(await shell(driver, 'cat', [`/proc/${pid}/stat`]));
  const before = await ticks();
  const started = Date.now();
  await work();
  const used = (await ticks()) - before;
  const seconds = (Date.now() - started) / 1000;
  // Android's kernel counts 100 ticks a second (USER_HZ).
  return Math.round((used / 100 / seconds) * 1000) / 10;
}

/** The app's frame stats for `work` alone: the counters are reset first. */
export async function framesWhile(
  driver: Browser,
  appPackage: string,
  work: () => Promise<void>,
): Promise<FrameStats> {
  await shell(driver, 'dumpsys', ['gfxinfo', appPackage, 'reset']);
  await work();
  return parseGfxinfo(await shell(driver, 'dumpsys', ['gfxinfo', appPackage]));
}

/**
 * The app's line in `dumpsys batterystats`' "Estimated power use (mAh)": `UID u0a197: 0.0259 ( cpu=…`.
 * Android names an app's user ID u0a<n> for uid 10000 + n. Undefined when the app used nothing
 * measurable (it then has no line).
 */
export function parseBatteryUse(output: string, uid: number): number | undefined {
  const name = uid >= 10_000 ? `u0a${uid - 10_000}` : String(uid);
  const line = new RegExp(`UID ${name}: ([\\d.]+)`).exec(output)?.[1];
  return line === undefined ? undefined : Number(line);
}

/** The app's Linux user ID (`pm list packages -U`: `package:com.wdiodemoapp uid:10197`). */
export async function appUid(driver: Browser, appPackage: string): Promise<number> {
  const out = await shell(driver, 'pm', ['list', 'packages', '-U', appPackage]);
  // Every character that means something in a pattern is escaped, not just the dots: the name
  // comes from config, and a stray `+` or `(` would otherwise change what is matched.
  const name = appPackage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const uid = new RegExp(`package:${name} uid:(\\d+)`).exec(out)?.[1];
  if (!uid) throw new Error(`${appPackage} is not installed:\n${out}`);
  return Number(uid);
}

/**
 * The app's estimated battery use, in mAh, while `work` runs. Android keeps no battery statistics
 * while charging, and an emulator always is: the battery is reported unplugged for the measurement
 * (`dumpsys battery unplug`) and given back afterwards. The estimate comes from the device's power
 * profile; an emulator's is a model, so the number is for comparing runs, not a phone's real drain.
 */
export async function batteryWhile(
  driver: Browser,
  appPackage: string,
  work: () => Promise<void>,
): Promise<number> {
  const uid = await appUid(driver, appPackage);
  await shell(driver, 'dumpsys', ['battery', 'unplug']);
  try {
    await shell(driver, 'dumpsys', ['batterystats', '--reset']);
    await work();
    return parseBatteryUse(await shell(driver, 'dumpsys', ['batterystats', appPackage]), uid) ?? 0;
  } finally {
    await shell(driver, 'dumpsys', ['battery', 'reset']);
  }
}
