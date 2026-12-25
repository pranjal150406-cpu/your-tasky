import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackCloses } from '../hooks/useBackCloses';

export interface FilterOption<T extends string> {
  value: T;
  label: string;
  /** A small picture before the label (e.g. the priority's coloured flag). */
  icon?: ReactNode;
}

interface Props<T extends string> {
  /** What it's for, for screen readers and as a tip: "Filter by priority". */
  label: string;
  /** Shown instead of the text where there's little room (phones). */
  icon: ReactNode;
  value: T;
  options: FilterOption<T>[];
  onChange: (value: T) => void;
  /** Something else than usual is picked: the phone's icon is coloured, with a dot. */
  active: boolean;
}

/** Space between the button and its menu, and between the menu and the screen's edges. */
const GAP = 6;
const EDGE = 8;

/**
 * A filter in the toolbar over a task list: a button with the current choice, and a frosted-glass menu that blurs
 * what's under it (picked by the user 25 Dec 2026, "Menu 1"). The browser's own <select> menu can't look like that.
 *
 * It works like a <select>: ↑ ↓ Home End move, Enter or Space picks, a letter jumps to the option starting with it,
 * and Esc, Tab, Back or a press outside closes it. The keyboard focus stays on the button; `aria-activedescendant`
 * tells screen readers which option you're on. The menu is put in <body>, so no box on the page can cut it off.
 */
export default function FilterMenu<T extends string>({ label, icon, value, options, onChange, active }: Props<T>) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [place, setPlace] = useState<CSSProperties>({});
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const picked = Math.max(0, options.findIndex((o) => o.value === value));

  useBackCloses(`filter${id}`, open, () => {
    setOpen(false);
    return true;
  });

  const show = () => {
    setAt(picked);
    setOpen(true);
    button.current?.focus(); // (Safari doesn't focus a button you press)
  };
  const pick = (i: number) => {
    setOpen(false);
    const option = options[i];
    if (option && option.value !== value) onChange(option.value);
  };

  // Under the button, its right edge on the button's; over it when there's more room there. Follows it when the page
  // scrolls or the phone's keyboard goes away.
  useLayoutEffect(() => {
    if (!open) return;
    const put = () => {
      if (!button.current || !menu.current) return;
      const b = button.current.getBoundingClientRect();
      const { offsetWidth: width, scrollHeight: height } = menu.current;
      const below = window.innerHeight - b.bottom - GAP - EDGE;
      const above = b.top - GAP - EDGE;
      const up = height > below && above > below;
      setPlace({
        left: Math.max(EDGE, Math.min(b.right - width, window.innerWidth - width - EDGE)),
        minWidth: b.width,
        maxHeight: Math.max(120, up ? above : below),
        ...(up ? { bottom: window.innerHeight - b.top + GAP } : { top: b.bottom + GAP }),
      });
    };
    put();
    window.addEventListener('resize', put);
    window.addEventListener('scroll', put, true);
    return () => {
      window.removeEventListener('resize', put);
      window.removeEventListener('scroll', put, true);
    };
  }, [open]);

  // A long list (many people): the option you're on stays in sight.
  useEffect(() => {
    if (open) menu.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [open, at]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        show();
      }
      return; // (Enter and Space press the button by themselves)
    }
    const last = options.length - 1;
    if (e.key === 'Tab') return setOpen(false);
    if (e.key === 'ArrowDown') setAt(Math.min(last, at + 1));
    else if (e.key === 'ArrowUp') setAt(Math.max(0, at - 1));
    else if (e.key === 'Home') setAt(0);
    else if (e.key === 'End') setAt(last);
    else if (e.key === 'Enter' || e.key === ' ') pick(at);
    else if (e.key === 'Escape') {
      e.stopPropagation(); // only the menu closes, nothing under it
      setOpen(false);
    } else if (e.key.length === 1) {
      // The next option starting with this letter, going round.
      const letter = e.key.toLowerCase();
      const next = options.map((_, i) => (at + 1 + i) % options.length).find((i) => options[i].label.toLowerCase().startsWith(letter));
      if (next !== undefined) setAt(next);
    } else return;
    e.preventDefault();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        role="combobox"
        className={`filter ${active ? 'active' : ''} ${open ? 'open' : ''}`}
        title={label}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}menu` : undefined}
        aria-activedescendant={open ? `${id}${at}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
      >
        <span className="filter-icon" aria-hidden="true">{icon}</span>
        {/* Every label is there, only the picked one shows: so the button is as wide as the longest, and stays so. */}
        <span className="filter-text">
          {options.map((o, i) => <span key={o.value} aria-hidden={i !== picked}>{o.label}</span>)}
        </span>
        <ChevronDown size={15} className="filter-arrow" aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          // The clear sheet behind the menu takes a press outside, so it only closes the menu (and opens no card).
          // preventDefault on mousedown: the focus stays on the button.
          <div className="filter-sheet" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)}>
            <div ref={menu} id={`${id}menu`} className="filter-menu" role="listbox" aria-label={label} style={place} onClick={(e) => e.stopPropagation()}>
              {options.map((o, i) => (
                <div
                  key={o.value}
                  id={`${id}${i}`}
                  role="option"
                  aria-selected={i === picked}
                  className={`filter-option ${i === picked ? 'picked' : ''} ${i === at ? 'at' : ''}`}
                  onMouseMove={() => i !== at && setAt(i)}
                  onClick={() => pick(i)}
                >
                  {o.icon}
                  <span className="filter-option-label">{o.label}</span>
                  {i === picked && <Check size={15} aria-hidden="true" />}
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
