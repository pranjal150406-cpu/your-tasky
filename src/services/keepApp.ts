/**
 * So the app opens with no internet too: puts in the service worker (public/sw.js), which keeps the app's files on this
 * device. Once the page has loaded, so it doesn't get in the way of that; for everyone, also before logging in. Not while
 * developing (`npm run dev`), where the files change all the time.
 * (Pop-ups with the app closed need the same service worker: services/push.ts puts it in when you turn them on.)
 */
export function keepAppOnDevice(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const put = () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined); // (blocked in this browser: then not)
  if (document.readyState === 'complete') put();
  else window.addEventListener('load', put, { once: true });
}
