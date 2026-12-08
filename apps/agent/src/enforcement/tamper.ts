/**
 * Watches the Mac's proxy settings (read every 5 s while restricted mode is in use). The root
 * helper sets them within 15 s of the employee logging in and puts them back within 15 s of a
 * change, so one odd reading is not tampering:
 * - after the settings were right once, two wrong readings in a row are reported;
 * - if they are never right, it is reported once `startupGraceMs` has passed.
 * One report per incident: the next one needs the settings to be right again first.
 */
export class ProxyWatch {
  private armed = false;
  private misses = 0;
  private reported = false;
  private since: number;

  constructor(
    now: number,
    private readonly startupGraceMs = 60_000,
  ) {
    this.since = now;
  }

  /** Start over (watching began, or the employee's account came back to the screen). */
  reset(now: number): void {
    this.armed = false;
    this.misses = 0;
    this.reported = false;
    this.since = now;
  }

  /** One reading. True when a PROXY_CHANGED should be reported now. */
  observe(ok: boolean, now: number): boolean {
    if (ok) {
      this.armed = true;
      this.misses = 0;
      this.reported = false;
      return false;
    }
    this.misses += 1;
    const tampered = this.armed ? this.misses >= 2 : now - this.since >= this.startupGraceMs;
    if (!tampered || this.reported) return false;
    this.reported = true;
    return true;
  }
}
