import { useEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/** What a button does: the browser's own hint, or in the small menu the one beside it (below), which comes at once. */
export const hint = (text: string, small?: boolean) => (small ? { 'data-tip': text } : { title: text });

/**
 * The small menu has only icons (picked by the user 27 Dec 2026): the name of the one the mouse or the keyboard is on
 * shows beside it. Each button and link in the menu has its name in `data-tip`. It's put in <body>: the menu is a layer
 * under the chat page, so in there the name would be behind it.
 */
export default function MenuTip({ menu }: { menu: RefObject<HTMLElement | null> }) {
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null);

  useEffect(() => {
    const el = menu.current!;
    const itemOf = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-tip]');
    // What you just pressed (at first, the tick that made the menu small) shows no name until the mouse has left it.
    let pressed = el.querySelector<HTMLElement>('[data-tip]:hover');
    const hide = () => setTip(null);
    const show = (e: Event) => {
      const on = itemOf(e);
      if (on !== pressed) pressed = null;
      const byMouse = e instanceof PointerEvent;
      // (a finger doesn't rest on anything, and the keyboard's place only counts when you're using the keyboard)
      if (!on || pressed || (byMouse ? e.pointerType === 'touch' : !on.matches(':focus-visible'))) return hide();
      const box = on.getBoundingClientRect();
      setTip({ text: on.dataset.tip!, top: box.top + box.height / 2 });
    };
    const press = (e: Event) => {
      pressed = itemOf(e);
      hide();
    };
    const leave = () => {
      pressed = null;
      hide();
    };
    el.addEventListener('pointerover', show);
    el.addEventListener('focusin', show);
    el.addEventListener('click', press);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('focusout', hide);
    el.addEventListener('scroll', hide, true); // (many teams: the menu scrolls under the mouse)
    return () => {
      el.removeEventListener('pointerover', show);
      el.removeEventListener('focusin', show);
      el.removeEventListener('click', press);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('focusout', hide);
      el.removeEventListener('scroll', hide, true);
    };
  }, [menu]);

  if (!tip) return null;
  return createPortal(
    <span className="menu-tip" style={{ top: tip.top }} aria-hidden="true">
      {tip.text}
    </span>,
    document.body,
  );
}
