// The help pages (M10-04): Triya's own help site, built with the app (`/help/`, a page of its own
// that the service worker keeps offline) and opened in a browser tab of its own by F1, HELP, Tools
// > Help > Help and the start screen's Learn links, as AutoCAD 2024 opens its help in the browser;
// never a dialog or a pop-up window over the drawing (M10-17). One page with a topic per anchor
// (search.ts): the manual's topics (manual.ts: getting started, workflows, settings, files and
// formats, privacy), the command reference (#commands, #commands/<NAME> for a command's row: what
// F1 opens inside a command), the keyboard card (#keys) and Coming from AutoCAD (#autocad), with
// a search across all of them. The reference is docs/COMMANDS.md as it was built, the card the
// keyboard map's defaults and the guide the start screen's, so the pages cannot drift from the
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
import { MANUAL, type ManualTopic } from './manual';
import { commandReference, topicOf, type Availability, type ReferenceCommand } from './reference';
import { HELP_PAGES, routeOf, searchHelp, sectionId } from './search';
import { richText } from './text';

const REFERENCE = commandReference(COMMANDS_MD, RIBBON_TABS, descriptionOf);

const subscribe = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};

/** The element a section's anchor scrolls to: `#workflows/layers` is `workflows-layers`. */
const anchorId = (page: string, sub: string) => `${page}-${sub}`;

export function HelpApp() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const route = routeOf(hash);
  // The words searched, with the anchor they were typed at: a place asked for afterwards (a
  // link, a search result, F1) shows at once, the search put away.
  const [search, setSearch] = useState({ query: '', at: hash });
  const query = search.at === hash ? search.query : '';
  const searching = query.trim() !== '';
  const title = HELP_PAGES.find((t) => t.page === route.page)?.label ?? 'Search';
  useEffect(() => {
    document.title = route.page === 'home' ? 'Triya CAD Help' : `${title} - Triya CAD Help`;
  }, [route.page, title]);
  useEffect(() => {
    if (route.page === 'commands' && route.sub !== undefined) return; // the reference scrolls
    const to =
      route.sub === undefined ? null : document.getElementById(anchorId(route.page, route.sub));
    if (to) requestAnimationFrame(() => to.scrollIntoView({ block: 'start' }));
    else window.scrollTo(0, 0);
  }, [route.page, route.sub]);
  const topic = MANUAL.find((t) => t.id === route.page);
  return (
    <div className="help">
      <header className="help-header">
        <h1>Triya CAD Help</h1>
        <input
          type="search"
          className="help-search-all"
          aria-label="Search help"
          placeholder="Search help"
          value={query}
          onChange={(e) => setSearch({ query: e.target.value, at: hash })}
        />
        <p>
          v{__APP_VERSION__} · <a href="/">Open Triya</a>
        </p>
      </header>
      <div className="help-body">
        <nav aria-label="Help topics" className="help-nav">
          <ul>
            {HELP_PAGES.map((t) => (
              <li key={t.page}>
                <a
                  href={t.href}
                  aria-current={!searching && t.page === route.page ? 'page' : undefined}
                >
                  {t.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <main className="help-main">
          {searching ? (
            <SearchResults query={query} />
          ) : (
            <>
              {topic && <ManualTopicView topic={topic} />}
              {route.page === 'commands' && <Commands selected={route.sub} />}
              {route.page === 'keys' && <KeyboardCard />}
              {route.page === 'autocad' && <ComingFromAutoCad />}
            </>
          )}
        </main>
      </div>
      <footer className="help-footer">
        Triya CAD, an Open Engineering Tools app, MIT licence. These pages are part of the app and
        open offline.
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

function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section aria-label={title} id={id}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** The manual's markup (text.ts): code, commands linked to the reference, keys, links, bold. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {richText(text).map((t, i) => {
        switch (t.kind) {
          case 'code':
            return <code key={i}>{t.text}</code>;
          case 'command':
            return (
              <a key={i} href={`#commands/${t.text}`}>
                <code>{t.text}</code>
              </a>
            );
          case 'key':
            return <Key key={i} k={t.text} />;
          case 'link':
            return /^https:/.test(t.href!) ? (
              <a key={i} href={t.href} target="_blank" rel="noreferrer">
                {t.text}
              </a>
            ) : (
              <a key={i} href={t.href}>
                {t.text}
              </a>
            );
          case 'bold':
            return <strong key={i}>{t.text}</strong>;
          default:
            return <Fragment key={i}>{t.text}</Fragment>;
        }
      })}
    </>
  );
}

function ManualTopicView({ topic }: { topic: ManualTopic }) {
  return (
    <>
      <h2>{topic.title}</h2>
      <p>
        <Rich text={topic.intro} />
      </p>
      {topic.sections.length > 3 && topic.id !== 'home' && (
        <nav aria-label="On this page" className="help-toc">
          <ul>
            {topic.sections.map((s) => (
              <li key={s.id}>
                <a href={`#${topic.id}/${s.id}`}>{s.title}</a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {topic.sections.map((s) => (
        <Section key={s.id} title={s.title} id={anchorId(topic.id, s.id)}>
          {s.intro && (
            <p>
              <Rich text={s.intro} />
            </p>
          )}
          <ul>
            {s.items.map((item) => (
              <li key={item}>
                <Rich text={item} />
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  );
}

function SearchResults({ query }: { query: string }) {
  const results = useMemo(() => searchHelp(query, REFERENCE), [query]);
  return (
    <>
      <h2>Search</h2>
      <p role="status">
        {results.length === 0
          ? `Nothing found for “${query.trim()}”.`
          : `${results.length} found for “${query.trim()}”.`}
      </p>
      <ol aria-label="Search results" className="help-results">
        {results.slice(0, 50).map((r) => (
          <li key={r.href}>
            <a href={r.href}>
              <strong>{r.title}</strong> <span className="help-result-topic">{r.topic}</span>
            </a>
            <p>{r.snippet}</p>
          </li>
        ))}
      </ol>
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
        <Section key={s.title} title={s.title} id={anchorId('autocad', sectionId(s.title))}>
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
