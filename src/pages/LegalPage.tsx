import { ArrowLeft } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import ThemeToggle from '../components/ThemeToggle';
import { APP_NAME } from '../constants';
import { LEGAL } from '../legal';

/** The address to write to, one you can press; null while there isn't one (src/legal.ts). */
const contact = LEGAL.contact ? <a href={`mailto:${LEGAL.contact}`}>{LEGAL.contact}</a> : null;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/**
 * /privacy and /terms: open to everyone, logged in or not. Everything on them is what the app really does, so when that
 * changes (something new is saved, another company is used), these words change too, with the date in src/legal.ts.
 */
export default function LegalPage({ page }: { page: 'privacy' | 'terms' }) {
  const title = page === 'privacy' ? 'Privacy' : 'Terms of use';
  useEffect(() => {
    window.scrollTo(0, 0);
    const before = document.title;
    document.title = `${title} · ${APP_NAME}`;
    return () => {
      document.title = before;
    };
  }, [title]);

  return (
    <div className="legal">
      <header className="legal-top">
        <Link to="/" className="auth-back">
          <ArrowLeft size={14} /> {APP_NAME}
        </Link>
        <nav aria-label="Privacy and terms">
          <Link to="/privacy" aria-current={page === 'privacy' ? 'page' : undefined}>Privacy</Link>
          <Link to="/terms" aria-current={page === 'terms' ? 'page' : undefined}>Terms</Link>
        </nav>
        <ThemeToggle />
      </header>
      <main className="legal-text">
        <h1>{title}</h1>
        <p className="muted">Last changed {LEGAL.updated}</p>
        {page === 'privacy' ? <Privacy /> : <Terms />}
      </main>
    </div>
  );
}

function Privacy() {
  return (
    <>
      <div className="legal-short">
        <h2>In short</h2>
        <ul>
          <li>We keep what you put in the app, so it works on all your devices.</li>
          <li>No ads, no tracking, and we don’t sell your data.</li>
          <li>Your personal tasks are only for you. In a team, others see what you share with them.</li>
          <li>You can delete your account yourself, in Settings.</li>
        </ul>
      </div>

      <Part title="Who runs it">
        <p>
          {APP_NAME} is run by {LEGAL.runBy}.{contact && <> For anything about your data, write to {contact}.</>}
        </p>
      </Part>

      <Part title="What we keep">
        <ul>
          <li><b>Your account:</b> your name, your email address, and your password in a scrambled form that nobody can read back. Guests have no email or password.</li>
          <li><b>From Google,</b> if you log in with it: your name, your email address and the link to your Google profile picture. We never get your Google password.</li>
          <li><b>Your tasks:</b> their names, details, dates, priority, status and reminders. With a daily reminder or a task that repeats also your time zone, so 8:00 is 8:00 where you are.</li>
          <li><b>Teams:</b> the teams you’re in, your role in them, and the tasks given in them.</li>
          <li><b>Chats:</b> your messages, reactions and files, and when you last read each chat.</li>
          <li><b>Your notifications and settings.</b> If you turn on pop-ups for a device, also the address its browser gives us to send them to.</li>
          <li><b>Technical records:</b> the companies that run our servers note things like your IP address, your browser and the time of each visit, to keep the service safe and working.</li>
          <li><b>If the app breaks:</b> a short note about what went wrong, on which page and in which browser, so we can fix it. It has no names, tasks, messages or files in it, and it’s deleted after 30 days.</li>
        </ul>
      </Part>

      <Part title="Who can see it">
        <ul>
          <li><b>Personal tasks:</b> only you.</li>
          <li><b>People in your teams:</b> your name, and a green dot while you have the app open. Never your email address, unless you share it. If you never chose a name, the name shown is the part of your email before the @.</li>
          <li><b>Team tasks:</b> the team’s owner and the person doing the task, with its chat and files. If the owner gives the task to someone else, they can let that person see the chat and files so far.</li>
          <li><b>Personal chats:</b> only the two people in them. A team’s owner can’t read them.</li>
          <li><b>Invite links:</b> anyone who has the link sees the team’s name, its owner’s name and how many people are in it.</li>
          <li><b>Us:</b> messages and files are protected on their way and by the database’s rules, but they are not end-to-end encrypted. Whoever runs the app can technically open the database. We only do that to fix a problem, to help when you ask, or if the law requires it.</li>
        </ul>
      </Part>

      <Part title="Companies that help us run it">
        <ul>
          <li><b>Supabase</b> keeps the accounts, the database and the files.</li>
          <li><b>Vercel</b> runs the website, and sends pop-ups on their way.</li>
          <li><b>Google</b> handles “Continue with Google”, and delivers our emails (like a link to reset your password).</li>
          <li><b>Your browser’s maker</b> (Google, Apple, Mozilla or Microsoft) delivers pop-ups, if you turn them on. What they say is encrypted for your device.</li>
        </ul>
        <p>Their computers may be in other countries. We give your data to nobody else, unless the law requires it.</p>
      </Part>

      <Part title="On your device">
        <p>
          We use your browser’s storage to keep you logged in and to remember things like dark mode, an invite you opened, and a
          message you haven’t sent yet. It also keeps a copy of your personal tasks and of your newest chats, so you see them at
          once, also without internet, and what you change or write meanwhile, until it’s sent. All of that goes when you log out.
          None of it is for ads or for following you to other sites.
        </p>
      </Part>

      <Part title="How long we keep it">
        <ul>
          <li>Tasks, messages and files stay until they’re deleted, or until your account is.</li>
          <li>Notifications you’ve read go after about 60 days.</li>
          <li><b>“Delete for me”</b> hides a message from you; the other person keeps it. <b>“Delete for everyone”</b> erases its text for both.</li>
          <li>A finished team task you delete can stay on the list of the person who did it, until they remove it too.</li>
        </ul>
      </Part>

      <Part title="Deleting your account">
        <p>In Settings, choose <b>Delete account</b>. If you own a team, hand it over or delete it first.</p>
        <ul>
          <li><b>Goes for good, at once:</b> your login, name and email address, your personal tasks and reminders, your place in teams, and the chats on tasks given to you.</li>
          <li><b>Stays, without your account:</b> tasks a team’s owner gave you and the files you added to them stay with the team. Messages and files you sent in personal chats stay with the people you sent them to. Once both of you have deleted your accounts, that chat is erased.</li>
          <li>Your name can stay in other people’s older notifications until those go.</li>
        </ul>
        <p>Want one of those gone too? Delete it yourself before you delete your account{contact && ', or write to us'}.</p>
      </Part>

      <Part title="Your choices">
        <ul>
          <li>Change your name, notifications and “Show when I’ve read messages” in Settings.</li>
          {contact && <li>Ask us for a copy of your data, to correct it, or to delete it: {contact}.</li>}
          <li>The law where you live may give you more rights.</li>
        </ul>
      </Part>

      <Part title="Children">
        <p>{APP_NAME} isn’t for children under 13. If you’re under 18, use it only with a parent’s or guardian’s permission.</p>
      </Part>

      <Part title="Changes">
        <p>If this page changes, the date at the top changes too. For anything important, we’ll tell you in the app or by email first.</p>
      </Part>
    </>
  );
}

