import { useEffect, useMemo, useRef, useState } from 'react';
import { keepSending, onMessageSent, onWaitingMessages, waitingMessages, type WaitingMessage } from '../services/waitingMessages';
import type { ChatLast } from '../types';

/** What a chat's row says about the newest message you wrote in it, while the lists don't have that one yet. */
export interface NotInList extends ChatLast {
  /** Still to be sent, not taken by the server, or just sent. */
  state: 'waits' | 'failed' | 'sent';
}

/**
 * What you wrote in your chats that had to wait for the internet, for the page: it's sent from here
 * (services/waitingMessages.ts), whichever page is open. (A message that goes at once, as they do with internet, is only
 * its chat's business: then nothing here changes.)
 */
export function useWaitingMessages(userId: string) {
  const [held, setHeld] = useState(() => waitingMessages(userId).filter((m) => m.held || m.failed));
  const [justSent, setJustSent] = useState<ReadonlyMap<string, NotInList>>(() => new Map());
  /** What was just sent, after having waited: how many messages (a new `n` each time). */
  const [sent, setSent] = useState<{ count: number; n: number } | null>(null);
  /** One that waited, and that the server then didn't take. */
  const [refused, setRefused] = useState<{ message: WaitingMessage; n: number } | null>(null);
  const count = useRef(0);
  useEffect(() => {
    const told = new Set(waitingMessages(userId).filter((m) => m.failed).map((m) => m.key));
    const look = () => {
      const now = waitingMessages(userId).filter((m) => m.held || m.failed);
      setHeld((prev) => (JSON.stringify(prev) === JSON.stringify(now) ? prev : now));
      for (const message of now) {
        if (!message.failed) told.delete(message.key); // ("Try again")
        else if (!told.has(message.key)) {
          told.add(message.key);
          if (message.held) setRefused((r) => ({ message, n: (r?.n ?? 0) + 1 }));
        }
      }
      if (!count.current || now.some((m) => !m.failed)) return;
      const all = count.current;
      count.current = 0;
      setSent((s) => ({ count: all, n: (s?.n ?? 0) + 1 }));
    };
    const stops = [
      onWaitingMessages(userId, look),
      onMessageSent((m, saved) => {
        if (!m.held) return;
        count.current++;
        setJustSent((prev) => new Map(prev).set(`${m.kind} ${m.chat}`, { at: saved.createdAt, body: saved.body, kind: 'text', senderId: userId, senderName: 'You', state: 'sent' }));
      }),
      keepSending(userId),
    ];
    look();
    return () => stops.forEach((stop) => stop());
  }, [userId]);

  /** By chat ("task <id>" or "dm <id>"). */
  const rows = useMemo(() => {
    const all = new Map(justSent);
    // (In the order you wrote them: the last one of each chat stays.)
    for (const m of held) all.set(`${m.kind} ${m.chat}`, { at: m.at, body: m.body, kind: 'text', senderId: userId, senderName: 'You', state: m.failed ? 'failed' : 'waits' });
    return all as ReadonlyMap<string, NotInList>;
  }, [held, justSent, userId]);
  return { rows, waiting: held.filter((m) => !m.failed).length, sent, refused };
}
