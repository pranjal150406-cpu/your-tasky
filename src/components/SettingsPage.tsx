import { ArrowRight, Bell, Check, Footprints, KeyRound, Lock, LogOut, Mail, MonitorSmartphone, Moon, Palette, ShieldCheck, Sun, Trash2, UserRound, X } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import { NAME_MAX } from '../constants';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemeChoice } from '../context/ThemeContext';
import LegalLinks from './LegalLinks';
import { ChatExtrasMissingError, chatPrivacyService } from '../services/chatPrivacy';
import { notificationService, NotificationsMissingError } from '../services/notifications';
import { canPush, onPushChange, onTestPopUp, PushMissingError, pushService, type PushState } from '../services/push';
import { teamService } from '../services/teams';
import type { NotificationGroup, Team, User } from '../types';
import { circleReveal } from '../utils/circleReveal';
import { shake } from '../utils/dom';
import { askForPopUps, popUpState, type PopUpState } from '../utils/browserPopUps';
import { NOTIFICATION_SWITCHES } from '../utils/notifications';
import { useBackCloses } from '../hooks/useBackCloses';
import { useInternet } from '../hooks/useInternet';
import { useSteady } from '../hooks/useShapes';
import Avatar, { initials } from './Avatar';
import ConfirmWindow from './ConfirmWindow';
import FieldMessage from './FieldMessage';
import GoogleIcon from './GoogleIcon';
import { modeOf } from './ModeSwitch';
import PageBody from './PageBody';
import PasswordInput from './PasswordInput';
import PasswordStrength from './PasswordStrength';
import { DeleteSkeleton, SwitchSkeleton } from './Skeletons';
import { TaskyFace } from './Tasky';

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

interface Props {
  user: User;
  /** The teams you're in (null while loading). The ones you own must be handed over before deleting the account. */
  teams: Team[] | null;
  /** Guests: opens "Save your account". */
  onSaveAccount: () => void;
  /** Sends what's still waiting (a task just deleted, with its Undo showing) while you're logged in. */
  beforeLogOut: () => Promise<unknown>;
  /** The same before logging out everywhere: it throws to stay logged in (changes made offline that weren't sent). */
  beforeLogOutEverywhere: () => Promise<unknown>;
  /** The name typed but not saved yet (null: none), so the page can ask about it when you leave Settings. */
  onNameDraft: (name: string | null) => void;
  /** "Take the tour" was pressed. (Not there without internet.) */
  onTour?: (button: Element) => void;
}

/**
 * Settings: your profile, the look, the tour, notifications, chat privacy, your password, logging out everywhere, and
 * deleting the account.
 */
export default function SettingsPage({ user, teams, onSaveAccount, beforeLogOut, beforeLogOutEverywhere, onNameDraft, onTour }: Props) {
  // It opens at its top: the page you came from may have been scrolled down (Settings review #6). Not when you come
  // back to it with Back or refresh it: then the browser puts it where it was.
  const how = useNavigationType();
  useLayoutEffect(() => {
    if (how !== 'POP') window.scrollTo(0, 0);
  }, []); // only as it opens

  // Opened from the bell's gear (…/settings#notifications): go to that part.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === '#notifications') document.getElementById('notifications')?.scrollIntoView({ block: 'start' });
  }, [hash]);

  return (
    <PageBody className="settings">
      <ProfileCard user={user} onNameDraft={onNameDraft} />
      <AppearanceCard />
      {onTour && <TourCard onTour={onTour} />}
      {notificationService && <NotificationsCard userId={user.id} />}
      {chatPrivacyService && <PrivacyCard />}
      <PasswordCard user={user} onSaveAccount={onSaveAccount} />
      {!user.isGuest && <SessionsCard beforeLogOutEverywhere={beforeLogOutEverywhere} />}
      <DeleteCard user={user} teams={teams} beforeLogOut={beforeLogOut} />
      <LegalLinks />
    </PageBody>
  );
}

/** One card with a title. `anchor`: its id in the web address (…/settings#anchor). */
function Card({ id, anchor, icon, title, danger, children }: { id: string; anchor?: string; icon: ReactNode; title: string; danger?: boolean; children: ReactNode }) {
  return (
    <section id={anchor} className={`team-card settings-card ${danger ? 'settings-danger' : ''}`} aria-labelledby={id}>
      <h2 id={id} className="team-card-title">
        {icon}
        <span>{title}</span>
      </h2>
      {children}
    </section>
  );
}

