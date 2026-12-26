import { ChevronDown, ChevronUp } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';

interface Props {
  title: string;
  description: string;
  /** How many lines of the details show on the card. */
  lines: 1 | 2 | 3;
  /** "Show more" opens this (a team task's window). Without it, the rest opens on the card itself. */
  onMore?: () => void;
}

/**
 * A task's name and details on its card. Too long for it, they end in "…" with "Show more" under them (asked by the
 * user 26 Dec 2026); when all of it fits, there's no button. It's measured, not counted in words: the same words take
 * more lines on a phone.
 */
export default function TaskText({ title, description, lines, onMore }: Props) {
  const name = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (open) return; // all of it shows: nothing to measure, and "Show less" stays
    const measure = () => setCut([name.current, text.current].some((el) => el !== null && el.scrollHeight > el.clientHeight + 1));
    measure();
    const watch = new ResizeObserver(measure);
    if (name.current) watch.observe(name.current);
    if (text.current) watch.observe(text.current);
    return () => watch.disconnect();
  }, [title, description, lines, open]);

  return (
    <>
      <div ref={name} className={`task-name ${open ? 'open' : ''}`}>
        <span className="task-title">{title}</span>
      </div>
      {description && (
        <p ref={text} className={`task-desc lines-${lines} ${open ? 'open' : ''}`}>
          {description}
        </p>
      )}
      {cut && (
        <button
          type="button"
          className="link-btn task-more"
          // The card is a button too (it opens the chat, or the edit window): this press isn't for it.
          onClick={(e) => {
            e.stopPropagation();
            if (onMore) onMore();
            else setOpen(!open);
          }}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.stopPropagation()} // (Esc still closes what it opened)
          aria-expanded={onMore ? undefined : open}
          aria-haspopup={onMore ? 'dialog' : undefined}
        >
          {open ? 'Show less' : 'Show more'}
          {!onMore && (open ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
        </button>
      )}
    </>
  );
}
