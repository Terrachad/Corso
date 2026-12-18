// A soft dip to dark and back over the whole page, with something done while it is dark: the car you drive set back
// on the street after it was lost (src/sim/handling.ts HandDrive.lost). It owns its element and its styles, so it
// needs nothing from the page's markup or sheets.

export class Veil {
  private el: HTMLDivElement | null = null;
  private busy = false;

  /** Fades to dark (`inMs`), runs `atDark`, and fades back (`outMs`); a dip already under way is left to finish. */
  dip(atDark: () => void, inMs = 280, outMs = 520) {
    if (this.busy) return;
    this.busy = true;
    const el = (this.el ??= this.make());
    el.style.transition = `opacity ${inMs}ms ease-in`;
    el.style.opacity = '1';
    window.setTimeout(() => {
      try { atDark(); } catch (e) { console.error(e); }
      el.style.transition = `opacity ${outMs}ms ease-out`;
      el.style.opacity = '0';
      window.setTimeout(() => { this.busy = false; }, outMs);
    }, inMs);
  }

  private make() {
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;inset:0;background:#0d0b09;opacity:0;pointer-events:none;z-index:2147483000;';
    document.body.appendChild(el);
    return el;
  }
}
