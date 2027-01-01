import {
  ArrowDown,
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronRight,
  Clock,
  CloudOff,
  Copy,
  Ellipsis,
  EyeOff,
  Files,
  MessageCircle,
  Paperclip,
  Pencil,
  RotateCw,
  SendHorizontal,
  SmilePlus,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  Fragment,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router-dom';
import ConfirmWindow from './ConfirmWindow';
import { DELETE_CHAT_STEP, FILES_STEP, useBackCloses } from '../hooks/useBackCloses';
import { useInternet } from '../hooks/useInternet';
import { useLeaving } from '../hooks/useLeaving';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { chatHeight, scrollToEnd, useMessageMotion } from '../hooks/useMessageMotion';
import { useScrollLock } from '../hooks/useScrollLock';
import { useSlow, useSteady } from '../hooks/useShapes';
import type { ChatState } from '../hooks/useTaskChat';
import { loadDraft, saveDraft } from '../services/drafts';
import { cancelUpload, retryUpload, type Upload } from '../services/fileUploads';
import { loadFilesSeen, saveFilesSeen } from '../services/filesSeen';
import { fetchSoon } from '../services/pictures';
import { CHAT_MAX } from '../services/taskChat';
import type { ChatFile, ChatLine, User } from '../types';
import { canEditLine, REACTION_NAMES, REACTIONS, reactedWith, reactorsText } from '../utils/chat';
import { startOfDay } from '../utils/dates';
import { FILE_ACCEPT, FILE_TYPES_TEXT, formatSize, nameForPasted, previewOf } from '../utils/files';
import Avatar from './Avatar';
import { FileIcon, useFileOpener } from './FileViewer';
import { MessagesSkeleton, SHAPES_GO_MS } from './Skeletons';
import { percentOf, useFileDrop } from './TaskFiles';
import ThemeToggle from './ThemeToggle';

/** Messages from the same person this close together share one name label. */
const GROUP_GAP_MS = 5 * 60 * 1000;
/** The counter shows once a message gets this long. */
const COUNTER_FROM = CHAT_MAX - 200;
/** Phones: press and hold a message this long for its menu. */
const HOLD_MS = 450;
/** Opened at the "new messages" line: a little of what came before shows over it. */
const NEW_LINE_ROOM_PX = 60;
/** A message is at least this high, with the space over it, and the chat this much less high than the window (its header, and the box to write in). */
const LINE_PX = 37;
const AROUND_PX = 120;
/** Scrolled this near the top: the earlier messages load by themselves. */
const OLDER_NEAR_PX = 240;
/** How long "Copied" stays. */
const SAID_MS = 2000;
const SAID_LONG_MS = 3500;
/** How long the Files panel takes to slide out: `.chat-files-panel` in styles.css (0.28s), and a moment to be sure. */
const FILES_SLIDE_MS = 300;

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** A message's time, pointed at: when it was sent, and changed. */
const timeTitle = (m: ChatLine) =>
  `${new Date(m.createdAt).toLocaleString()}${m.editedAt ? ` · edited ${timeOf(m.editedAt)}` : ''}`;

/** A menu (or the emoji bar): the arrow keys, Home and End move between its buttons; Tab leaves it. */
function menuKeys(e: ReactKeyboardEvent<HTMLElement>, close: () => void) {
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  const step = ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 } as Record<string, number>)[e.key];
  if (step) {
    e.preventDefault();
    items[(at + step + items.length) % items.length]?.focus();
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
  } else if (e.key === 'Tab') {
    close();
  }
}

