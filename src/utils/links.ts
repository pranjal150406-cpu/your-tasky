/** The links written in a text, in order, each once: what to show, and the address to open. */
export function linksIn(text: string): { label: string; href: string }[] {
  const found = new Map<string, { label: string; href: string }>();
  // https://…, www.…, or a bare address with a well-known ending (example.com/page).
  const pattern = /(?:https?:\/\/|www\.)[^\s<>"“”]+|(?:[a-z0-9-]+\.)+(?:com|org|net|io|app|dev|edu|gov)\b(?:\/[^\s<>"“”]*)?/gi;
  for (const m of text.matchAll(pattern)) {
    const before = text[(m.index ?? 0) - 1] ?? '';
    if (/[\w@./-]/.test(before)) continue; // part of an email address or of another word
    const label = m[0].replace(/[.,;:!?'’)\]}]+$/, ''); // the sentence's own full stop isn't part of it
    const after = text[(m.index ?? 0) + m[0].length] ?? '';
    if (after === '@') continue; // first.last.com@…
    try {
      const url = new URL(/^https?:/i.test(label) ? label : `https://${label}`);
      if (url.hostname.includes('.') && !found.has(url.href)) found.set(url.href, { label: label.replace(/^https?:\/\//i, ''), href: url.href });
    } catch {
      // Not an address after all.
    }
  }
  return [...found.values()];
}
