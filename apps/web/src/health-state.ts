// The drawing health report of the drawing on screen (M11-15, H-002; PRD FR-Z4 "on open and on
// demand"), worked out whether or not the Health palette shows, so that its rail button can count
// the problems and a drawing that opens with some says so. The palette shows the same report.
//
// The file's facts come from the I/O worker; the report sets them against the app's fonts and
// patterns (`healthReport`). The purge counts and the drawing checks are asked of the drawing's
// engine: at once for a drawing shown, and again once its edits settle, after 300 ms while the
// palette shows (its fixes answer at once) and 2 s while it does not, as the checks walk the
// whole drawing in its engine (OVERKILL's plan of every space is 0.4 s at 100k objects) and a
// drafter at work should not wait for a report nobody is reading.
//
// What counts as a problem: `healthProblems` (@triya/io/health).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { HealthChecks, PurgeHealth } from '@triya/engine';
import {
  healthProblems,
  healthReport,
  type HealthProblem,
  type HealthReport,
} from '@triya/io/health';
import { patternLibrary } from '@triya/render';
import type { OpenDocument } from './documents';
import { engines } from './engine/registry';
import { appFontErrors, appFonts } from './fonts';
import type { DeviceFonts } from './local-fonts';
import type { FontStore } from './user-fonts';
import type { ReferenceRow } from './xrefs';

/** How long edits must settle before the engine is asked again, with the palette shown. */
export const HEALTH_SHOWN_SETTLE_MS = 300;
/** The same with the palette not shown. */
export const HEALTH_HIDDEN_SETTLE_MS = 2000;

/** What the Health palette and its rail button show of the drawing on screen. */
export type { HealthProblem } from '@triya/io/health';

export interface DrawingHealth {
  readonly report: HealthReport;
  /** Undefined until the engine answers. */
  readonly checks: HealthChecks | undefined;
  readonly purge: PurgeHealth | undefined;
}

/**
 * The problems in the drawing's report, or undefined until the engine has answered both
 * questions (a count shown before then would change under the drafter).
 */
export function drawingProblems(
  health: DrawingHealth,
  references: readonly ReferenceRow[],
): HealthProblem[] | undefined {
  const { report, checks, purge } = health;
  if (!checks || !purge) return undefined;
  return healthProblems(report, {
    checks,
    purge,
    missingReferences: references.filter((r) => r.status === 'not-found').length,
  });
}

/** The rail button's description of the problems: "2 problems: Units, Missing fonts". */
export function problemsText(problems: readonly HealthProblem[]): string {
  const n = problems.length;
  return `${n} ${n === 1 ? 'problem' : 'problems'}: ${problems.map((p) => p.title).join(', ')}`;
}

/** The notice a drawing with problems opens with: one line. */
export function healthNoticeText(problems: readonly HealthProblem[]): string {
  const titles = problems.map((p) => p.title).join(', ');
  return problems.length === 1
    ? `This drawing has a health problem: ${titles}.`
    : `This drawing has ${problems.length} health problems: ${titles}.`;
}

/** How long the notice on open stays unless dismissed or followed. */
export const HEALTH_NOTICE_MS = 10_000;

/**
 * The notice a drawing shows the first time it is shown with its problems known (FR-Z4 "on
 * open"), once per drawing opened, and not while the palette already shows them.
 */
export function useHealthNotice(
  doc: number | undefined,
  problems: readonly HealthProblem[] | undefined,
  shown: boolean,
): { readonly text: string | undefined; readonly dismiss: () => void } {
  const told = useRef(new Set<number>());
  const [notice, setNotice] = useState<{ doc: number; text: string }>();
  useEffect(() => {
    if (doc === undefined || problems === undefined || told.current.has(doc)) return;
    told.current.add(doc);
    if (problems.length > 0 && !shown) setNotice({ doc, text: healthNoticeText(problems) });
  }, [doc, problems, shown]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(undefined), HEALTH_NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);
  const dismiss = useCallback(() => setNotice(undefined), []);
  // Only over the drawing it is about; the palette shown makes it needless.
  const text = notice && notice.doc === doc && !shown ? notice.text : undefined;
  return { text, dismiss };
}

/** A whole-drawing question of the engine, asked at once and again after edits settle. */
function useEngineAnswer<T>(
  doc: OpenDocument | undefined,
  ask: (doc: number) => Promise<T | undefined>,
  settleMs: number,
): T | undefined {
  const [answer, setAnswer] = useState<{ doc: number; value: T }>();
  const id = doc?.id;
  const known = answer !== undefined && answer.doc === id;
  useEffect(() => {
    if (id === undefined) return;
    let live = true;
    const timer = setTimeout(
      () =>
        void ask(id).then(
          (v) => {
            if (live && v) setAnswer({ doc: id, value: v });
          },
          () => {},
        ),
      known ? settleMs : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `known` and `settleMs` only pick the delay: asking again when they change would be wasted.
  }, [id, doc?.revision]);
  return known ? answer.value : undefined;
}

const purgeHealth = (doc: number) => engines.purgeHealth(doc);
const healthChecks = (doc: number) => engines.healthChecks(doc);

/** The health of the drawing on screen, as the Health palette and its rail button show it. */
export function useDrawingHealth(
  doc: OpenDocument | undefined,
  sources: {
    readonly patternSources: readonly string[];
    readonly fontStore: FontStore;
    readonly deviceFonts: DeviceFonts;
    /** The Health palette shows: the engine is asked sooner after edits. */
    readonly shown: boolean;
  },
): DrawingHealth | undefined {
  const { patternSources, fontStore, deviceFonts, shown } = sources;
  const settle = shown ? HEALTH_SHOWN_SETTLE_MS : HEALTH_HIDDEN_SETTLE_MS;
  const checks = useEngineAnswer(doc, healthChecks, settle);
  const purge = useEngineAnswer(doc, purgeHealth, settle);
  const own = useSyncExternalStore(fontStore.subscribe, fontStore.getSnapshot);
  const device = useSyncExternalStore(deviceFonts.subscribe, deviceFonts.getSnapshot);
  // The same object until the fonts change (FontStore), so the book is loaded once per change.
  const fontSources = fontStore.sources();
  const inlineFonts = checks?.inlineFonts;
  const facts = doc?.opened.facts;
  const report = useMemo(() => {
    if (!facts) return undefined;
    const app = appFonts(fontSources);
    return healthReport(facts, {
      fonts: app.book,
      patterns: patternLibrary(patternSources),
      fontErrors: appFontErrors({
        failed: app.failed,
        own: own.files.map((f) => f.name),
        unreadable: own.unreadable,
        device: device.warnings,
      }),
      installed: device.used,
      ...(inlineFonts && { inlineFonts }),
    });
  }, [facts, patternSources, fontSources, own, device, inlineFonts]);
  return useMemo(() => (report ? { report, checks, purge } : undefined), [report, checks, purge]);
}
