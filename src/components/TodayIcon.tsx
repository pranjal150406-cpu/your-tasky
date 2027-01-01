import { useNow } from '../hooks/useNow';

/**
 * Today in the left bar: a calendar with today's number, a small one of the calendar on top of that page (picked by the
 * user 1 Jan 2027 from three pictures: the sun it had looked like the light and dark button). It's drawn like the lucide
 * icons around it, on a 24 x 24 sheet, and gets the next number at midnight by itself.
 */
export default function TodayIcon({ size }: { size: number }) {
  const day = useNow().getDate();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2v3M16 2v3" />
      <rect x="3" y="4" width="18" height="18" rx="2.5" />
      <path d="M3 7.5v-1A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5v1z" fill="currentColor" />
      {/* (Two digits a little smaller, so they don't touch the edge in fonts with wide ones.) */}
      <text x="12" y={day > 9 ? 18.9 : 19.2} fontSize={day > 9 ? 11 : 12} fontWeight={800} textAnchor="middle" fill="currentColor" stroke="none">
        {day}
      </text>
    </svg>
  );
}