/** A green "done" note that goes away by itself after a few seconds. */
function useFlash(): [string, (message: string) => void] {
  const [message, setMessage] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    message,
    (next: string) => {
      setMessage(next);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setMessage(''), 6000);
    },
  ];
}

function ErrorNote({ message, onClose }: { message: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Just off the screen: the page moves the little that's needed to show it.
  useEffect(() => ref.current?.scrollIntoView({ block: 'nearest' }), [message]);
  if (!message) return null;
  return (
    <div ref={ref} className="form-error page-error" role="alert">
      <span>{message}</span>
      <button type="button" className="icon-btn" onClick={onClose} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  );
}

/**
 * A choice the database keeps, changed with a switch and saved straight away. `value` is null until it has loaded.
 * Couldn't it load, then `loadError` says why and the card shows no switches: a guess ("all on") would be wrong, and
 * the next press would save that guess over what you had picked (Settings review #1).
 */
function useSavedChoice<V>(load: () => Promise<V>, save: (next: V) => Promise<V>, isMissing: (err: unknown) => boolean) {
  const [value, setValue] = useState<V | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const [tries, setTries] = useState(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve()); // saves go one after the other, in order
  const latest = useRef(0);
  const inDatabase = useRef<V | null>(null); // what it had when we last heard

  useEffect(() => {
    let gone = false;
    load().then(
      (v) => {
        if (gone) return;
        inDatabase.current = v;
        setValue(v);
      },
      (err: unknown) => {
        if (gone) return;
        if (isMissing(err)) setMissing(true);
        else setLoadError(errorText(err));
      },
    );
    return () => {
      gone = true;
    };
  }, [tries]); // (load and isMissing never change what they do)

  function retry() {
    setLoadError('');
    setTries((n) => n + 1);
  }

  // Couldn't it load for want of internet: again by itself, once there is.
  const online = useInternet();
  useEffect(() => {
    if (online && loadError) retry();
  }, [online]);

  function change(next: V) {
    setValue(next); // shows straight away
    setError('');
    const id = ++latest.current;
    queue.current = queue.current.then(() =>
      save(next).then(
        (saved) => {
          inDatabase.current = saved;
          if (id === latest.current) setValue(saved);
        },
        (err: unknown) => {
          if (id !== latest.current) return;
          setError(`Not saved: ${errorText(err)}`);
          // Back to what the database had, at once (with no connection it can't be asked: Settings review #4), then what
          // it has now (the save may have arrived, with only its answer lost).
          setValue(inDatabase.current);
          return load().then(
            (v) => {
              inDatabase.current = v;
              if (id === latest.current) setValue(v);
            },
            () => undefined,
          );
        },
      ),
    );
  }

  return { value, loadError, retry, missing, change, error, dismiss: () => setError('') };
}

/** In place of switches that couldn't load: why, and "Try again". */
function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="form-error page-error" role="alert">
      <span>Couldn’t load your choices. {message}</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────── Profile ────

function ProfileCard({ user, onNameDraft }: Pick<Props, 'user' | 'onNameDraft'>) {
  const { updateName } = useAuth();
  const [name, setName] = useState(user.name);
  // Changed on another device while this is open: shown here too, unless you're typing another one.
  const [lastName, setLastName] = useState(user.name);
  if (lastName !== user.name) {
    setLastName(user.name);
    if (name.trim() === lastName) setName(user.name);
  }
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, flashSaved] = useFlash();
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = name.trim();
  const nameError = trimmed ? '' : 'Please enter your name.';
  const changed = trimmed !== user.name;

  const draft = changed && trimmed && !saving ? trimmed : null;
  useEffect(() => {
    onNameDraft(draft); // (in braces: what it returns isn't a clean-up)
  }, [draft]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (nameError) {
      shake(inputRef.current);
      inputRef.current?.focus();
      return;
    }
    if (!changed || saving) return;
    setError('');
    setSaving(true);
    try {
      await updateName(trimmed);
      setName(trimmed);
      flashSaved('Name saved. Your teammates see it too.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card id="settings-profile" icon={<UserRound size={17} />} title="Profile">
      <div className="settings-profile">
        <Avatar name={trimmed || user.name} size="lg" />
        <div className="settings-profile-info">
          <strong>{trimmed || user.name}</strong>
          <span className="muted">{user.isGuest ? 'Guest account' : user.email}</span>
        </div>
      </div>

      <form className="settings-form" noValidate onSubmit={(e) => void submit(e)}>
        <div className="field">
          <label className="label" htmlFor="settings-name">Your name</label>
          <div className="settings-inline">
            <input
              id="settings-name"
              className="input"
              autoComplete="name"
              maxLength={NAME_MAX}
              placeholder="Your name"
              ref={inputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={Boolean(submitted && nameError)}
              aria-describedby="settings-name-msg settings-name-hint"
            />
            <button type="submit" className="btn btn-primary" disabled={saving || !changed}>
              {saving ? <span className="btn-spinner" /> : <Check size={16} />}
              <span>Save</span>
            </button>
          </div>
          <FieldMessage id="settings-name-msg" message={submitted ? nameError : ''} />
          <p id="settings-name-hint" className="field-hint">
            Shown at the top of your tasks, and to people in your teams. Your email stays private.
          </p>
        </div>
        {saved && (
          <p className="form-notice" role="status">
            <Check size={16} />
            <span>{saved}</span>
          </p>
        )}
        <ErrorNote message={error} onClose={() => setError('')} />
      </form>

      <div className="settings-signin">
        <span className="label">How you log in</span>
        <div className="settings-chips">
          {user.isGuest && (
            <span className="settings-chip">
              <UserRound size={14} />
              Guest: no email or password yet
            </span>
          )}
          {user.hasPassword && (
            <span className="settings-chip">
              <Mail size={14} />
              Email and password
            </span>
          )}
          {user.usesGoogle && (
            <span className="settings-chip">
              <GoogleIcon size={14} />
              Google
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}

// ──────────────────────────────────────────────────────────── Appearance ────

const THEME_CHOICES: { id: ThemeChoice; label: string; icon: ReactNode }[] = [
  { id: 'light', label: 'Light', icon: <Sun size={15} /> },
  { id: 'dark', label: 'Dark', icon: <Moon size={15} /> },
  { id: 'system', label: 'Match my device', icon: <MonitorSmartphone size={15} /> },
];

function AppearanceCard() {
  const { theme, choice, setChoice } = useTheme();

  function pick(button: HTMLButtonElement, next: ThemeChoice) {
    if (next === choice) return;
    const nextTheme = next === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : next;
    if (nextTheme === theme) {
      setChoice(next); // same colours: nothing to animate
      return;
    }
    // Like the light/dark button: dark grows out of the button pressed, light pulls back into it.
    circleReveal(button, () => setChoice(next), { shrink: theme === 'dark' });
  }

  // Like any group of round buttons: the arrow keys pick the next one, and Tab goes in and out of the group.
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const at = THEME_CHOICES.findIndex((c) => c.id === choice);
    const next = (at + step + THEME_CHOICES.length) % THEME_CHOICES.length;
    const button = e.currentTarget.querySelectorAll('button')[next];
    button.focus();
    pick(button, THEME_CHOICES[next].id);
  }

  return (
    <Card id="settings-appearance"  icon={<Palette size={17} />} title="Appearance">
      <div className="segmented settings-theme" role="radiogroup" aria-labelledby="settings-appearance" onKeyDown={onKeyDown}>
        {THEME_CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={choice === c.id}
            tabIndex={choice === c.id ? 0 : -1}
            className={choice === c.id ? 'active' : ''}
            onClick={(e) => pick(e.currentTarget, c.id)}
          >
            {c.icon}
            <span>{c.label}</span>
          </button>
        ))}
      </div>
      <p className="field-hint">
        {choice === 'system'
          ? `Follows your phone’s or computer’s own light/dark setting (${theme} right now), and changes with it.`
          : 'Match my device follows your phone’s or computer’s own light/dark setting. The round button at the top right switches too.'}
      </p>
    </Card>
  );
}

// ────────────────────────────────────────────────────────────────── Tour ────
/** Tasky's tour, for good. (In the left bar, "Take the tour again" is only there for the first days.) */
function TourCard({ onTour }: Required<Pick<Props, 'onTour'>>) {
  const team = modeOf(useLocation().pathname) === 'team';
  return (
    <Card id="settings-tour" icon={<Footprints size={17} />} title="Tour">
      <div className="settings-tour">
        <TaskyFace size={44} />
        <p className="settings-text">
          {team ? 'Tasky shows you Team: how you give each other tasks, and where the chats are.' : 'Tasky shows you what the buttons are for, one after the other.'}
        </p>
        <button type="button" className="btn btn-ghost" onClick={(e) => onTour(e.currentTarget)}>
          Take the tour
        </button>
      </div>
    </Card>
  );
}

// ───────────────────────────────────────────────────────── Notifications ────
/**
 * A switch for each kind of notification the bell shows (and pops up, where pop-ups are on). Each change is saved
 * straight away. At the top: pop-ups on this device, also with the app closed.
 */
function NotificationsCard({ userId }: { userId: string }) {
  const { value: off, loadError, retry, missing, change, error, dismiss } = useSavedChoice<NotificationGroup[]>(
    () => notificationService!.switchedOff(),
    (groups) => notificationService!.setSwitchedOff(groups),
    (err) => err instanceof NotificationsMissingError,
  );
  const [pressed, setPressed] = useState<NotificationGroup | null>(null); // the last one: "Not saved" shows under it
  const toggle = (group: NotificationGroup, on: boolean) => {
    if (!off) return;
    setPressed(group);
    change(on ? off.filter((g) => g !== group) : [...off, group]);
  };

  return (
    <Card id="settings-notifications" anchor="notifications" icon={<Bell size={17} />} title="Notifications">
      <p className="settings-text">
        What the bell next to “Your Tasky” tells you about{pushService ? ', and what pops up where pop-ups are on' : ''}. It never tells you about
        what you did yourself.
      </p>
      {pushService && <PushSetting userId={userId} />}
      {missing ? (
        <p className="settings-text">Notifications aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.</p>
      ) : loadError ? (
        <LoadFailed message={loadError} onRetry={retry} />
      ) : (
        NOTIFICATION_SWITCHES.map((section) => (
          <div key={section.heading} className="notif-settings">
            <h3 className="notif-settings-heading">{section.heading}</h3>
            <ul className="notif-settings-list">
              {section.items.map((item) => (
                <Fragment key={item.group}>
                  <li className="notif-setting">
                    <span className="notif-setting-text">
                      <span className="notif-setting-label">{item.label}</span>
                      <span id={`notif-hint-${item.group}`} className="field-hint">
                        {item.hint}
                      </span>
                    </span>
                    {off === null ? (
                      <SwitchSkeleton />
                    ) : (
                      <label className="switch">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={!off.includes(item.group)}
                          onChange={(e) => toggle(item.group, e.target.checked)}
                          aria-label={item.label}
                          aria-describedby={`notif-hint-${item.group}`}
                        />
                        <span className="switch-track" aria-hidden="true" />
                      </label>
                    )}
                  </li>
                  {error && pressed === item.group && (
                    <li>
                      <ErrorNote message={error} onClose={dismiss} />
                    </li>
                  )}
                </Fragment>
              ))}
            </ul>
          </div>
        ))
      )}
      {/* The older pop-ups (only while the app is open): where pop-ups with the app closed can't be. */}
      {(!pushService || (!canPush() && popUpState() !== 'none')) && <PopUpsSetting />}
    </Card>
  );
}

const PUSH_HINTS: Record<PushState, string> = {
  on: 'On for this device: what the bell tells you pops up here, also while Your Tasky is closed.',
  off: 'Turn it on, and what the bell tells you pops up on this device, also while Your Tasky is closed.',
  blocked: 'Blocked for Your Tasky. To allow them: press the icon left of the web address, then Notifications → Allow (on a phone: your phone’s Settings → Notifications). Then turn this on.',
  'home-screen': 'On an iPhone or iPad, pop-ups need Your Tasky on your Home Screen: in Safari, press Share, then “Add to Home Screen”. Open it from there, and turn this on.',
  none: 'This browser can’t show pop-ups with the app closed (a private window can’t either). Chrome, Edge, Firefox and Safari can.',
};
const PUSH_LABEL = 'Pop-ups, also with the app closed';

/** How "Send a test" is going: sent and waiting, it came, or it didn't come in 20 seconds. */
type TestState = 'idle' | 'sending' | 'waiting' | 'came' | 'late';
const TEST_TEXT: Record<TestState, string> = {
  idle: '',
  sending: 'Sending…',
  waiting: 'Sent: it should pop up in a few seconds…',
  came: '✓ It came: pop-ups work on this device.',
  late: 'It hasn’t come. Check that your device lets this browser show notifications, and that Do Not Disturb (or Focus) is off. Then send another test.',
};
const TEST_WAIT_MS = 20_000;

/** Pop-ups with the app closed, on this device (each phone or computer turns them on for itself). */
function PushSetting({ userId }: { userId: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [ready, setReady] = useState(() => pushService!.ready());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const [test, setTest] = useState<TestState>('idle');

  // How it is now, and again when you come back (it may have been changed in the browser's settings meanwhile), or
  // when it changes here (saved again as the app opened: the sender may be ready by now).
  useEffect(() => {
    let gone = false;
    const look = () =>
      void pushService!.state(userId).then(
        (s) => !gone && setState(s),
        () => !gone && setState('none'),
      );
    look();
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    const stop = onPushChange(() => {
      setReady(pushService!.ready());
      look();
    });
    return () => {
      gone = true;
      stop();
      window.removeEventListener('focus', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [userId]);

  // The test pop-up came (the service worker says so); none in 20 seconds: say what to check.
  useEffect(() => onTestPopUp(() => setTest((t) => (t === 'waiting' || t === 'late' ? 'came' : t))), []);
  useEffect(() => {
    if (test !== 'waiting') return;
    const late = setTimeout(() => setTest('late'), TEST_WAIT_MS);
    return () => clearTimeout(late);
  }, [test]);

  async function toggle(on: boolean) {
    setBusy(true);
    setError('');
    setTest('idle');
    try {
      if (on) {
        const result = await pushService!.turnOn(userId);
        setState(result.state);
        setReady(result.ready);
        if (result.state === 'off') setError('The browser didn’t allow them yet. Turn it on again to be asked again.');
      } else {
        await pushService!.turnOff();
        setState('off');
      }
    } catch (err) {
      if (err instanceof PushMissingError) setMissing(true);
      else setError(on ? `Couldn’t turn them on: ${errorText(err)}` : errorText(err));
      setState(await pushService!.state(userId).catch((): PushState => 'off'));
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setTest('sending');
    setError('');
    try {
      await pushService!.test();
      setTest('waiting');
    } catch (err) {
      setTest('idle');
      if (err instanceof PushMissingError) setMissing(true);
      else setError(errorText(err));
    }
  }

  const canSwitch = state === 'on' || state === 'off';
  return (
    <div className="notif-settings push-settings">
      <h3 className="notif-settings-heading">This device</h3>
      <ul className="notif-settings-list">
        <li className="notif-setting">
          <span className="notif-setting-text">
            <span className="notif-setting-label">{PUSH_LABEL}</span>
            <span id="notif-hint-push" className="field-hint">
              {missing ? new PushMissingError().message : state ? PUSH_HINTS[state] : ''}
            </span>
          </span>
          {state === null ? (
            <SwitchSkeleton />
          ) : canSwitch ? (
            <label className="switch">
              <input
                type="checkbox"
                role="switch"
                checked={state === 'on'}
                disabled={busy || missing}
                onChange={(e) => void toggle(e.target.checked)}
                aria-label={PUSH_LABEL}
                aria-describedby="notif-hint-push"
              />
              <span className="switch-track" aria-hidden="true" />
            </label>
          ) : (
            <span className={`popups-state ${state === 'blocked' ? 'blocked' : ''}`}>
              {state === 'blocked' ? 'Blocked' : state === 'home-screen' ? 'Home Screen first' : 'Not here'}
            </span>
          )}
        </li>
      </ul>
      {state === 'on' && !ready && (
        <p className="field-hint push-note">
          Saved for this device, but Your Tasky can’t send pop-ups yet, so nothing pops up for now. The bell still tells you
          everything.
        </p>
      )}
      {state === 'on' && (
        <div className="push-test">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void sendTest()} disabled={test === 'sending' || busy}>
            Send a test
          </button>
          <span className={`field-hint push-test-text ${test}`} role="status">
            {TEST_TEXT[test]}
          </span>
        </div>
      )}
      <ErrorNote message={error} onClose={() => setError('')} />
    </div>
  );
}

const POP_UP_HINTS: Record<PopUpState, string> = {
  on: 'On in this browser: a reminder that goes off while you’re in another tab or app pops up on your screen.',
  off: 'Allow them, so a reminder that goes off while you’re in another tab or app pops up on your screen.',
  blocked: 'Blocked in this browser. To allow them: press the icon left of the web address, then Notifications → Allow.',
  none: 'This browser can’t show them (most phones can’t). Reminders still show in a box in the corner, and in the bell.',
};

/** Your reminders as the browser's own pop-ups (this browser only: each one asks for itself). */
function PopUpsSetting() {
  const [state, setState] = useState<PopUpState>(popUpState);
  // Changed in the browser's own settings meanwhile: show it when you come back.
  useEffect(() => {
    const look = () => setState(popUpState());
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('focus', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  return (
    <div className="notif-settings">
      <h3 className="notif-settings-heading">Your reminders</h3>
      <ul className="notif-settings-list">
        <li className="notif-setting">
          <span className="notif-setting-text">
            <span className="notif-setting-label">Pop-ups from your browser</span>
            <span id="notif-hint-popups" className="field-hint">
              {POP_UP_HINTS[state]}
            </span>
          </span>
          {state === 'off' ? (
            <button type="button" className="btn btn-ghost popups-allow" onClick={() => void askForPopUps().then(setState)} aria-describedby="notif-hint-popups">
              Allow
            </button>
          ) : (
            <span className={`popups-state ${state}`}>{state === 'on' ? 'On' : state === 'blocked' ? 'Blocked' : 'Not here'}</span>
          )}
        </li>
      </ul>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────── Privacy ────
/**
 * Chats in Team mode: whether the people you chat with see when you've read their messages (the blue ✓✓). Off works
 * both ways, like WhatsApp: they don't see your reads, and you don't see theirs. Saved straight away.
 */
function PrivacyCard() {
  const { value: on, loadError, retry, missing, change, error, dismiss } = useSavedChoice<boolean>(
    () => chatPrivacyService!.showsSeen(),
    (next) => chatPrivacyService!.setShowsSeen(next),
    (err) => err instanceof ChatExtrasMissingError,
  );

  return (
    <Card id="settings-privacy" anchor="privacy" icon={<Lock size={17} />} title="Privacy">
      <p className="settings-text">For your chats in Team mode: task chats and personal chats.</p>
      {missing ? (
        <p className="settings-text">Chat privacy isn’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.</p>
      ) : loadError ? (
        <LoadFailed message={loadError} onRetry={retry} />
      ) : (
        <ul className="notif-settings-list">
          <li className="notif-setting">
            <span className="notif-setting-text">
              <span className="notif-setting-label">Show when I’ve read messages</span>
              <span id="privacy-hint-seen" className="field-hint">
                People you chat with see a blue ✓✓ once you’ve read their messages. Switch it off and they won’t, but you
                won’t see when they’ve read yours either.
              </span>
            </span>
            {on === null ? (
              <SwitchSkeleton />
            ) : (
              <label className="switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={on}
                  onChange={(e) => change(e.target.checked)}
                  aria-label="Show when I’ve read messages"
                  aria-describedby="privacy-hint-seen"
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
            )}
          </li>
        </ul>
      )}
      <ErrorNote message={error} onClose={dismiss} />
    </Card>
  );
}

// ────────────────────────────────────────────────────────────── Password ────

function PasswordCard({ user, onSaveAccount }: { user: User; onSaveAccount: () => void }) {
  const { changePassword, updatePassword, sendPasswordReset } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [show, setShow] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [wrongCurrent, setWrongCurrent] = useState('');
  const [error, setError] = useState('');
  const [done, flashDone] = useFlash();
  const [sending, setSending] = useState(false);
  const currentRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);

  if (user.isGuest) {
    return (
      <Card id="settings-password" icon={<KeyRound size={17} />} title="Password">
        <p className="settings-text">
          Guest accounts don’t have a password. Save your account with an email and password to keep your tasks for good and
          open them on any device.
        </p>
        <div className="settings-actions">
          <button type="button" className="btn btn-primary" onClick={onSaveAccount}>
            <ShieldCheck size={16} />
            <span>Save account</span>
          </button>
        </div>
      </Card>
    );
  }

  // Signed up with Google only: no password yet, so there's nothing to check first.
  const adding = !user.hasPassword;
  const currentError = adding ? '' : wrongCurrent || (current ? '' : 'Enter your current password.');
  const nextError = !next
    ? 'Enter a new password.'
    : next.length < 8
      ? `Use at least 8 characters (${8 - next.length} more).`
      : !adding && next === current
        ? 'Pick a password different from your current one.'
        : '';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (currentError || nextError) {
      const bad = currentError ? currentRef.current : nextRef.current;
      shake(bad);
      bad?.focus();
      return;
    }
    setError('');
    setSaving(true);
    try {
      if (adding) await updatePassword(next);
      else await changePassword(current, next);
      setCurrent('');
      setNext('');
      setSubmitted(false);
      flashDone(adding ? `Password added. You can now also log in with ${user.email} and this password.` : 'Password changed. Use the new one the next time you log in.');
    } catch (err) {
      const message = errorText(err);
      if (/current password/i.test(message)) {
        setWrongCurrent(message);
        shake(currentRef.current);
        currentRef.current?.focus();
      } else {
        setError(message);
      }
    } finally {
      setSaving(false);
    }
  }

  async function emailReset() {
    setSending(true);
    setError('');
    try {
      await sendPasswordReset(user.email);
      flashDone(`We’ve emailed a link to ${user.email}. Open it to pick a new password.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <Card id="settings-password" icon={<KeyRound size={17} />} title="Password">
      {adding && (
        <p className="settings-text">
          You log in with Google. Add a password to also log in with your email ({user.email}) and a password. If you added
          one before, this replaces it.
        </p>
      )}
      <form className="settings-form settings-password" noValidate onSubmit={(e) => void submit(e)}>
        {/* Lets password managers know whose password this is. */}
        <input type="email" name="email" autoComplete="username" value={user.email} readOnly hidden />
        {!adding && (
          <div className="field">
            <label className="label" htmlFor="settings-current">Current password</label>
            <PasswordInput
              id="settings-current"
              inputRef={currentRef}
              visible={show}
              onToggleVisible={() => setShow((s) => !s)}
              autoComplete="current-password"
              value={current}
              onChange={(e) => {
                setCurrent(e.target.value);
                setWrongCurrent('');
              }}
              aria-invalid={Boolean(submitted && currentError)}
              aria-describedby="settings-current-msg"
            />
            <FieldMessage id="settings-current-msg" message={submitted ? currentError : ''} />
          </div>
        )}
        <div className="field">
          <label className="label" htmlFor="settings-new">{adding ? 'Password' : 'New password'}</label>
          <PasswordInput
            id="settings-new"
            inputRef={nextRef}
            visible={show}
            onToggleVisible={adding ? () => setShow((s) => !s) : undefined}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-invalid={Boolean(submitted && nextError)}
            aria-describedby="settings-new-msg"
          />
          <FieldMessage id="settings-new-msg" message={submitted ? nextError : ''} />
          <PasswordStrength password={next} show />
        </div>
        {done && (
          <p className="form-notice" role="status">
            <Check size={16} />
            <span>{done}</span>
          </p>
        )}
        <ErrorNote message={error} onClose={() => setError('')} />
        <div className="settings-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="btn-spinner" /> : <KeyRound size={16} />}
            <span>{adding ? 'Add password' : 'Change password'}</span>
          </button>
          {!adding && (
            <button type="button" className="link-btn settings-forgot" onClick={() => void emailReset()} disabled={sending}>
              {sending ? 'Sending…' : 'Forgot it? Email me a reset link'}
            </button>
          )}
        </div>
      </form>
    </Card>
  );
}

// ───────────────────────────────────────────────────── Log out everywhere ────

function SessionsCard({ beforeLogOutEverywhere }: Pick<Props, 'beforeLogOutEverywhere'>) {
  const { signOutEverywhere } = useAuth();
  const [asking, setAsking] = useState(false);
  const closeWindow = useRef<(() => boolean) | null>(null);
  useBackCloses('logOutEverywhere', asking, () => {
    if (closeWindow.current) return closeWindow.current();
    setAsking(false);
    return true;
  });

  return (
    <Card id="settings-sessions" icon={<MonitorSmartphone size={17} />} title="Logged-in devices">
      <p className="settings-text">
        Logs you out on every phone and computer where you’re logged in to Your Tasky, this one too. Handy if you logged in on
        someone else’s device. Others are logged out the next time they open the app.
      </p>
      <div className="settings-actions">
        <button type="button" className="btn btn-ghost" onClick={() => setAsking(true)}>
          <LogOut size={16} />
          <span>Log out everywhere</span>
        </button>
      </div>
      {asking && (
        <ConfirmWindow
          icon={<MonitorSmartphone size={18} />}
          title="Log out everywhere?"
          confirmLabel="Log out everywhere"
          confirmIcon={<LogOut size={16} />}
          onConfirm={async () => {
            await beforeLogOutEverywhere();
            await signOutEverywhere(); // then the log-in page shows
          }}
          onClose={() => setAsking(false)}
          closeRef={closeWindow}
        >
          This logs you out on every phone and computer, this one too. You’ll need your password (or Google) to log in again.
        </ConfirmWindow>
      )}
    </Card>
  );
}

// ──────────────────────────────────────────────────────── Delete account ────

function DeleteCard({ user, teams: loaded, beforeLogOut }: Pick<Props, 'user' | 'teams' | 'beforeLogOut'>) {
  const teams = useSteady(loaded);
  const { deleteAccount } = useAuth();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const owned = teams?.filter((t) => t.role === 'owner') ?? [];
  const ready = typed.trim().toUpperCase() === 'DELETE';

  async function run(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      await beforeLogOut();
      await deleteAccount(); // then the log-in page shows, with a note
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Card id="settings-delete" icon={<Trash2 size={17} />} title={user.isGuest ? 'Delete this guest account' : 'Delete account'} danger>
      <p className="settings-text">
        {user.isGuest
          ? 'Deletes this guest account and its tasks, for good.'
          : 'Deletes your account for good: your personal tasks, your name, and your place in your teams.'}{' '}
        Tasks a team owner gave you stay in their team, and the messages and files you sent in personal chats stay with the
        people you sent them to. This can’t be undone.
      </p>
      <ErrorNote message={error} onClose={() => setError('')} />

      {teams === null && teamService ? (
        <DeleteSkeleton />
      ) : owned.length > 0 ? (
        <div className="handover">
          <p className="settings-text">
            <strong>First, hand over or delete {owned.length === 1 ? 'the team you own' : `the ${owned.length} teams you own`}.</strong>{' '}
            On the team’s page, press <strong>Hand over</strong> in the “Team owner” box to make a member the owner (you stay in as
            a member), or <strong>Delete team</strong> at the bottom.
          </p>
          <ul className="handover-list">
            {owned.map((t) => (
              <li key={t.id} className="handover-row">
                <span className="team-badge" aria-hidden="true">{initials(t.name) || '?'}</span>
                <div className="handover-info">
                  <strong>{t.name}</strong>
                  <span className="muted">
                    {t.memberCount - 1 === 0 ? 'Only you' : `You and ${t.memberCount - 1} ${t.memberCount - 1 === 1 ? 'member' : 'members'}`}
                  </span>
                </div>
                <Link to={`/team/${t.id}`} className="btn btn-ghost btn-sm">
                  <span>Open team</span>
                  <ArrowRight size={15} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <form className="settings-form" noValidate onSubmit={(e) => void run(e)}>
          <div className="field">
            <label className="label" htmlFor="settings-delete-confirm">Type DELETE to confirm</label>
            <div className="settings-inline">
              <input
                id="settings-delete-confirm"
                className="input"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="DELETE"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
              <button type="submit" className="btn btn-danger" disabled={!ready || busy}>
                {busy ? <span className="btn-spinner" /> : <Trash2 size={16} />}
                <span>{user.isGuest ? 'Delete guest account' : 'Delete my account'}</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </Card>
  );
}
