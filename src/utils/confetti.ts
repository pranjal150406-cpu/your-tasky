import { reducedMotion } from './motion';

/** The app's own colours (they follow the theme: light, dark, Team mode). */
const COLOURS = ['var(--accent)', 'var(--red)', 'var(--amber)', 'var(--green)', 'var(--teal)', 'color-mix(in srgb, var(--accent) 50%, #fff)'];
const PIECES = 36;

/**
 * A small burst of confetti from a point on the screen (x, y), for finishing the last task due today (asked by the
 * user 24 Dec 2026). The pieces fly up and out, then fall and fade; after about 1.6 s they're removed. They can't
 * be clicked or read out. With "reduce motion" on: none.
 */
export function confetti(x: number, y: number) {
  if (reducedMotion()) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  const flights: Promise<unknown>[] = [];
  for (let i = 0; i < PIECES; i++) {
    const piece = document.createElement('i');
    piece.style.left = `${x}px`;
    piece.style.top = `${y}px`;
    piece.style.background = COLOURS[i % COLOURS.length];
    layer.appendChild(piece);
    // Spread over the upper half (from up-left to up-right), each at its own speed and spin; the same every time.
    const angle = ((-165 + ((i * 137.5) % 150)) * Math.PI) / 180;
    const speed = 120 + ((i * 53) % 110);
    const dx = Math.cos(angle) * speed;
    const dy = Math.sin(angle) * speed;
    const spin = (i % 2 ? 1 : -1) * (360 + i * 25);
    const flight = piece.animate(
      [
        { transform: 'translate(-50%, -50%) rotate(0deg)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(calc(-50% + ${dx * 1.3}px), calc(-50% + ${dy + 260}px)) rotate(${spin}deg)`, opacity: 0 },
      ],
      { duration: 1250 + (i % 5) * 70, delay: 180, easing: 'cubic-bezier(0.15, 0.7, 0.4, 1)', fill: 'both' },
    );
    flights.push(flight.finished);
  }
  void Promise.allSettled(flights).then(() => layer.remove());
}
