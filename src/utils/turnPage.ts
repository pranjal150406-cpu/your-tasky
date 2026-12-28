import { flushSync } from 'react-dom';
import { GLIDE, reducedMotion } from './motion';

/** The page that's sliding out while the next one slides in (null: none). */
let turning: ViewTransition | null = null;

/** Another swipe while the last page still slides: that one is there at once. True if there was one. */
export function finishTurning(): boolean {
  turning?.skipTransition();
  return turning !== null;
}

/**
 * On to the next page of the app, by hand: the page follows the finger that pushed it away to the left, and the next one
 * comes in right behind it. `pushed`: how far it's been pushed already (px). `update` must change the page straight away.
 * With less motion set on the device it just changes.
 */
export function turnPage(pushed: number, update: () => void): void {
  const page = document.documentElement;
  if (reducedMotion()) return update();
  if (!document.startViewTransition) {
    update();
    document.querySelector('.chat-page, .main')?.animate({ translate: ['40px', '0px'], opacity: [0, 1] }, { duration: 220, easing: GLIDE });
    return;
  }
  page.style.setProperty('--pushed', `${pushed}px`);
  page.classList.add('page-turning');
  const mine = document.startViewTransition(() => flushSync(update));
  turning = mine;
  mine.ready.catch(() => {}); // (skipped by the next swipe)
  void mine.finished.finally(() => {
    if (turning !== mine) return; // the next one is on its way, and tidies up after itself
    turning = null;
    page.classList.remove('page-turning');
    page.style.removeProperty('--pushed');
  });
}
