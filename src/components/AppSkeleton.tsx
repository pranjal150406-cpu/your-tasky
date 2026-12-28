import { ArrowUpDown, Bell, ListFilter, Menu, Search, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useBoxWidth } from '../hooks/useBoxWidth';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { teamsBefore } from '../hooks/useTeams';
import { MENU_WIDTH, menuWasSmall, PHONE, savedLook, savedSort, savedView } from '../services/lastPage';
import { write } from '../services/storage';
import { againOffered, tourMemory } from '../services/tour';
import type { User } from '../types';
import { greeting } from '../utils/dates';
import { filtersStatus, sortOptions } from '../utils/taskFilters';
import ChatPage from './ChatPage';
import DayTop from './DayTop';
import FilterMenu from './FilterMenu';
import GuestBanner from './GuestBanner';
import LookSwitch from './LookSwitch';
import { modeOf } from './ModeSwitch';
import PageBody from './PageBody';
import PriorityFilter from './PriorityFilter';
import Sidebar, { VIEWS, type TeamTaskCounts } from './Sidebar';
import { ButtonSoon, DaySkeleton, SettingsSkeleton, TasksSkeleton, TeamPageSkeleton, TeamTasksSkeleton, WordsSoon } from './Skeletons';
import TeamHome from './TeamHome';
import TeamWaiting from './TeamWaiting';
import ThemeToggle from './ThemeToggle';
import TourAgain from './TourAgain';

const nothing = () => {};
const NO_TASKS = { all: 0, today: 0, upcoming: 0, overdue: 0, completed: 0 };
const NO_TEAM_TASKS: TeamTaskCounts = { toDo: 0, overdue: false, waiting: 0, ownsTeam: false, unreadToMe: 0, unreadByMe: 0, unreadDms: 0, unreadChats: 0 };
const NO_DELETES: ReadonlyMap<string, boolean> = new Map();

