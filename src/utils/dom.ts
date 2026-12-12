// Small browser helpers for the forms.

/** Gives a form box a quick side-to-side shake to point at a mistake (skipped if the user prefers less motion). */
export function shake(el: Element | null | undefined): void {
  if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const target = el.closest('.input-wrap') ?? el; // shake the eye/tick icons along with the box
  target.animate(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-6px)' },
      { transform: 'translateX(6px)' },
      { transform: 'translateX(-4px)' },
      { transform: 'translateX(4px)' },
      { transform: 'translateX(0)' },
    ],
    { duration: 400, easing: 'ease-out' },
  );
}

/** True on devices with a mouse or trackpad, where focusing the first box on load doesn't pop up a keyboard. */
export function hasFinePointer(): boolean {
  return window.matchMedia('(pointer: fine)').matches;
}
