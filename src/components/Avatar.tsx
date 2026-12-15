/** "Pranjal Prasad" → "PP". */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/** A round badge with someone's initials on the brand gradient. */
export default function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  return (
    <span className={`avatar ${size === 'lg' ? 'avatar-lg' : ''}`} aria-hidden="true">
      {initials(name) || '?'}
    </span>
  );
}
