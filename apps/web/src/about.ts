// The About dialog's content (M9-07): the third-party components the app ships and the notice of
// the PlaneGCS solver module. Both are read from the repository's own files at build time, so the
// dialog says what ATTRIBUTION.md and packages/constraints/wasm/NOTICE.md say and cannot drift
// from them: PlaneGCS's LGPL-2.1+ and Eigen's MPL-2.0 ask for the notice and the way to the
// source wherever the module is distributed, and the app is where it is distributed. Every
// shipped component's full licence text (M10-09: MIT, BSD and Apache-2.0 ask for its copyright
// and permission notice with every copy) comes from a generated file, loaded when first shown.
//
// Pure: the parsing is tested in Node (apps/web/test/about.test.ts).
import attribution from '../../../ATTRIBUTION.md?raw';
import solverNotice from '../../../packages/constraints/wasm/NOTICE.md?raw';

/** A run of a line's text: plain, bold, code or a link (its own URL as its text). */
export type Inline =
  | { readonly kind: 'text' | 'strong' | 'code'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string };

/** A row of ATTRIBUTION.md's table, its cells as written (Markdown). */
export interface AttributionRow {
  readonly component: string;
  readonly use: string;
  readonly licence: string;
  readonly source: string;
}

export type NoticeBlock =
  | { readonly kind: 'heading'; readonly inlines: readonly Inline[] }
  | { readonly kind: 'paragraph'; readonly inlines: readonly Inline[] }
  | { readonly kind: 'list'; readonly items: readonly (readonly Inline[])[] };

// `**bold**`, `` `code` `` and bare http(s) URLs: all the Markdown the two files use in prose.
const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|(https?:\/\/[^\s<>]+)/g;
// A sentence's punctuation after a URL is not part of it.
const URL_TAIL = /[.,;:)]+$/;

/** The runs of `s`: bold, code and bare links read, the rest kept as plain text. */
export function inlineMarkdown(s: string): Inline[] {
  const out: Inline[] = [];
  const text = (t: string) => {
    if (t === '') return;
    const last = out.at(-1);
    if (last?.kind === 'text') out[out.length - 1] = { kind: 'text', text: last.text + t };
    else out.push({ kind: 'text', text: t });
  };
  let at = 0;
  for (const m of s.matchAll(INLINE)) {
    text(s.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1] !== undefined) out.push({ kind: 'strong', text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: 'code', text: m[2] });
    else {
      const url = m[3]!.replace(URL_TAIL, '');
      out.push({ kind: 'link', text: url, href: url });
      at = m.index + url.length;
    }
  }
  text(s.slice(at));
  return out;
}

/** The rows of ATTRIBUTION.md's table (Component, Use, License, Source), the header left out. */
export function attributionRows(md: string): AttributionRow[] {
  const rows: AttributionRow[] = [];
  for (const line of md.split('\n')) {
    // Table rows start with "| "; the separator row "|---|" does not.
    if (!line.startsWith('| ')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    const [component = '', use = '', licence = '', source = ''] = cells;
    if (component === 'Component') continue;
    rows.push({ component, use, licence, source });
  }
  return rows;
}

// ATTRIBUTION.md says so in a row's Use column when the component is not in the app.
const NOT_SHIPPED = /not shipped|dev only|CI only/;

/** The components the app ships: ATTRIBUTION.md's rows but tooling, tests and CI. */
export function shippedComponents(md: string): AttributionRow[] {
  return attributionRows(md).filter((r) => !NOT_SHIPPED.test(r.use));
}

/** A notice's headings, paragraphs (lines joined) and "- " lists. */
export function noticeBlocks(md: string): NoticeBlock[] {
  const blocks: NoticeBlock[] = [];
  let paragraph: string[] = [];
  let items: string[] = [];
  const flush = () => {
    if (paragraph.length > 0)
      blocks.push({ kind: 'paragraph', inlines: inlineMarkdown(paragraph.join(' ')) });
    if (items.length > 0) blocks.push({ kind: 'list', items: items.map(inlineMarkdown) });
    paragraph = [];
    items = [];
  };
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (line === '') flush();
    else if (line.startsWith('#')) {
      flush();
      blocks.push({ kind: 'heading', inlines: inlineMarkdown(line.replace(/^#+\s*/, '')) });
    } else if (line.startsWith('- ')) {
      if (paragraph.length > 0) flush();
      items.push(line.slice(2));
    } else if (items.length > 0) items[items.length - 1] += ` ${line}`;
    else paragraph.push(line);
  }
  flush();
  return blocks;
}

/** What the About dialog lists under Third-party software. */
export const ABOUT_COMPONENTS: readonly AttributionRow[] = shippedComponents(attribution);

/** The PlaneGCS module's notice, as the About dialog shows it. */
export const SOLVER_NOTICE: readonly NoticeBlock[] = noticeBlocks(solverNotice);

/** Where Triya's own source and licence are. */
export const SOURCE_URL = 'https://github.com/shubhs650/triya-cad-2d';
export const LICENSE_URL = `${SOURCE_URL}/blob/main/LICENSE`;

/** The MPL-2.0's text (Eigen's licence; the module ships no copy of its own). */
export const MPL_URL = 'https://mozilla.org/MPL/2.0/';

/** A shipped component's licence texts (`third-party-licences.json`, M10-09). */
export interface ComponentLicence {
  /** Its ATTRIBUTION.md cell, as written. */
  readonly component: string;
  /** Each file: its path, or its npm package and version with the file's name. */
  readonly texts: readonly { readonly name: string; readonly text: string }[];
}

/**
 * Every shipped component's full licence texts, generated from ATTRIBUTION.md, the vendored
 * sources and the installed packages by scripts/licence-texts.ts (`pnpm licences:build`). The
 * dialog loads them when one is first shown: they are about 120 KB.
 */
export const loadLicences = (): Promise<readonly ComponentLicence[]> =>
  import('./third-party-licences.json').then((m) => m.default);

/** A component's name as ATTRIBUTION.md's first cell gives it, the notes after it left out. */
export function shortName(cell: string): string {
  const name = inlineMarkdown(cell)
    .map((r) => r.text)
    .join('');
  return name.split(/ \(|;/)[0]!.trim();
}

const RULE = '-'.repeat(72);

/** The text the dialog shows for `component` (its cell): each file under its name. */
export function licenceTextOf(
  licences: readonly ComponentLicence[],
  component: string,
): string | undefined {
  const entry = licences.find((l) => l.component === component);
  return entry?.texts.map((t) => `${t.name}\n\n${t.text}`).join(`\n${RULE}\n\n`);
}

/**
 * Whether the About dialog is open, and what ABOUT waits for (it to close). Tools > About and
 * ABOUT at the command line open the same dialog.
 */
export function createAboutDialog() {
  let open = false;
  let waiting: (() => void)[] = [];
  const listeners = new Set<() => void>();
  const set = (o: boolean) => {
    open = o;
    for (const l of listeners) l();
  };
  return {
    get: (): boolean => open,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** Shows the dialog; resolves when it closes. */
    show(): Promise<void> {
      if (!open) set(true);
      return new Promise((resolve) => waiting.push(resolve));
    },
    close() {
      if (open) set(false);
      const done = waiting;
      waiting = [];
      for (const d of done) d();
    },
  };
}

export const aboutDialog = createAboutDialog();
