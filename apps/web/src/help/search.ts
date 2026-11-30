// The help's pages and anchors, and the search across all of help (M10-17). One page shows at a
// time, by the anchor: `#<page>` a topic, `#<page>/<section>` a section of it (scrolled to), and
// `#commands/<NAME>` a command's row, which F1 inside a command opens. The search reads the
// manual, the Coming from AutoCAD guide and the command reference, so it finds what the pages say.
import { GUIDE } from '../guide';
import { MANUAL, type ManualPage } from './manual';
import type { CommandReference } from './reference';
import { plainText } from './text';

export type HelpPage = ManualPage | 'commands' | 'keys' | 'autocad';

export interface Route {
  readonly page: HelpPage | 'search';
  /** The section, the command (`#commands/LINE`) or the words searched (`#search/…`). */
  readonly sub?: string;
}

/** The contents, in order. */
export const HELP_PAGES: readonly { page: HelpPage; label: string; href: string }[] = [
  { page: 'home', label: 'Getting started', href: '#' },
  { page: 'workflows', label: 'Workflows', href: '#workflows' },
  { page: 'commands', label: 'Command reference', href: '#commands' },
  { page: 'keys', label: 'Keyboard card', href: '#keys' },
  { page: 'settings', label: 'Settings', href: '#settings' },
  { page: 'files', label: 'Files and formats', href: '#files' },
  { page: 'autocad', label: 'Coming from AutoCAD', href: '#autocad' },
  { page: 'privacy', label: 'Privacy', href: '#privacy' },
];

const PAGES = new Set<string>([...HELP_PAGES.map((p) => p.page), 'search']);

/** The page and section an anchor names; an unknown one is the first page. */
export function routeOf(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const slash = path.indexOf('/');
  const page = slash < 0 ? path : path.slice(0, slash);
  const sub = slash < 0 ? '' : decodeURIComponent(path.slice(slash + 1));
  if (!PAGES.has(page)) return { page: 'home' };
  return sub === '' ? { page: page as Route['page'] } : { page: page as Route['page'], sub };
}

/** A guide section's anchor, from its title. */
export const sectionId = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export interface SearchResult {
  readonly href: string;
  readonly title: string;
  /** The topic it is in. */
  readonly topic: string;
  /** The words around what was found. */
  readonly snippet: string;
}

interface Entry {
  readonly href: string;
  readonly title: string;
  readonly topic: string;
  /** Searched, but not shown: names and aliases. */
  readonly names: readonly string[];
  /** The text, a paragraph each, as the page shows it. */
  readonly texts: readonly string[];
}

function entries(reference: CommandReference): Entry[] {
  const label = (page: HelpPage) => HELP_PAGES.find((p) => p.page === page)!.label;
  const manual = MANUAL.flatMap((t) =>
    t.sections.map((s): Entry => ({
      href: `#${t.id}/${s.id}`,
      title: s.title,
      topic: t.title,
      names: [],
      texts: [s.intro ?? '', ...s.items].filter(Boolean).map(plainText),
    })),
  );
  const guide = GUIDE.map((s): Entry => ({
    href: `#autocad/${sectionId(s.title)}`,
    title: s.title,
    topic: label('autocad'),
    names: s.items.flatMap((i) => [
      ...(i.commands ?? []).flatMap((c) => [c.name, ...(c.aliases ?? [])]),
      ...(i.keys ?? []).map((k) => k.key),
    ]),
    texts: s.items.map((i) => i.text),
  }));
  const commands = reference.sections.flatMap((s) =>
    s.commands.map((c): Entry => ({
      href: `#commands/${c.id}`,
      title: c.title,
      topic: label('commands'),
      names: [...c.names, ...c.aliases, ...c.keys],
      texts: [c.description ?? '', plainText(c.options)].filter(Boolean),
    })),
  );
  return [...manual, ...guide, ...commands];
}

const SNIPPET = 160;

function snippetOf(texts: readonly string[], words: readonly string[]): string {
  const text = texts.find((t) => words.some((w) => t.toLowerCase().includes(w))) ?? texts[0] ?? '';
  if (text.length <= SNIPPET) return text;
  const at = Math.max(0, ...words.map((w) => text.toLowerCase().indexOf(w)).filter((i) => i >= 0));
  // Whole words: from the word the window starts in, up to the last word it ends in.
  const start = Math.max(0, Math.min(at - 40, text.length - SNIPPET));
  const from = start === 0 ? 0 : text.indexOf(' ', start) + 1;
  const to = from + SNIPPET >= text.length ? text.length : text.lastIndexOf(' ', from + SNIPPET);
  return `${from > 0 ? '…' : ''}${text.slice(from, to).trim()}${to < text.length ? ' …' : ''}`;
}

const count = (text: string, word: string): number => text.split(word).length - 1;

/**
 * The places in help that hold every word of `query` (case aside), best first: a command named
 * or aliased by it, then the words in a title, then how often the phrase and the words come in
 * the text.
 */
export function searchHelp(query: string, reference: CommandReference): SearchResult[] {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (phrase === '') return [];
  const words = phrase.split(' ');
  const scored: { result: SearchResult; score: number }[] = [];
  for (const e of entries(reference)) {
    const title = e.title.toLowerCase();
    const names = e.names.map((n) => n.toLowerCase());
    const text = e.texts.join('\n').toLowerCase();
    const found = (w: string) =>
      title.includes(w) || text.includes(w) || names.some((n) => n.startsWith(w));
    if (!words.every(found)) continue;
    let score = names.includes(phrase) ? 50 : 0;
    if (title.includes(phrase)) score += 12;
    for (const w of words) if (title.includes(w)) score += 4;
    score += Math.min(10, count(text, phrase) * 2);
    for (const w of words) score += Math.min(5, count(text, w));
    scored.push({
      result: { href: e.href, title: e.title, topic: e.topic, snippet: snippetOf(e.texts, words) },
      score,
    });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.result);
}