function Terms() {
  return (
    <>
      <div className="legal-short">
        <h2>In short</h2>
        <ul>
          <li>What you write and upload stays yours.</li>
          <li>Be kind, and don’t use the app to harm anyone.</li>
          <li>The app is free and comes as it is: keep your own copy of anything important.</li>
        </ul>
      </div>

      <Part title="Using Your Tasky">
        <p>
          {APP_NAME} is run by {LEGAL.runBy}. By using it, you agree to these terms. You need to be at least 13, and if you’re
          under 18, you need a parent’s or guardian’s permission.
        </p>
      </Part>

      <Part title="Your account">
        <ul>
          <li>Keep your password to yourself. What’s done with your account counts as done by you.</li>
          <li>A guest account lives only in the browser you made it in: log out or clear the browser, and you can’t get back in, unless you saved it with an email or Google first.</li>
          <li>Don’t pretend to be someone else.</li>
        </ul>
      </Part>

      <Part title="What’s yours">
        <p>
          Your tasks, messages and files belong to you. You let us store them, and show them to the people you share them with, only so
          the app can work. Upload only what you’re allowed to share.
        </p>
      </Part>

      <Part title="Teams">
        <ul>
          <li>A team’s owner decides who’s in it, gives the tasks, and can remove files from them.</li>
          <li>Anyone with a team’s invite link can join while the link is on. Share it with care: the owner can replace it or switch it off.</li>
        </ul>
      </Part>

      <Part title="What’s not allowed">
        <ul>
          <li>Anything against the law, or that threatens, bullies or harasses someone.</li>
          <li>Spam, viruses, or files that aren’t yours to share.</li>
          <li>Trying to get into other people’s accounts or data, or to overload or break the service.</li>
        </ul>
        <p>We may remove such content, or close an account that does this. Where we can, we’ll tell you why.</p>
      </Part>

      <Part title="No promises we can’t keep">
        <ul>
          <li>The app is free and comes “as is”. It can have mistakes, be down, change, or stop one day. If it stops, we’ll try to tell you in good time.</li>
          <li>A reminder can come late or not at all. Don’t rely on it alone for anything important, like medicine or a legal deadline.</li>
          <li>As far as the law allows, we aren’t responsible for losses from using the app, such as lost data or a missed deadline. Nothing here takes away rights the law gives you.</li>
        </ul>
      </Part>

      <Part title="Leaving">
        <p>
          You can stop at any time and delete your account in Settings. What happens to your data then is on the{' '}
          <Link to="/privacy">Privacy page</Link>.
        </p>
      </Part>

      <Part title="The small print">
        <p>These terms follow the laws of {LEGAL.country}. If they change, the date at the top changes too, and we’ll tell you first about anything important.</p>
        {contact && <p>Questions? Write to {contact}.</p>}
      </Part>
    </>
  );
}
