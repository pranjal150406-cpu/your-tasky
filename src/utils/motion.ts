/**
 * The phone's or computer's "reduce motion" setting is on: things then change at once, without moving
 * (people who get dizzy from moving things on screens turn it on).
 */
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How things glide to a new place: quick at first, then settling gently. */
export const GLIDE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
