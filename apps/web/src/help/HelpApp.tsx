// The help pages (M10-04): Triya's own help site, built with the app (`/help/`, a page of its own
// that the service worker keeps offline) and opened in a tab of its own by F1, HELP, Tools > Help
// > Help and the start screen, as AutoCAD 2024 opens its help in the browser. One page with a
// topic per anchor: Getting started (#), the command reference (#commands, #commands/<NAME> for a
// command's row: what F1 opens inside a command), the keyboard card (#keys), Coming from AutoCAD
// (#autocad) and Privacy (#privacy). The reference is docs/COMMANDS.md as it was built, the card
// the keyboard map's defaults and the guide the start screen's, so the pages cannot drift from the
// app.
import {
  Fragment,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import COMMANDS_MD from '../../../../docs/COMMANDS.md?raw';
import { GUIDE } from '../guide';
import { BROWSER_KEYS, KEY_ACTIONS } from '../keymap';
import { RIBBON_TABS } from '../ribbon/ribbon.config';
import { descriptionOf } from '../ribbon/tooltips';
import { aliasCard, keyboardCard } from './keyboard';
import { commandReference, topicOf, type Availability, type ReferenceCommand } from './reference';

const REFERENCE = commandReference(COMMANDS_MD, RIBBON_TABS, descriptionOf);

type Page = 'home' | 'commands' | 'keys' | 'autocad' | 'privacy';

interface Route {
  readonly page: Page;
  /** The command row asked for (`#commands/LINE`). */
  readonly command?: string;
}

const TOPICS: readonly { page: Page; label: string; href: string }[] = [
  { page: 'home', label: 'Getting started', href: '#' },
  { page: 'commands', label: 'Command reference', href: '#commands' },
  { page: 'keys', label: 'Keyboard card', href: '#keys' },
  { page: 'autocad', label: 'Coming from AutoCAD', href: '#autocad' },
  { page: 'privacy', label: 'Privacy', href: '#privacy' },
];

/** The topic an anchor names; an unknown one is the first page. */
export function routeOf(hash: string): Route {
  const [page = '', command] = hash.replace(/^#\/?/, '').split('/');
  if (page === 'commands')
    return command ? { page, command: decodeURIComponent(command) } : { page };
  if (page === 'keys' || page === 'autocad' || page === 'privacy') return { page };
  return { page: 'home' };
}

const subscribe = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};

export function HelpApp() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const route = routeOf(hash);
  const title = TOPICS.find((t) => t.page === route.page)!.label;
  useEffect(() => {
    document.title = route.page === 'home' ? 'Triya CAD 2D Help' : `${title} - Triya CAD 2D Help`;
    if (route.command === undefined) window.scrollTo(0, 0);
  }, [route.page, route.command, title]);
  return (
    <div className="help">
      <header className="help-header">
        <h1>Triya CAD 2D Help</h1>
        <p>
          v{__APP_VERSION__} · <a href="/">Open Triya</a>
        </p>
      </header>
      <div className="help-body">
        <nav aria-label="Help topics" className="help-nav">
          <ul>
            {TOPICS.map((t) => (
              <li key={t.page}>
                <a href={t.href} aria-current={t.page === route.page ? 'page' : undefined}>
                  {t.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <main className="help-main">
          {route.page === 'home' && <GettingStarted />}
          {route.page === 'commands' && <Commands selected={route.command} />}
          {route.page === 'keys' && <KeyboardCard />}
          {route.page === 'autocad' && <ComingFromAutoCad />}
          {route.page === 'privacy' && <Privacy />}
        </main>
      </div>
      <footer className="help-footer">
        Triya CAD 2D, an Open Engineering Tools app, MIT licence. These pages are part of the app
        and open offline.
      </footer>
    </div>
  );
}

/** Text with `inline code`, as COMMANDS.md and the guide write it. */
function Inline({ text }: { text: string }) {
  const parts = text.split('`');
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? <code key={i}>{p}</code> : <Fragment key={i}>{p}</Fragment>,
      )}
    </>
  );
}

const Key = ({ k }: { k: string }) => <kbd>{k}</kbd>;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function GettingStarted() {
  return (
    <>
      <h2>Getting started</h2>
      <p>
        Triya CAD 2D is 2D drafting in the browser: it opens DXF and DWG drawings, works the way
        AutoCAD does, and saves DXF. Everything happens on this device.
      </p>
      <Section title="Open and save">
        <ul>
          <li>
            Open a drawing with Open drawing… on the start screen, <Key k="Ctrl+O" />, or drop DXF
            and DWG files on the window. New drawing starts from a template.
          </li>
          <li>
            <Key k="Ctrl+S" /> saves as AutoCAD 2018 DXF (AC1032). In Chrome and Edge the file is
            saved in place; in Firefox and Safari it is downloaded. A drawing opened from a DWG or
            an older DXF is saved as a new .dxf.
          </li>
          <li>Unsaved work is autosaved in the browser and offered back if the page closes.</li>
        </ul>
      </Section>
      <Section title="The command line">
        <ul>
          <li>
            Type a command or its alias (<code>L</code> for LINE) and press <Key k="Enter" /> or{' '}
            <Key k="Space" />. The command asks its prompts there; the options in square brackets
            are taken by typing their capital letters.
          </li>
          <li>
            <Key k="Esc" /> cancels. <Key k="Enter" /> at <code>Command:</code> repeats the last
            command. <Key k="↑" /> and <Key k="↓" /> recall what you typed, <Key k="F2" /> shows the
            history.
          </li>
          <li>
            Dynamic Input (<Key k="F12" />) shows the prompt and its fields at the cursor.{' '}
            <Key k="Ctrl+K" /> finds any command, setting or action by name.
          </li>
          <li>
            Commands marked transparent in the command reference run inside another one with an
            apostrophe: <code>&apos;ZOOM</code>.
          </li>
        </ul>
      </Section>
      <Section title="Drawing precisely">
        <ul>
          <li>
            Object snaps (<Key k="F3" />
            ), Ortho (<Key k="F8" />
            ), Polar tracking (
            <Key k="F10" />) and object snap tracking (<Key k="F11" />) are on the status bar.
            Shift+right-click at a point prompt opens the object snap menu.
          </li>
          <li>
            Points are typed as <code>x,y</code>, <code>@dx,dy</code> relative to the last point or{' '}
            <code>@distance&lt;angle</code>.
          </li>
        </ul>
      </Section>
      <Section title="Selecting">
        <ul>
          <li>
            Click an object to select it. Drag left to right for a window (objects inside it), right
            to left for a crossing (objects it touches). Shift+click removes, <Key k="Ctrl+A" />{' '}
            selects everything.
          </li>
          <li>
            Selected objects show grips; the Properties palette (<Key k="Ctrl+1" />) edits them.
          </li>
        </ul>
      </Section>
      <Section title="Plotting">
        <ul>
          <li>
            PLOT (<Key k="Ctrl+P" />) plots the model or a layout to PDF, with page setups and your
            own .ctb and .stb plot style tables.
          </li>
        </ul>
      </Section>
      <Section title="Getting help">
        <ul>
          <li>
            Press <Key k="F1" /> while a command runs to see it in the{' '}
            <a href="#commands">command reference</a>; F1 at <code>Command:</code>, HELP or Tools
            &gt; Help &gt; Help open these pages.
          </li>
          <li>
            The <a href="#keys">keyboard card</a> lists the shortcut keys and the aliases of the
            everyday commands, and <a href="#autocad">Coming from AutoCAD</a> what is the same and
            what differs.
          </li>
        </ul>
      </Section>
    </>
  );
}

const AVAILABILITY: Readonly<Record<Availability, string>> = {
  available: 'Available',
  partial: 'Partly available',
  planned: 'Not yet available',
};

function matches(c: ReferenceCommand, query: string): boolean {
  const q = query.trim().toUpperCase();
  if (q === '') return true;
  return (
    c.names.some((n) => n.includes(q)) ||
    c.title.toUpperCase().includes(q) ||
    c.aliases.some((a) => a.startsWith(q)) ||
    (c.description?.toUpperCase().includes(q) ?? false) ||
    c.options.toUpperCase().includes(q)
  );
}

function Commands({ selected }: { selected: string | undefined }) {
  const [query, setQuery] = useState('');
  // A topic asked for (F1 inside a command) is shown whatever was searched before: the row of any
  // of its names (F1 in DCLINEAR shows DIMCONSTRAINT's, its anchor taking the row's name), or the
  // rows found by the name for a command the reference has not.
  useEffect(() => {
    if (selected === undefined) return;
    const topic = topicOf(REFERENCE, selected);
    if (topic === undefined) {
      setQuery(selected);
      return;
    }
    setQuery('');
    if (topic !== selected) window.history.replaceState(null, '', `#commands/${topic}`);
    requestAnimationFrame(() =>
      document.getElementById(`cmd-${topic}`)?.scrollIntoView({ block: 'start' }),
    );
  }, [selected]);
  const sections = useMemo(
    () =>
      REFERENCE.sections
        .map((s) => ({ ...s, commands: s.commands.filter((c) => matches(c, query)) }))
        .filter((s) => s.commands.length > 0),
    [query],
  );
  const count = sections.reduce((n, s) => n + s.commands.length, 0);
  const current = selected === undefined ? undefined : topicOf(REFERENCE, selected);
  return (
    <>
      <h2>Command reference</h2>
      <p>
        Every command of Triya with its aliases, keys and options. Type a command or its alias at
        the command line; press <Key k="F1" /> while it runs to come back here.
      </p>
      <div className="help-search">
        <input
          type="search"
          aria-label="Search commands"
          placeholder="Search commands, aliases or words"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span role="status">{query.trim() === '' ? '' : `${count} found`}</span>
      </div>
      {sections.map((s) => (
        <section key={s.id} aria-label={s.title} className="help-commands">
          <h3>{s.title}</h3>
          {s.commands.map((c) => (
            <CommandEntry key={c.id} c={c} current={c.id === current} />
          ))}
        </section>
      ))}
      {REFERENCE.excluded.length > 0 && query.trim() === '' && (
        <Section title="Not in Triya">
          <p>Left out on purpose: {REFERENCE.excluded.join(', ')}.</p>
        </Section>
      )}
    </>
  );
}

function CommandEntry({ c, current }: { c: ReferenceCommand; current: boolean }) {
  return (
    <article
      id={`cmd-${c.id}`}
      aria-label={c.title}
      aria-current={current ? 'true' : undefined}
      className="help-command"
    >
      <h4>
        {c.title}
        {c.transparent && <span className="help-badge">transparent</span>}
        <span className={`help-status help-status-${c.availability}`}>
          {AVAILABILITY[c.availability]}
        </span>
      </h4>
      {c.description && <p>{c.description}</p>}
      <dl>
        {(c.aliases.length > 0 || c.keys.length > 0) && (
          <>
            <dt>Aliases and keys</dt>
            <dd>
              {[
                ...c.aliases.map((a) => <code key={a}>{a}</code>),
                ...c.keys.map((k) => <Key key={k} k={k} />),
              ].map((n, i) => (
                <Fragment key={i}>
                  {i > 0 && ', '}
                  {n}
                </Fragment>
              ))}
            </dd>
          </>
        )}
        {c.options !== '' && (
          <>
            <dt>Options</dt>
            <dd>
              <Inline text={c.options} />
            </dd>
          </>
        )}
        {c.ribbon.length > 0 && (
          <>
            <dt>On the ribbon</dt>
            <dd>{c.ribbon.join('; ')}</dd>
          </>
        )}
      </dl>
    </article>
  );
}

function KeyboardCard() {
  const groups = keyboardCard(KEY_ACTIONS, BROWSER_KEYS);
  const aliases = aliasCard(REFERENCE);
  return (
    <>
      <h2>Keyboard card</h2>
      <p className="help-no-print">
        Triya’s default keys, as AutoCAD’s. Change them in Keyboard Shortcuts and the aliases in
        Edit Aliases (Tools &gt; Customization).{' '}
        <button type="button" onClick={() => window.print()}>
          Print
        </button>
      </p>
      <div className="help-card">
        {groups.map((g) => (
          <section key={g.group} aria-label={g.group}>
            <h3>{g.group === 'Temporary Override' ? 'Temporary overrides (hold)' : g.group}</h3>
            <table>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.label}>
                    <td>
                      {r.keys.map((k, i) => (
                        <Fragment key={k.key}>
                          {i > 0 && ' '}
                          <Key k={k.key} />
                          {k.browser && (
                            <span title="In the installed app; a browser tab keeps it">†</span>
                          )}
                        </Fragment>
                      ))}
                    </td>
                    <td>{r.label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        <section aria-label="Command aliases">
          <h3>Command aliases</h3>
          <table>
            <tbody>
              {aliases.map((a) => (
                <tr key={a.command}>
                  <td>
                    <code>{a.aliases.join(', ')}</code>
                  </td>
                  <td>{a.command}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <p className="help-note">
        † A browser tab keeps these keys for itself; they reach Triya in the installed app.
      </p>
    </>
  );
}

function ComingFromAutoCad() {
  return (
    <>
      <h2>Coming from AutoCAD</h2>
      {GUIDE.map((s) => (
        <Section key={s.title} title={s.title}>
          <ul>
            {s.items.map((i) => (
              <li key={i.text}>
                <p>{i.text}</p>
                {(i.commands || i.keys) && (
                  <p className="help-terms">
                    {i.commands?.map((c) => (
                      <a key={c.name} href={`#commands/${REFERENCE_ID.get(c.name) ?? ''}`}>
                        <code>
                          {c.name}
                          {c.aliases?.length ? ` (${c.aliases.join(', ')})` : ''}
                        </code>
                      </a>
                    ))}
                    {i.keys?.map((k) => (
                      <span key={k.key}>
                        <Key k={k.key} /> {k.label}
                      </span>
                    ))}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  );
}

/** Each command name's row in the reference, for the guide's links. */
const REFERENCE_ID = new Map(
  REFERENCE.sections.flatMap((s) =>
    s.commands.flatMap((c) => c.names.map((n) => [n, c.id] as const)),
  ),
);

function Privacy() {
  return (
    <>
      <h2>Privacy</h2>
      <p>
        <strong>Drawings never leave this device.</strong> Triya has no account, no cookies and no
        analytics, and it opens, edits, saves and plots your drawings in the browser itself.
      </p>
      <Section title="What goes over the network">
        <ul>
          <li>
            The app itself, when you first open it, and its updates: the service worker checks for a
            new version and offers it; it is never loaded behind your back. Installed, Triya works
            offline.
          </li>
          <li>
            An error report, only if you choose to send one. When something goes wrong Triya offers
            a report and shows all of it before you decide: the error and where in the app it
            happened, your browser and system, the app version and how many objects of each kind the
            drawing holds. Its text is scrubbed of every name and string the drawing holds, and it
            never contains the drawing, its file name or paths. Send Report sends it to{' '}
            <code>report.openengtools.com</code>, which files it as an issue for the developers;
            Don’t Send discards it. Options &gt; System turns the offers off.
          </li>
          <li>
            Links you click (the source code, Open Engineering Tools) open in a tab of their own.
          </li>
        </ul>
        <p>Nothing else: Triya’s tests run the app with the network cut off to keep it so.</p>
      </Section>
      <Section title="What is kept on this device">
        <ul>
          <li>Your settings, aliases and keys, and the recent drawings list.</li>
          <li>Autosaves of unsaved work, offered back when the page closes unexpectedly.</li>
          <li>
            Files you add: fonts, hatch patterns, plot style tables, linetypes, layer states,
            library blocks, reference files and pasted pictures.
          </li>
          <li>The app’s files, so it opens offline.</li>
        </ul>
        <p>
          They are in this browser’s storage for the app (IndexedDB, the origin-private file system
          and the offline cache), which no other site can read. Options &gt; System &gt; Clear all
          local data removes all of it, and the next visit is a first visit.
        </p>
      </Section>
    </>
  );
}
