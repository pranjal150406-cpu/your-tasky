/**
 * The phone's or computer's "reduce motion" setting is on: things then change at once, without moving
 * (people who get dizzy from moving things on screens turn it on).
 */
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