/** The pages it can stand in for: the app's own, not those from logging in, an invite or a link in an email. */
export const hasShapes = (pathname: string, more: string) => /^\/(settings|team(\/.*)?)?$/.test(pathname) && !/[?#&](code|access_token|token_hash)=/.test(more);

/**
 * The app while it's still opening (asked by the user 28 Dec 2026, for slow internet; before, a circle turned on an
 * empty page). Who's logged in is asked at the server first. But whose login is kept in this browser is known (`user`),
 * and also which page they were on: so that page stands here already, with its colours, the left bar and their name, and
 * shapes of what's coming. The left bar's pages can be opened already; the rest has to wait for the server. (If it says
 * the login has ended, the log-in page comes.)
 */
export default function AppSkeleton({ user }: { user: User }) {
  const { pathname, search } = useLocation();
  const [view, setView] = useState(savedView);
  const [now] = useState(() => new Date());
  const isMobile = useMediaQuery(PHONE);
  const small = !isMobile && menuWasSmall();
  useBoxWidth(MENU_WIDTH);

  const mode = modeOf(pathname);
  const settings = pathname.endsWith('/settings');
  const [, , page = '', part] = pathname.split('/'); // "/team/<page>/<part>"
  const list = page === 'to-me' || page === 'by-me';
  const team = mode === 'team' && !settings && page !== '' && !list && page !== 'chats'; // a team's own page
  const before = teamsBefore(user.id);
  const chat = /[?&]chat=/.test(search) ? 'tasks' : /[?&]dm=/.test(search) ? 'people' : null;
  const chats = mode === 'team' && !settings && (page === 'chats' || chat !== null);
  const dayPage = mode === 'personal' && !settings && view !== 'all' ? view : null;
  const look = savedLook();
  const dayTop = dayPage !== null && look === 'list';
  const title = VIEWS.find((v) => v.id === view)!.label;
  const day = (style: Intl.DateTimeFormatOptions) => now.toLocaleDateString(undefined, style);

  const heading = (title: ReactNode, text: ReactNode) => (
    <>
      <h1>{title}</h1>
      <p className="muted">{text}</p>
    </>
  );

  return (
    <div className={`app-shell opening ${small ? 'menu-small' : ''}`} data-page={dayPage ?? undefined} data-look={dayPage ? look : undefined}>
      <Sidebar
        user={user}
        mode={mode}
        view={view}
        counts={NO_TASKS}
        teams={null}
        teamsBefore={before}
        onNewTeam={nothing}
        teamCounts={NO_TEAM_TASKS}
        open={false}
        small={small}
        onSettings={settings}
        settingsPath={mode === 'team' ? '/team/settings' : '/settings'}
        onSelect={(v) => {
          setView(v);
          write('view', v);
        }}
        onClose={nothing}
        onSignOut={nothing}
        bell={
          <span className="bell-btn">
            <Bell size={18} />
          </span>
        }
        tour={againOffered(tourMemory(user.id), now.getTime()) ? <TourAgain onPress={nothing} small={small} /> : undefined}
      />
      <ThemeToggle className="page-theme" />
      <main className="main" inert>
        <header className={`page-header ${dayTop ? 'only-greeting' : ''}`}>
          {isMobile && (
            <span className="icon-btn menu-btn">
              <Menu size={20} />
            </span>
          )}
          <div className="page-heading">
            <p className="eyebrow">
              {greeting()}, {user.name.split(' ')[0]}
              {!(dayTop && view === 'today') && <span className="eyebrow-date"> · {day({ weekday: 'long', month: 'long', day: 'numeric' })}</span>}
            </p>
            {settings
              ? heading('Settings', 'Your profile, the look, notifications, privacy and your account')
              : list
                ? heading(page === 'to-me' ? 'Given to me' : 'Tasks I gave', <WordsSoon w={9} />)
                : team
                  ? heading(<WordsSoon w={7} />, <WordsSoon w={10} />)
                  : mode === 'team'
                    ? heading('Team mode', 'Give tasks to friends, they do them, you check them.')
                    : !dayPage
                      ? heading(<WordsSoon w={9} />, <WordsSoon w={8} />)
                      : !dayTop &&
                        heading(
                          title,
                          <>
                            {view === 'today' && <span className="heading-date">{day({ weekday: 'short', month: 'short', day: 'numeric' })} · </span>}
                            <WordsSoon w={11} />
                          </>,
                        )}
          </div>
          {dayPage && <LookSwitch look={look} onLook={nothing} />}
          {mode === 'personal' && !settings && !dayPage && <ButtonSoon text="New task" />}
          {mode === 'team' && !settings && !page && Boolean(before?.n) && <ButtonSoon text="New team" />}
          {page === 'by-me' && before?.owns && <ButtonSoon text="Give a task" />}
        </header>

        {mode === 'personal' && !settings && (
          <div className="toolbar sk-soon">
            <div className="search">
              <Search size={16} />
              <input placeholder="Search tasks" readOnly />
            </div>
            <div className="toolbar-group">
              {filtersStatus(view) && <FilterMenu label="" icon={<ListFilter size={18} />} value="any" active={false} onChange={nothing} options={[{ value: 'any', label: 'Any status' }]} />}
              <PriorityFilter value="any" onChange={nothing} />
              <FilterMenu label="" icon={<ArrowUpDown size={18} />} value={savedSort()} active={savedSort() !== 'due'} onChange={nothing} options={sortOptions(view)} />
            </div>
            {view === 'completed' && (
              <span className="btn btn-danger-ghost bulk-delete">
                <Trash2 size={16} />
              </span>
            )}
          </div>
        )}
        {user.isGuest && !settings && <GuestBanner />}

        {settings ? (
          <SettingsSkeleton />
        ) : list ? (
          <PageBody>
            <section className="team-tasks">
              <TeamTasksSkeleton filters={page === 'by-me' ? 3 : 2} />
            </section>
          </PageBody>
        ) : team ? (
          <TeamPageSkeleton members={part === 'members'} />
        ) : mode === 'team' ? (
          <TeamHome
            user={user}
            teams={null}
            teamsBefore={before?.n ?? null}
            waiting={<TeamWaiting user={user} tasks={null} chats={null} now={now} onTask={nothing} onTaskChat={nothing} onChat={nothing} />}
            onNewTeam={nothing}
            onEditName={nothing}
          />
        ) : (
          <>
            {dayPage && dayTop && <DayTop view={dayPage} title={title} tasks={[]} now={now} loading goTo={() => undefined} />}
            <div className="task-area">{dayPage ? <DaySkeleton key={view} view={dayPage} look={look} /> : <TasksSkeleton />}</div>
          </>
        )}
      </main>
      {chats && (
        <div className="sk-chats" inert>
          <ChatPage
            opening
            open={null}
            coming={chat}
            tasks={[]}
            tasksLoading
            where={page === 'to-me' ? 'Given to me' : page === 'by-me' ? 'Tasks I gave' : team ? '\u00a0' : 'Tasks in all your teams'}
            showTeam={!team}
            dms={null}
            dmError=""
            user={user}
            onPickTask={nothing}
            onPickDm={nothing}
            onStartDm={async () => {}}
            ownedTeams={[]}
            onCloseChat={nothing}
            closeChatLabel="Back"
            onLeave={nothing}
            leaveLabel="Back"
            deletedMessages={NO_DELETES}
            onDeleteMessage={nothing}
            onDeleteDm={nothing}
            deleteError=""
            onTaskStatus={async () => {}}
          />
        </div>
      )}
      <p className="sr-only" role="status">
        Opening Your Tasky…
      </p>
    </div>
  );
}