/** "Today", "Yesterday", "Monday" (this past week), else "15 Dec" (and the year if it isn't this year). */
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay().getTime() - startOfDay(d).getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** The text of a message, with web links you can press. */
function withLinks(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/** Task chats: the headings over older conversations (with whoever did the task before). */
export interface ChatThreads<M> {
  show: boolean;
  /** Which conversation a message is in. */
  of: (m: M) => string;
  label: (m: M) => string;
  /** The person doing the task now can't see this one (the owner's chat marks it). */
  hidden: (m: M) => boolean;
}

interface Props<M extends ChatLine> {
  chat: ChatState<M>;
  user: User;
  /** Which chat this is, for what you were typing: the task's id, or dmTarget(chat id). */
  draftKey: string;
  /** How many messages you haven't read (as the chat opens: it's read from then on). */
  unread: number;
  /** Your files on their way to this chat (or that failed). */
  uploads: Upload[];
  /** Who's on the other side. */
  otherName: string;
  online: boolean;
  /** Under their name, after "Online · ": the task's name, or the teams you share. */
  sub: ReactNode;
  /** Task chats: a line under the header, with the task's status and its next step. */
  bar?: ReactNode;
  /** The Files button in the header and its panel. */
  files: { count: number; label: string; title: string; panel: (close: () => void) => ReactNode };
  /** Why you can't write here (then the box to write in is replaced by this). */
  closedNote: string;
  canAttach: boolean;
  onAttach: (files: File[]) => void;
  /** A task's chat: files show as one button for those sent together, which opens Files (else: a card for each). */
  filesAsButton?: boolean;
  /** Whose files you may delete from the chat (with filesAsButton), and how: from Storage and Files, for everyone. */
  canDeleteFile?: (m: M) => boolean;
  onDeleteFile?: (file: { id: string; path: string }) => Promise<void>;
  /** The ← in the header (phones, and windows too narrow for the list), or Esc. */
  onClose: () => void;
  backLabel: string;
  /** What an empty chat says under "No messages yet." */
  emptyText: string;
  threads?: ChatThreads<M>;
  /**
   * Deletes messages, just for you or for everyone (offered when each is your own, or a file you may delete). In a personal
   * chat at once, with Undo (useChatDeletes); in a task's chat it takes a moment, and throws with the reason if it can't.
   */
  onDeleteMessages: (list: M[], forEveryone: boolean) => Promise<void> | void;
  /** Personal chats: the 🗑 in the header. It asks first (`text`: what goes, and who keeps it), then `go` deletes the whole chat for you. */
  deleteChat?: { text: string; go: () => void };
  /** Something that went wrong outside the messages (deleting the chat): shown under them. */
  notice?: string;
}

/**
 * A chat on the chat page: a task's chat (TaskChat.tsx) or a personal one (DmChat.tsx). The header (who, Files),
 * the messages with day lines, your messages and files on their way, and the box to write in.
 */
export default function ChatView<M extends ChatLine>({
  chat,
  user,
  draftKey,
  unread,
  uploads,
  otherName,
  online,
  sub,
  bar,
  files,
  closedNote,
  canAttach,
  onAttach,
  filesAsButton = false,
  canDeleteFile,
  onDeleteFile,
  onClose,
  backLabel,
  emptyText,
  threads,
  onDeleteMessages,
  deleteChat,
  notice,
}: Props<M>) {
  useScrollLock(); // the page under the chat doesn't scroll
  const { pending, loadingOlder, more, error, loadOlder, send, retry, discard } = chat;
  // Without internet you can read the chat and write in it (that waits: services/waitingMessages.ts). What does need internet
  // says so instead.
  const offline = !useInternet();
  const needsInternet = (what: string) => {
    if (offline) say(`You’re offline. ${what} needs internet.`, SAID_LONG_MS);
    return offline;
  };
  const attach = (list: File[]) => needsInternet('Sending a file') || onAttach(list);
  const loading = !useSteady(chat.loading ? null : true); // (the messages' shapes don't go after a blink)
  // A chat you know is there at once. If something newer in it takes more than a second to come, its header says so.
  const updating = useSlow(!loading && !chat.upToDate && !error && !offline);
  // A file that was deleted leaves nothing behind (asked by the user 26 Dec 2026).
  const messages = useMemo(() => chat.messages.filter((m) => !m.file || (m.file.id && m.file.path)), [chat.messages]);
  const opener = useFileOpener();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => loadDraft(user.id, draftKey));
  const [newBelow, setNewBelow] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false); // the Files panel
  const filesPanel = useLeaving(filesOpen, FILES_SLIDE_MS); // (closed, it slides out of the chat first)
  // Where the chat fills the screen (phones), Back and the ← close the Files panel first, not the chat. Next to the
  // list of chats (no ← there), the panel is only at the side, so Back does what it did.
  const backRef = useRef<HTMLButtonElement>(null);
  const [filesStep, setFilesStep] = useState(false);
  // "Delete" beside a files button asks first, in a window: which files, and who sent them.
  const [deletingFiles, setDeletingFiles] = useState<{ files: { id: string; path: string; name: string }[]; from: string } | null>(null);
  const closeDeleting = useRef<(() => boolean) | null>(null);
  useBackCloses('deleteFiles', deletingFiles !== null, () => {
    if (closeDeleting.current) return closeDeleting.current();
    setDeletingFiles(null);
    return true;
  });
  async function deleteFiles() {
    for (const f of deletingFiles?.files ?? []) {
      await onDeleteFile!(f); // (one that's gone already is fine: trying again after a failure starts over)
      chat.filesGone([f.id]);
    }
  }
  // Selecting messages to delete, like WhatsApp (asked by the user 26 Dec 2026): ⋯ → Select, tick them (theirs too), then
  // Delete asks. The ones ticked, or null: not selecting. Phones: Back stops it.
  const [picking, setPicking] = useState<ReadonlySet<string> | null>(null);
  const [pickStep, setPickStep] = useState(false);
  // Delete asks with three buttons and nothing else: for everyone, for you, or Cancel (asked by the user 28 Dec 2026).
  // About one message (`one`: ⋯ → Delete), "Delete for me" goes on to selecting, with that one ticked, so more can go with
  // it: `forMe`, and the bar's button then deletes them for you without asking again.
  const [asking, setAsking] = useState<{ list: M[]; one: boolean } | null>(null);
  const [forMe, setForMe] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const closeAsking = useRef<(() => boolean) | null>(null);
  const stopPicking = useCallback(() => setPicking(null), []);
  useBackCloses('deleteMessages', asking !== null, () => {
    if (closeAsking.current) return closeAsking.current();
    setAsking(null);
    return true;
  });
  // (After the window's, and only once that one is closed: its step goes first, then this one's comes, or goes.)
  useBackCloses('chatPick', pickStep && (asking ? !asking.one : picking !== null), () => {
    stopPicking();
    return true;
  });
  const picked = picking ? messages.filter((m) => picking.has(m.id)) : []; // (one that's gone meanwhile isn't counted)
  /** Yours, or a file you may delete: it can go for the other person too. */
  const canDeleteForAll = (m: M) => !m.deleted && (m.file && canDeleteFile ? canDeleteFile(m) : m.senderId === user.id);
  /** ⋯ → Delete (about one message), or the bar's Delete (about the ticked ones). */
  function ask(list: M[], one: boolean) {
    setMenu(null);
    if (!needsInternet(one ? 'Deleting a message' : 'Deleting messages')) setAsking({ list, one });
  }
  /** Its red button, or "Delete for me". */
  async function answer(forEveryone: boolean) {
    const { list, one } = asking!;
    if (one && !forEveryone) {
      startPicking(list, true);
      return;
    }
    await onDeleteMessages(list, forEveryone);
    stopPicking();
  }
  /** The bar's "Delete 3 for me". */
  async function deleteForMe() {
    if (deleting || needsInternet('Deleting messages')) return;
    setDeleting(true);
    try {
      await onDeleteMessages(picked, false);
      stopPicking();
    } catch (err) {
      say(err instanceof Error ? err.message : 'They couldn’t be deleted. Try again.', SAID_LONG_MS);
    } finally {
      setDeleting(false);
    }
  }
  const showFiles = (show: boolean) => {
    setFilesStep(Boolean(backRef.current?.offsetParent));
    setFilesOpen(show);
  };
  // The other person's files are new until you've opened Files with them there.
  const [filesSeen, setFilesSeen] = useState(() => (filesAsButton ? loadFilesSeen(user.id, draftKey) : ''));
  const isNewFile = (m: M) => m.senderId !== user.id && m.createdAt > filesSeen;
  const newestFile = messages.reduce((at, m) => (m.file && m.createdAt > at ? m.createdAt : at), '');
  useEffect(() => {
    if (!filesAsButton || !filesOpen || newestFile <= filesSeen) return;
    setFilesSeen(newestFile);
    saveFilesSeen(user.id, draftKey, newestFile);
  }, [filesAsButton, filesOpen, newestFile, filesSeen, user.id, draftKey]);
  useBackCloses(FILES_STEP, filesOpen && filesStep, () => {
    setFilesOpen(false);
    return true;
  });
  // The 🗑 in the header asks first, in a window with a warning sign (asked by the user 28 Dec 2026). You say yes, the window
  // closes, and once its step in the history is gone the chat goes (closing the chat is a step back too).
  const [askingChat, setAskingChat] = useState(false);
  const [chatGoes, setChatGoes] = useState(false);
  const closeAskingChat = useRef<(() => boolean) | null>(null);
  useBackCloses(DELETE_CHAT_STEP, askingChat, () => {
    if (closeAskingChat.current) return closeAskingChat.current();
    setAskingChat(false);
    return true;
  });
  const askedStep = Boolean((useLocation().state as Record<string, unknown> | null)?.[DELETE_CHAT_STEP]);
  useEffect(() => {
    if (!chatGoes || askingChat || askedStep) return;
    setChatGoes(false);
    deleteChat?.go();
  }, [chatGoes, askingChat, askedStep, deleteChat]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const motion = useMessageMotion(); // how messages come in
  const shapes = useLeaving(loading, SHAPES_GO_MS); // where they'll be: they go while the messages slide in
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const atBottom = useRef(true);
  const opened = useRef(false); // the messages (or "No messages yet") have been on screen
  const lastSeen = useRef<string | null>(null); // the last message (or "sending" bubble) on screen
  const newestSeen = useRef(''); // when the newest message so far was sent
  const keepFromBottom = useRef<number | null>(null); // set while older messages load in above
  // "2 new messages": over the first one you hadn't read when the chat opened. It stays while the chat is open (so you
  // can read on from it), until you write something. undefined: the newest messages aren't here yet.
  const [unreadAtOpen] = useState(unread);
  const [newLine, setNewLine] = useState<{ id: string; n: number } | null | undefined>(undefined);
  const newLineRef = useRef<HTMLDivElement>(null);
  const lineShown = useRef(false);
  if (!loading && chat.upToDate && newLine === undefined) {
    const theirs = messages.filter((m) => m.senderId !== user.id && !m.deleted);
    const from = theirs[Math.max(0, theirs.length - unreadAtOpen)];
    setNewLine(unreadAtOpen > 0 && from ? { id: from.id, n: unreadAtOpen } : null);
  }
  // As a chat opens, as many messages as fit on the screen come first, and the rest right after, over them. A slow phone takes
  // a moment to draw them all, and until then the tap would seem to do nothing. The oldest one drawn (null: all of them are).
  const [drawnFrom, setDrawnFrom] = useState<string | null | undefined>(undefined);
  if (!loading && drawnFrom === undefined && (newLine !== undefined || !chat.upToDate)) {
    let i = messages.length;
    for (let room = window.innerHeight - AROUND_PX; i > 0 && room > -LINE_PX; i--) {
      if (!(filesAsButton && messages[i - 1].file && messages[i]?.file)) room -= LINE_PX; // (files sent together are one line)
    }
    // Opened at "2 new messages": that line too, and a little of what's before it.
    if (newLine) i = Math.min(i, messages.findIndex((m) => m.id === newLine.id) - 3);
    setDrawnFrom(i > 0 ? messages[i].id : null);
  }
  const drawn = drawnFrom ? Math.max(0, messages.findIndex((m) => m.id === drawnFrom)) : 0;
  useEffect(() => {
    if (!drawnFrom) return;
    let next = requestAnimationFrame(() => {
      next = requestAnimationFrame(() => {
        const el = bodyRef.current!;
        keepFromBottom.current = chatHeight(el) - el.scrollTop; // (nothing on the screen moves)
        startTransition(() => setDrawnFrom(null));
      });
    });
    return () => cancelAnimationFrame(next);
  }, [drawnFrom]);
  const firstShown = useRef<string | null>(null); // the oldest message on screen
  const touch = useMediaQuery('(hover: none) and (pointer: coarse)');
  const drop = useFileDrop(canAttach, attach);
  // A message's ⋯ menu (or its emoji bar, kind 'react'): which message, and where it opens (up: the menu above the
  // message when there isn't room under it; the emoji bar above it when there's room there).
  const [menu, setMenu] = useState<{ id: string; kind: 'menu' | 'react'; up: boolean } | null>(null);
  const menuFrom = useRef<HTMLElement | null>(null); // the button it was opened with: the cursor goes back to it on Esc
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const held = useRef(false); // a press-and-hold just opened the menu: the tap it ends with does nothing else
  // Changing one of your messages: which one (its text is in the box meanwhile), and what you were writing before.
  const [editing, setEditing] = useState<{ id: string; original: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const stash = useRef('');
  const writable = !closedNote;
  // A word that goes by itself, over the message box: "Copied".
  const [said, setSaid] = useState<{ text: string; n: number; ms: number } | null>(null);
  const say = (text: string, ms = SAID_MS) => setSaid((prev) => ({ text, n: (prev?.n ?? 0) + 1, ms }));
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), said.ms);
    return () => clearTimeout(t);
  }, [said]);

  /** Back from changing a message: what you were writing before is in the box again. */
  const stopEdit = useCallback(() => {
    setEditing(null);
    setDraft(stash.current);
    stash.current = '';
    setEditError('');
  }, []);

  /** ⋯ → Select, or "Delete for me": ticks on the messages (this one's on), and a bar with Delete in place of the message box. */
  function startPicking(list: M[], onlyForMe = false) {
    setMenu(null);
    setForMe(onlyForMe);
    if (editing) stopEdit();
    setFilesOpen(false);
    setPickStep(Boolean(backRef.current?.offsetParent));
    setPicking(new Set(list.map((m) => m.id)));
  }
  const togglePicked = (list: M[]) =>
    setPicking((prev) => {
      const next = new Set(prev);
      const on = list.every((m) => next.has(m.id));
      list.forEach((m) => (on ? next.delete(m.id) : next.add(m.id)));
      return next;
    });
  // The message box and the bar aren't the same height: at the bottom, stay there.
  const isPicking = picking !== null;
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el && atBottom.current) scrollToEnd(el);
  }, [isPicking]);

  // Esc: closes a message's menu, else stops changing a message, else stops selecting, else closes the Files panel, else the chat.
  // A window opened over the chat closes first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.modal-overlay')) return;
      if (menu) {
        setMenu(null);
        menuFrom.current?.focus();
      } else if (editing) {
        stopEdit();
        inputRef.current?.focus();
      } else if (isPicking) stopPicking();
      else if (filesOpen) setFilesOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, filesOpen, menu, editing, stopEdit, isPicking, stopPicking]);

  // A press anywhere else closes the menu.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest('.chat-menu, .chat-react-bar, .chat-msg-tool')) setMenu(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [menu]);
  // Its message gone (deleted on another device): no menu.
  if (menu && !messages.some((m) => m.id === menu.id)) setMenu(null);
  // The message you're changing was deleted meanwhile, or the chat closed for writing: stop.
  useEffect(() => {
    if (editing && (!writable || !messages.some((m) => m.id === editing.id && !m.deleted))) stopEdit();
  }, [editing, messages, writable, stopEdit]);

  // What you were writing is kept for this chat, also after a refresh (not the text of a message you're changing).
  useEffect(() => {
    if (editing) return;
    saveDraft(user.id, draftKey, draft);
  }, [user.id, draftKey, draft, editing]);

  // The box grows with what you type, up to a few lines (then it scrolls).
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [draft]);

  // Where to scroll when messages change: to the bottom on opening, after you send, or when something new comes
  // while you're already at the bottom; if you've scrolled up to read, a "New message" button shows instead.
  // When older messages load in above, the ones you were reading stay where they were. In a chat you know, which is there at
  // once, the ones that came in since are new ones like any other, with their "2 new messages" line.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || loading) return;
    const opening = !opened.current;
    opened.current = true;
    const uploadWent = motion.replaced(el); // (most often: that file has arrived, and is there in its place)
    const oldest = messages[drawn]?.id ?? null;
    const olderCame = oldest !== firstShown.current;
    firstShown.current = oldest;
    if (keepFromBottom.current !== null && olderCame) {
      el.scrollTop = chatHeight(el) - keepFromBottom.current;
      keepFromBottom.current = null;
      return;
    }
    const last = uploads.length
      ? `u:${uploads[uploads.length - 1].key}`
      : pending.length
        ? `p:${pending[pending.length - 1].key}`
        : (messages[messages.length - 1]?.id ?? null);
    const line = newLineRef.current;
    const lineCame = Boolean(line) && !lineShown.current;
    if (lineCame) lineShown.current = true;
    if (last === lastSeen.current && !uploadWent && !(lineCame && atBottom.current)) return;
    const first = lastSeen.current === null;
    lastSeen.current = last;
    // The last one was deleted (or came back with Undo): that's not a new message.
    const newest = messages[messages.length - 1]?.createdAt ?? '';
    const older = !first && !lineCame && !uploads.length && !pending.length && newest <= newestSeen.current;
    if (newest > newestSeen.current) newestSeen.current = newest;
    if (older) return;
    const lastMine = uploads.length > 0 || pending.length > 0 || messages[messages.length - 1]?.senderId === user.id;
    if (line && lineCame && (first || atBottom.current)) {
      // Opened with new messages: at their line if they don't all fit, else at the bottom.
      scrollToEnd(el);
      const above = line.getBoundingClientRect().top - el.getBoundingClientRect().top;
      if (above < NEW_LINE_ROOM_PX) el.scrollTop += above - NEW_LINE_ROOM_PX;
      atBottom.current = chatHeight(el) - el.scrollTop - el.clientHeight < 80;
      if (first) motion.open(el);
      else motion.add(el);
    } else if (first || atBottom.current || (lastMine && !uploadWent)) {
      scrollToEnd(el);
      atBottom.current = true;
      setNewBelow(false);
      // (The first message in an empty chat comes in like any other new one.)
      if (first && (opening || messages.length > 1)) motion.open(el);
      else motion.add(el);
    } else if (!lastMine) {
      setNewBelow(true);
    }
  }, [messages, drawn, pending, uploads, loading, newLine, user.id, motion]);

  // They're in (or couldn't be loaded): nothing to hold in place any more.
  useEffect(() => {
    if (!loadingOlder) keepFromBottom.current = null;
  }, [loadingOlder]);

  // Their dots showed up (or that something didn't work) while you're at the bottom: keep that in sight.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if ((chat.typing || error) && el && atBottom.current) scrollToEnd(el);
  }, [chat.typing, error]);

  // The chat changed size (the boxes beside it dragged thinner or wider, the window, the box you write in growing): at
  // the newest message, stay there.
  useEffect(() => {
    const el = bodyRef.current!;
    const watch = new ResizeObserver(() => {
      if (atBottom.current) scrollToEnd(el);
      motion.remember(el); // (the messages are in other places now: the next new one moves them from there)
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [motion]);

  // After every change: what's on screen now isn't new the next time.
  useLayoutEffect(() => {
    if (bodyRef.current) motion.remember(bodyRef.current);
  });

  // Computers: the cursor goes straight into the message box. (Not on phones: the keyboard would cover the chat.)
  useEffect(() => {
    if (!touch && !closedNote && !isPicking) inputRef.current?.focus();
  }, [touch, closedNote, isPicking]);

  function onScroll() {
    const el = bodyRef.current!;
    motion.scrolled(el);
    atBottom.current = chatHeight(el) - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current) setNewBelow(false);
    if (keepFromBottom.current !== null) keepFromBottom.current = chatHeight(el) - el.scrollTop; // still scrolling while they load
    // Near the top: the earlier messages come by themselves. (After an error, only with the button.)
    else if (more && !offline && !drawnFrom && !loadingOlder && !error && el.scrollTop < OLDER_NEAR_PX) showOlder();
  }

  function toBottom() {
    const el = bodyRef.current!;
    el.scrollTo({ top: chatHeight(el), behavior: 'smooth' });
    setNewBelow(false);
  }

  /** A picture (or a file) pasted into the box: sent like one picked with 📎. */
  function onPaste(e: ReactClipboardEvent) {
    const pasted = Array.from(e.clipboardData.files);
    // Text copied from Word or Excel comes with a picture of itself: it's the text that's wanted.
    if (!pasted.length || e.clipboardData.types.includes('text/plain')) return;
    e.preventDefault();
    if (editing) say('Finish editing first, then paste the file.');
    else if (!canAttach) say('Files can’t be added here any more.');
    else attach(pasted.map(nameForPasted));
  }

  function submit() {
    if (editing) {
      void saveEdit();
      return;
    }
    if (!draft.trim() || draft.length > CHAT_MAX) return;
    send(draft);
    setNewLine(null);
    setDraft('');
    inputRef.current?.focus();
  }

  /** ⋯ → Edit: the message's text goes into the box (what you were writing comes back after). */
  function startEdit(m: M) {
    setMenu(null);
    if (needsInternet('Editing a message')) return;
    if (!editing) stash.current = draft;
    setEditing({ id: m.id, original: m.body });
    setDraft(m.body);
    setEditError('');
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  /** ✓ (or Enter): saves the new text. The same text: nothing to save. */
  async function saveEdit() {
    if (!editing || saving) return;
    const text = draft.trim();
    if (!text || draft.length > CHAT_MAX) return;
    const m = messages.find((x) => x.id === editing.id);
    if (!m || text === m.body) {
      stopEdit();
      return;
    }
    setSaving(true);
    setEditError('');
    try {
      await chat.edit(m, text);
      stopEdit();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'The message wasn’t changed. Try again.');
    } finally {
      setSaving(false);
    }
  }

  /** What a message offers: reacting (🙂), and the choices in its ⋯ menu (Select and Delete are always there). */
  function toolsOf(m: M) {
    return {
      react: writable && !m.deleted,
      copy: !m.deleted && !m.file,
      edit: writable && canEditLine(m, user.id),
    };
  }

  /** Picks a reaction from the bar (or the menu): yours goes on, or comes off if it was there. */
  function pickReaction(m: M, emoji: string) {
    setMenu(null);
    menuFrom.current?.focus();
    react(m, emoji);
  }
  function react(m: M, emoji: string) {
    if (!needsInternet('A reaction')) void chat.react(m, emoji);
  }

  // A menu or the emoji bar: its first button gets the cursor when it opens (only then: the same function each time).
  const focusFirst = useCallback((el: HTMLElement | null) => {
    el?.scrollIntoView({ block: 'nearest' });
    el?.querySelector('button')?.focus({ preventScroll: true });
  }, []);

  function showOlder() {
    const el = bodyRef.current!;
    keepFromBottom.current = chatHeight(el) - el.scrollTop;
    void loadOlder();
  }

  /**
   * Opens a message's ⋯ menu under it (above it when there isn't room: on phones the menu has the emojis too), or its
   * emoji bar (above it, or under it at the top of the chat).
   */
  function openMenu(id: string, from: HTMLElement, kind: 'menu' | 'react' = 'menu') {
    const box = bodyRef.current?.getBoundingClientRect();
    const at = (from.closest('.chat-msg') ?? from).getBoundingClientRect();
    menuFrom.current = from;
    // (Near the top of a small screen there's no room either way: under it, where the chat can scroll to it.)
    const up =
      kind === 'menu'
        ? Boolean(box && at.bottom + (touch ? 280 : 230) > box.bottom && at.top - box.top > box.bottom - at.bottom) : !box || at.top - box.top > 56;
    setMenu({ id, kind, up });
  }

  /** The 🙂 or ⋯ beside a message: opens (or closes) its emoji bar or menu. */
  function toggleMenu(id: string, from: HTMLElement, kind: 'menu' | 'react') {
    if (menu?.id === id && menu.kind === kind) setMenu(null);
    else openMenu(id, from, kind);
  }

  // Phones: press and hold a message (without moving) for its menu.
  function stopHold() {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  }
  const holdProps = (id: string) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      held.current = false;
      if (e.pointerType !== 'touch' || (e.target as Element).closest('.chat-msg-tool')) return;
      const el = e.currentTarget;
      stopHold();
      hold.current = {
        x: e.clientX,
        y: e.clientY,
        timer: setTimeout(() => {
          hold.current = null;
          held.current = true;
          navigator.vibrate?.(10);
          openMenu(id, el);
        }, HOLD_MS),
      };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 10) stopHold();
    },
    onPointerUp: stopHold,
    onPointerCancel: stopHold,
    onPointerLeave: stopHold,
    onClickCapture: (e: ReactMouseEvent) => {
      if (!held.current) return;
      held.current = false;
      e.preventDefault(); // the hold opened the menu: don't also open the file under the finger
      e.stopPropagation();
    },
    onContextMenu: (e: ReactMouseEvent) => touch && e.preventDefault(),
  });

  async function copy(m: M) {
    setMenu(null);
    try {
      await navigator.clipboard.writeText(m.body);
      say('Copied');
    } catch {
      say('Couldn’t copy. Select the text instead.'); // the browser said no
    }
  }

  /** The six reactions, for a message's emoji bar (or its menu on phones): the ones you used are marked. */
  const reactionButtons = (m: M) =>
    REACTIONS.map((emoji) => {
      const on = reactedWith(m.reactions, emoji, user.id);
      return (
        <button
          key={emoji}
          type="button"
          role="menuitemcheckbox"
          aria-checked={on}
          className={`chat-react-pick ${on ? 'on' : ''}`}
          aria-label={REACTION_NAMES[emoji]}
          title={on ? `${REACTION_NAMES[emoji]} (yours: press to take it off)` : REACTION_NAMES[emoji]}
          onClick={() => pickReaction(m, emoji)}
        >
          {emoji}
        </button>
      );
    });

  // Names over messages only when it isn't clear who wrote them: with just the two of you, the header says who it is.
  // (A task's chat can have messages from someone who did the task, or owned the team, before.)
  const showNames = messages.some((m) => m.senderId !== user.id && m.senderName !== otherName);
  const items: ReactNode[] = [];
  /** How message i follows the one before it: a new day, another person's conversation, or right after their last one. */
  const flowOf = (i: number) => {
    const m = messages[i];
    const prev = messages[i - 1];
    const newDay = !prev || startOfDay(new Date(prev.createdAt)).getTime() !== startOfDay(new Date(m.createdAt)).getTime();
    const newThread = Boolean(threads?.show) && (!prev || threads!.of(prev) !== threads!.of(m));
    const sameRun =
      Boolean(prev) && !newDay && !newThread && newLine?.id !== m.id && prev.senderId === m.senderId &&
      new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_GAP_MS;
    return { newDay, newThread, sameRun };
  };
  // Files sent together share one button (filesAsButton): it goes where the last of them is. One with a reaction is the
  // last of its bunch, so the reaction stays with it.
  let bunch: M[] = [];
  let bunchInRun = false;
  messages.forEach((m, i) => {
    if (i < drawn) return;
    const flow = flowOf(i);
    const mine = m.senderId === user.id;
    const next = messages[i + 1];
    const asButton = filesAsButton && Boolean(m.file) && !m.deleted;
    const moreCome =
      asButton && Boolean(next?.file) && !next.deleted && !m.reactions?.length && flowOf(i + 1).sameRun && isNewFile(next) === isNewFile(m);
    const { newDay, newThread } = flow;
    const lines = (
      <>
        {newDay && (
          <div className="chat-day" role="separator">
            <span>{dayLabel(m.createdAt)}</span>
          </div>
        )}
        {newLine?.id === m.id && (
          <div className="chat-new-line" role="separator" ref={newLineRef}>
            <span>
              {newLine.n} new message{newLine.n === 1 ? '' : 's'}
            </span>
          </div>
        )}
        {newThread && threads && (
          <div className={`chat-thread ${threads.hidden(m) ? 'hidden-from-doer' : ''}`} role="separator">
            {threads.label(m)}
          </div>
        )}
      </>
    );
    if (!bunch.length) bunchInRun = flow.sameRun;
    if (moreCome) {
      if (!bunch.length) items.push(<Fragment key={`lines-${m.id}`}>{lines}</Fragment>);
      bunch.push(m);
      return;
    }
    const together = [...bunch, m];
    bunch = [];
    const sameRun = bunchInRun;
    const tools = toolsOf(m);
    // The bunch's files, if you may delete them.
    const deletable =
      asButton && onDeleteFile && canDeleteFile?.(m) ? together.flatMap(({ file: f }) => (f?.id && f.path ? [{ id: f.id, path: f.path, name: f.name }] : [])) : [];
    const deleteLabel = deletable.length > 1 ? `Delete ${deletable.length} files` : 'Delete file';
    const askDelete = () => {
      setMenu(null);
      if (needsInternet('Deleting a file')) return;
      setDeletingFiles({ files: deletable, from: mine ? '' : m.senderName });
    };
    const time = (
      <span className={`chat-time ${mine && !m.deleted && m.seen ? 'seen' : ''}`} title={timeTitle(m)}>
        {m.editedAt && !m.deleted && <span className="chat-edited">edited</span>}
        <time dateTime={m.createdAt}>{timeOf(m.createdAt)}</time>
        {/* Yours: ✓ sent, a blue ✓✓ once they've read it. */}
        {mine && !m.deleted && <Ticks seen={Boolean(m.seen)} />}
      </span>
    );
    const bubble = (
        <div
          className={`chat-msg ${mine ? 'mine' : 'theirs'} ${sameRun ? 'run' : ''} ${isPicking ? '' : 'has-tools'} ${
            editing?.id === m.id ? 'editing' : ''
          }`}
          inert={isPicking} // (a press anywhere on the line ticks it, not what's in it)
        >
          {!mine && !sameRun && <span className={showNames ? 'chat-name' : 'sr-only'}>{m.senderName}</span>}
          <div
            className={`chat-bubble ${asButton ? 'chat-files-bubble' : m.file ? 'chat-file-bubble' : ''} ${m.deleted ? 'chat-deleted' : ''}`}
            {...(isPicking ? {} : holdProps(m.id))}
          >
            {m.deleted ? (
              <span className="chat-text">
                <Ban size={14} aria-hidden="true" />
                {mine ? 'You deleted this message' : 'This message was deleted'}
              </span>
            ) : asButton ? (
              <FilesButton files={together.map((x) => x.file!)} fresh={isNewFile(m)} time={time} onOpen={() => showFiles(true)} />
            ) : m.file ? (
              <ChatFileCard file={m.file} onOpen={opener.open} />
            ) : (
              <span className="chat-text">{withLinks(m.body)}</span>
            )}
            {!asButton && time}
            {/* Computers: 🙂 and ⋯ beside the message when you point at it (phones: press and hold the message). */}
            {!isPicking && (
              <span className="chat-msg-tools">
                {tools.react && (
                  <button
                    type="button"
                    className="chat-msg-tool chat-msg-react"
                    onClick={(e) => toggleMenu(m.id, e.currentTarget, 'react')}
                    aria-label="React"
                    aria-haspopup="menu"
                    aria-expanded={menu?.id === m.id && menu.kind === 'react'}
                    title="React"
                  >
                    <SmilePlus size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="chat-msg-tool"
                  onClick={(e) => toggleMenu(m.id, e.currentTarget, 'menu')}
                  aria-label="Message options"
                  aria-haspopup="menu"
                  aria-expanded={menu?.id === m.id && menu.kind === 'menu'}
                  title="More"
                >
                  <Ellipsis size={16} />
                </button>
                {deletable.length > 0 && (
                  <button type="button" className="chat-msg-tool danger" onClick={askDelete} aria-label={deleteLabel} title={deleteLabel}>
                    <Trash2 size={15} />
                  </button>
                )}
              </span>
            )}
          </div>
          {/* The reactions under it: press one to add yours (or take it off). */}
          {!m.deleted && m.reactions && m.reactions.length > 0 && (
            <div className="chat-reactions">
              {m.reactions.map((r) => {
                const on = r.users.some((u) => u.id === user.id);
                const said = `${reactorsText(r, user.id)} reacted ${r.emoji}${
                  !tools.react ? '' : on ? ' · press to take yours off' : ' · press to add yours'
                }`;
                return (
                  <button
                    key={r.emoji}
                    type="button"
                    className={`chat-reaction ${on ? 'mine' : ''}`}
                    aria-pressed={on}
                    aria-disabled={!tools.react || undefined}
                    aria-label={`${REACTION_NAMES[r.emoji] ?? r.emoji}, ${r.users.length}: ${said}`}
                    title={said}
                    onClick={() => tools.react && react(m, r.emoji)}
                  >
                    <span aria-hidden="true">{r.emoji}</span>
                    <span className="chat-reaction-count" aria-hidden="true">
                      {r.users.length}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {menu?.id === m.id && menu.kind === 'menu' && (
            <div
              className={`chat-menu ${menu.up ? 'up' : ''}`}
              role="menu"
              aria-label="Message"
              ref={focusFirst}
              onKeyDown={(e) => menuKeys(e, () => setMenu(null))}
            >
              {/* Phones: the emojis are here too (pressing and holding a message opens this menu). */}
              {touch && tools.react && (
                <div className="chat-menu-reactions" role="group" aria-label="React">
                  {reactionButtons(m)}
                </div>
              )}
              {tools.copy && (
                <button type="button" role="menuitem" onClick={() => void copy(m)}>
                  <Copy size={15} /> Copy text
                </button>
              )}
              {tools.edit && (
                <button type="button" role="menuitem" onClick={() => startEdit(m)}>
                  <Pencil size={15} /> Edit
                </button>
              )}
              <button type="button" role="menuitem" onClick={() => startPicking(together)}>
                <CheckSquare size={15} /> Select
              </button>
              {deletable.length > 0 ? (
                <button type="button" role="menuitem" className="danger" onClick={askDelete}>
                  <Trash2 size={15} /> {deleteLabel}
                </button>
              ) : (
                <button type="button" role="menuitem" className="danger" onClick={() => ask(together, true)}>
                  <Trash2 size={15} /> Delete
                </button>
              )}
            </div>
          )}
          {menu?.id === m.id && menu.kind === 'react' && (
            <div
              className={`chat-react-bar ${menu.up ? 'up' : ''}`}
              role="menu"
              aria-label="React"
              ref={focusFirst}
              onKeyDown={(e) => menuKeys(e, () => setMenu(null))}
            >
              {reactionButtons(m)}
            </div>
          )}
        </div>
    );
    items.push(
      <Fragment key={m.id}>
        {together.length === 1 && lines}
        {picking ? (
          <label className="chat-pick">
            <input
              type="checkbox"
              checked={together.every((x) => picking.has(x.id))}
              onChange={() => togglePicked(together)}
              aria-label={`${mine ? 'You' : m.senderName}: ${m.deleted ? 'deleted message' : together.map((x) => x.body).join(', ')}`}
            />
            {bubble}
          </label>
        ) : (
          bubble
        )}
      </Fragment>,
    );
  });

  const tooLong = draft.length > CHAT_MAX;
  // A message on its way sits as close to yours before it as it will once it's saved (or it would hop up then).
  const lastOne = messages[messages.length - 1];
  const afterMine = lastOne?.senderId === user.id && Date.now() - new Date(lastOne.createdAt).getTime() < GROUP_GAP_MS;
  // The day's first one brings its "Today" line at once, not only when it's saved (that would push it down).
  const startsDay = pending.length + uploads.length > 0 && (!lastOne || new Date(lastOne.createdAt).getTime() < startOfDay().getTime());

  return (
    <section className={`chat-pane ${drop.over ? 'drop-over' : ''}`} aria-labelledby="chat-title" {...drop.props}>
      <header className="chat-header">
        {/* Phones (and narrow windows, where the list of chats doesn't fit): the way back. */}
        <button
          ref={backRef}
          type="button"
          className="icon-btn chat-back"
          onClick={isPicking ? stopPicking : filesOpen ? () => setFilesOpen(false) : onClose}
          aria-label={isPicking ? 'Stop selecting' : filesOpen ? 'Back to the chat' : backLabel}
          title={`${isPicking ? 'Stop selecting' : filesOpen ? 'Back to the chat' : backLabel} (Esc)`}
        >
          <ArrowLeft size={20} />
        </button>
        <span className="avatar-wrap">
          <Avatar name={otherName} />
          {online && <span className="online-dot" title="Online" />}
        </span>
        <div className="chat-head-text">
          <h2 id="chat-title">{otherName}</h2>
          <p className="chat-head-sub">
            {updating ? <span className="chat-updating">Updating… · </span> : online && <span className="chat-online">Online · </span>}
            {sub}
          </p>
        </div>
        {/* (Not while you select messages: it isn't for those.) */}
        {deleteChat && !isPicking && (
          <button
            type="button"
            className="icon-btn danger chat-delete-btn"
            onClick={() => needsInternet('Deleting a chat') || setAskingChat(true)}
            aria-label="Delete chat"
            title="Delete this chat (only for you)"
          >
            <Trash2 size={17} />
          </button>
        )}
        <button
          type="button"
          className={`chat-files-btn ${filesOpen ? 'active' : ''}`}
          onClick={() => showFiles(!filesOpen)}
          aria-expanded={filesOpen}
          aria-label={`${files.label}${files.count ? ` (${files.count})` : ''}`}
          title={files.title}
        >
          <Files size={17} />
          <span className="chat-files-label">Files</span>
          {files.count > 0 && <span className="chat-files-count">{files.count}</span>}
        </button>
        <ThemeToggle className="chat-theme" />
      </header>
      {bar}

      {/* Messages and the box to write in; the Files panel opens over them, on the right. */}
      <div
        className={`chat-main ${editing ? 'editing' : ''} ${isPicking ? 'picking' : ''}`}
        // A press on the chat beside the open Files panel closes it (asked by the user 26 Dec 2026): it covers part of
        // the box to write in. Not from a window over the page, nor a files button (that's to open it).
        onPointerDown={(e) => {
          const at = e.target as Element;
          if (filesOpen && e.currentTarget.contains(at) && !at.closest('.chat-files-panel, .chat-files-line, .viewer-overlay')) setFilesOpen(false);
        }}
      >
        {shapes.shown && <MessagesSkeleton going={shapes.leaving} />}
        <div className="chat-body" ref={bodyRef} onScroll={onScroll} aria-live="polite" aria-busy={loading}>
          {!loading && (
            <>
              {more && !drawnFrom && offline && <p className="chat-older-away">Earlier messages come once you’re back online</p>}
              {more && !drawnFrom && !offline && (
                <button type="button" className="btn btn-ghost btn-sm chat-older" onClick={showOlder} disabled={loadingOlder}>
                  {loadingOlder ? <span className="btn-spinner" /> : null}
                  Show earlier messages
                </button>
              )}
              {chat.missing && (
                <div className="chat-empty">
                  <CloudOff size={30} strokeWidth={1.5} />
                  <p>These messages aren’t on this device yet.</p>
                  <p className="muted">
                    They come once you’re back online.{!closedNote && ` You can write to ${firstName(otherName)} already: it’s sent then.`}
                  </p>
                </div>
              )}
              {!messages.length && !more && !pending.length && !uploads.length && !error && !chat.missing && (
                <div className="chat-empty">
                  <MessageCircle size={30} strokeWidth={1.5} />
                  <p>No messages yet.</p>
                  <p className="muted">{emptyText}</p>
                </div>
              )}
              {items}
              {startsDay && (
                <div className="chat-day" role="separator">
                  <span>{dayLabel(new Date().toISOString())}</span>
                </div>
              )}
              {pending.map((p, i) => (
                <div key={p.key} className={`chat-msg mine ${i > 0 || afterMine ? 'run' : ''} ${p.failed ? 'failed' : p.held ? 'held' : 'sending'}`}>
                  <div className="chat-bubble">
                    <span className="chat-text">{p.held ? withLinks(p.body) : p.body}</span>
                    <span className="chat-time" title={p.failed ? 'Not sent' : p.held ? 'Goes as soon as you’re back online' : 'Sending…'}>
                      {p.held && !p.failed && <time dateTime={p.at}>{timeOf(p.at)}</time>}
                      {p.failed ? '!' : <Clock size={11} />}
                    </span>
                  </div>
                  {/* It waits for the internet: you can still take it back (not once it was sent, and only the answer is missing). */}
                  {p.held && !p.failed && !p.tried && offline && (
                    <button type="button" className="chat-held-drop" onClick={() => discard(p.key)} aria-label={`Don’t send “${p.body}”`} title="Don’t send it">
                      <X size={14} />
                    </button>
                  )}
                  {p.failed && (
                    <div className="chat-failed" role="alert">
                      <span>Not sent. {p.failed}</span>
                      <button type="button" className="link-btn" onClick={() => retry(p.key)}>
                        <RotateCw size={12} /> Try again
                      </button>
                      <button type="button" className="link-btn" onClick={() => discard(p.key)}>
                        <Trash2 size={12} /> Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {/* Your files on their way (sent from here), or that failed. */}
              {uploads.map((u) => (
                <div key={u.key} className={`chat-msg mine chat-upload ${u.error ? 'failed' : 'sending'}`}>
                  <div className="chat-bubble chat-file-bubble">
                    <span className="chat-file">
                      <FileIcon mime={null} name={u.name} size={20} />
                      <span className="chat-file-text">
                        <span className="chat-file-name">{u.name}</span>
                        <span className="chat-file-size">{u.error ? formatSize(u.size) : `Uploading · ${percentOf(u)}%`}</span>
                      </span>
                    </span>
                    {!u.error && (
                      <span className="file-progress" role="progressbar" aria-valuenow={percentOf(u)} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${u.name}`}>
                        <span style={{ width: `${percentOf(u)}%` }} />
                      </span>
                    )}
                  </div>
                  {u.error ? (
                    <div className="chat-failed" role="alert">
                      <span>Not added. {u.error}</span>
                      {u.canRetry && (
                        <button type="button" className="link-btn" onClick={() => retryUpload(u.key)}>
                          <RotateCw size={12} /> Try again
                        </button>
                      )}
                      <button type="button" className="link-btn" onClick={() => cancelUpload(u.key)}>
                        <Trash2 size={12} /> Remove
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="link-btn chat-upload-stop" onClick={() => cancelUpload(u.key)} disabled={u.arrived}>
                      Stop
                    </button>
                  )}
                </div>
              ))}
              {/* "typing…": three dots on their side while they write (they go when they stop, or send it). */}
              {chat.typing && writable && (
                <div className="chat-msg theirs chat-typing" role="status">
                  {showNames && (
                    <span className="chat-name" aria-hidden="true">
                      {otherName}
                    </span>
                  )}
                  <div className="chat-bubble chat-typing-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </div>
                  <span className="sr-only">{firstName(otherName)} is typing…</span>
                </div>
              )}
            </>
          )}
          {error && <p className="form-error chat-error">{error}</p>}
          {opener.error && <p className="form-error chat-error">{opener.error}</p>}
          {notice && <p className="form-error chat-error">{notice}</p>}
        </div>
        {drop.over && <div className="drop-hint chat-drop-hint" aria-hidden="true">Drop to send to {firstName(otherName)}</div>}
        {opener.viewer}

        {newBelow && (
          <button type="button" className="chat-new-below" onClick={toBottom}>
            <ArrowDown size={14} /> New message
          </button>
        )}
        <div className={`chat-said-area ${newBelow ? 'higher' : ''}`} role="status">
          {said && (
            <span key={said.n} className="chat-said">
              {said.text}
            </span>
          )}
        </div>

        {picking ? (
          <div className="chat-pick-bar" role="group" aria-label="Selected messages">
            {forMe && <p className="chat-pick-hint">Tick more messages to delete them too</p>}
            <div className="chat-pick-tools">
              <label className="files-select-all">
                <input
                  type="checkbox"
                  autoFocus
                  checked={messages.length > 0 && picked.length === messages.length}
                  ref={(el) => {
                    if (el) el.indeterminate = picked.length > 0 && picked.length < messages.length;
                  }}
                  onChange={() => setPicking(new Set(picked.length === messages.length ? [] : messages.map((m) => m.id)))}
                />
                <span>Select all</span>
              </label>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => (forMe ? void deleteForMe() : ask(picked, false))}
                disabled={!picked.length || deleting}
              >
                {deleting ? <span className="btn-spinner" /> : <Trash2 size={14} />}
                <span>
                  Delete{picked.length ? ` ${picked.length}` : ''}
                  {forMe && ' for me'}
                </span>
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={stopPicking}>
                Cancel
              </button>
            </div>
          </div>
        ) : closedNote ? (
          <p className="chat-closed">{closedNote}</p>
        ) : (
          <>
            {/* Changing one of your messages: which one, and the way out (✕ or Esc). */}
            {editing && (
              <div className="chat-edit">
                <div className="chat-edit-bar">
                  <span className="chat-edit-text">
                    <b>
                      <Pencil size={13} aria-hidden="true" /> Edit message
                    </b>
                    <span className="chat-edit-original">{editing.original}</span>
                  </span>
                  <button
                    type="button"
                    className="icon-btn chat-edit-stop"
                    onClick={() => {
                      stopEdit();
                      inputRef.current?.focus();
                    }}
                    aria-label="Stop editing"
                    title="Stop editing (Esc)"
                  >
                    <X size={16} />
                  </button>
                </div>
                {editError && (
                  <p className="form-error chat-edit-error" role="alert">
                    {editError}
                  </p>
                )}
              </div>
            )}
            <form
              className={`chat-compose ${editing ? 'editing' : ''}`}
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              {canAttach && !editing && (
                <>
                  <button
                    type="button"
                    className="icon-btn chat-attach"
                    onClick={() => needsInternet('Sending a file') || fileInputRef.current?.click()}
                    aria-label="Add files"
                    title={`Add files: ${FILE_TYPES_TEXT}, up to 10 MB each`}
                  >
                    <Paperclip size={19} />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={FILE_ACCEPT}
                    hidden
                    onChange={(e) => {
                      const list = Array.from(e.target.files ?? []);
                      e.target.value = '';
                      if (list.length) attach(list);
                    }}
                  />
                </>
              )}
              <div className="chat-input-wrap">
                <textarea
                  ref={inputRef}
                  className={`input chat-input ${tooLong ? 'invalid' : ''}`}
                  rows={1}
                  placeholder={editing ? 'Edit your message…' : 'Write a message…'}
                  aria-label={editing ? 'Edit your message' : `Message to ${otherName}`}
                  value={draft}
                  onPaste={onPaste}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setFilesOpen(false); // (it would cover what you write)
                    if (!editing) chat.noteTyping(e.target.value); // "typing…" for the other person
                  }}
                  onKeyDown={(e) => {
                    // Computers: Enter sends (or saves), Shift+Enter starts a new line. Phones: Enter is a new line.
                    if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
                {draft.length >= COUNTER_FROM && (
                  <span className={`chat-counter ${tooLong ? 'over' : ''}`}>
                    {draft.length.toLocaleString()} / {CHAT_MAX.toLocaleString()}
                  </span>
                )}
              </div>
              {editing ? (
                <button
                  type="submit"
                  className="btn btn-primary chat-send"
                  disabled={!draft.trim() || tooLong || saving}
                  aria-label="Save the change"
                  title={touch ? 'Save' : 'Save (Enter)'}
                >
                  {saving ? <span className="btn-spinner" /> : <Check size={19} />}
                </button>
              ) : (
                <button
                  type="submit"
                  className="btn btn-primary chat-send"
                  disabled={!draft.trim() || tooLong}
                  aria-label="Send"
                  title={touch ? 'Send' : 'Send (Enter) · Shift+Enter for a new line'}
                >
                  <SendHorizontal size={18} />
                </button>
              )}
            </form>
          </>
        )}

        {deletingFiles && (
          <ConfirmWindow
            icon={<Trash2 size={18} />}
            title={deletingFiles.files.length > 1 ? `Delete ${deletingFiles.files.length} files?` : 'Delete this file?'}
            confirmLabel="Delete"
            confirmIcon={<Trash2 size={16} />}
            onConfirm={deleteFiles}
            onClose={() => setDeletingFiles(null)}
            closeRef={closeDeleting}
          >
            <ul className="delete-files">
              {deletingFiles.files.map((f) => (
                <li key={f.id}>{f.name}</li>
              ))}
            </ul>
            {deletingFiles.from && <>Sent by {deletingFiles.from}. </>}
            {deletingFiles.files.length > 1 ? 'They go' : 'It goes'} from this chat and from Files, for everyone on the task. This can’t be undone.
          </ConfirmWindow>
        )}
        {asking && (
          <ConfirmWindow
            icon={<Trash2 size={18} />}
            title={asking.list.length > 1 ? `Delete ${asking.list.length} messages?` : 'Delete this message?'}
            confirmLabel="Delete for me"
            confirmIcon={<EyeOff size={16} />}
            onConfirm={() => answer(false)}
            other={
              asking.list.every(canDeleteForAll)
                ? { label: 'Delete for everyone', icon: <Trash2 size={16} />, onConfirm: () => answer(true) }
                : undefined
            }
            onClose={() => setAsking(null)}
            closeRef={closeAsking}
          />
        )}
        {askingChat && (
          <ConfirmWindow
            warning
            icon={<TriangleAlert size={34} />}
            title="Delete the whole chat?"
            confirmLabel="Delete chat"
            confirmIcon={<Trash2 size={16} />}
            onConfirm={async () => setChatGoes(true)}
            onClose={() => setAskingChat(false)}
            closeRef={closeAskingChat}
          >
            {deleteChat?.text}
          </ConfirmWindow>
        )}
        {filesPanel.shown && (
          <div className={`chat-files-panel ${filesPanel.leaving ? 'leaving' : ''}`} inert={filesPanel.leaving}>
            {files.panel(() => setFilesOpen(false))}
          </div>
        )}
      </div>
    </section>
  );
}

/** Your message's ticks: ✓ sent, a blue ✓✓ once the other person has read it. */
function Ticks({ seen }: { seen: boolean }) {
  return (
    <span className={`chat-ticks ${seen ? 'seen' : ''}`} title={seen ? 'Seen' : 'Sent'}>
      {seen ? <CheckCheck size={15} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
      <span className="sr-only">{seen ? 'Seen' : 'Sent'}</span>
    </span>
  );
}

/**
 * Files sent together in a task's chat (picked by the user 26 Dec 2026): one thin button that opens Files. New ones are
 * a bigger, filled button with their names, until you've looked at them.
 */
function FilesButton({ files, fresh, time, onOpen }: { files: ChatFile[]; fresh: boolean; time: ReactNode; onOpen: () => void }) {
  const names = files.map((f) => f.name).join(', ');
  return (
    <button type="button" className={`chat-files-line ${fresh ? 'fresh' : ''}`} onClick={onOpen} title={`${names}: open Files`}>
      <Paperclip size={fresh ? 18 : 14} />
      {fresh ? (
        <span className="chat-files-what">
          <strong>{files.length === 1 ? 'New file' : `${files.length} new files`}</strong>
          <span>{names}</span>
        </span>
      ) : (
        <span className="chat-files-what">{files.length === 1 ? names : `${files.length} files`}</span>
      )}
      <span className="chat-files-go">{fresh ? 'View' : 'Open Files'}</span>
      {time}
      <ChevronRight size={fresh ? 16 : 13} />
    </button>
  );
}

/** A file in the chat ("Ann added report.pdf"): press it to open it (or download it). */
function ChatFileCard({ file, onOpen }: { file: ChatFile; onOpen: (f: { path: string; name: string; mime: string | null; size: number | null }) => void }) {
  const path = file.path!; // (one that's gone isn't shown)
  return (
    <button
      type="button"
      className="chat-file"
      onClick={() => onOpen({ path, name: file.name, mime: file.mime, size: file.size })}
      onPointerEnter={() => fetchSoon({ path, mime: file.mime, size: file.size })}
      title={previewOf(file.mime) ? `Open ${file.name}` : `Download ${file.name} (it can’t be shown here)`}
    >
      <FileIcon mime={file.mime} name={file.name} size={20} />
      <span className="chat-file-text">
        <span className="chat-file-name">{file.name}</span>
        <span className="chat-file-size">{file.size != null ? formatSize(file.size) : 'File'}</span>
      </span>
    </button>
  );
}
