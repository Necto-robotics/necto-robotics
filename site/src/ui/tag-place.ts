const widths = new WeakMap<HTMLElement, number>();

/** Places a label beside its anchor at (x, y) on a stage w wide. It takes the
 * preferred side unless that runs off the screen, and never leaves the screen:
 * on a phone the anchors sit close to the edges. */
export function placeTag(t: HTMLElement, x: number, y: number, w: number, preferLeft: boolean): void {
  let tw = widths.get(t);
  if (!tw) widths.set(t, (tw = t.offsetWidth));
  const fitsLeft = x - 10 - tw >= 8;
  const fitsRight = x + 10 + tw <= w - 8;
  const roomier = x > w / 2;
  const left = preferLeft ? fitsLeft || (!fitsRight && roomier) : !fitsRight && (fitsLeft || roomier);
  t.dataset.side = left ? "left" : "right";
  const px = Math.max(8, Math.min(w - 8 - tw, left ? x - 10 - tw : x + 10));
  t.style.transform = `translate(${px}px, ${y}px) translate(0, -50%)`;
}
