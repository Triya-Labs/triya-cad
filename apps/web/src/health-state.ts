// The drawing health report of the drawing on screen (M11-15, H-002; PRD FR-Z4 "on open and on
// demand"), worked out whether or not the Health palette shows, so that its rail button can count
// the problems and a drawing that opens with some says so. The palette shows the same report.
//
// The file's facts come from the I/O worker; the report sets them against the app's fonts and
// patterns (`healthReport`). The purge counts and the drawing checks are asked of the drawing's
// engine: at once while the palette shows, and again 300 ms after edits settle (its fixes answer
// at once). While it does not, they wait for the drawing's first frame and then 2 s, and again 2 s
// after edits settle, and never start while the drawing saves: the checks walk the whole drawing
// in its engine (0.4 s for the checks and 0.3 s for the purge counts at 100k objects), and a
// drafter who opens a drawing and saves it at once, or is at work in it, should not wait for a
// report nobody is reading (the save of bench-100k grew 0.6 s when they were asked as it opened,
// PRD §12 T5).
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
import { whenRegistered } from './canvas/registry';
import type { DeviceFonts } from './local-fonts';
import { whenNotSaving } from './saving';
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

/** How long the asks wait at most for a drawing's canvas to draw its first frame. */
const FIRST_FRAME_WAIT_MS = 10_000;

/** Resolves once drawing `doc`'s canvas has drawn its first frame, or when it is not drawn soon. */
function firstFrame(doc: number, block: string): Promise<void> {
  return whenRegistered(doc, block, FIRST_FRAME_WAIT_MS).then((c) => {
    if (!c || c.canvas.dataset['drawn'] !== undefined) return;
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, FIRST_FRAME_WAIT_MS);
      c.canvas.addEventListener(
        'framedrawn',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  });
}

/**
 * A whole-drawing question of the engine, asked once `ready`, after `firstMs`, and again
 * `settleMs` after edits settle.
 */
function useEngineAnswer<T>(
  doc: OpenDocument | undefined,
  ask: (doc: number) => Promise<T | undefined>,
  timing: {
    readonly ready: boolean;
    /** Not while the drawing saves: nobody is reading the answer. */
    readonly quiet: boolean;
    readonly firstMs: number;
    readonly settleMs: number;
  },
): T | undefined {
  const [answer, setAnswer] = useState<{ doc: number; value: T }>();
  const id = doc?.id;
  const known = answer !== undefined && answer.doc === id;
  const { ready, quiet } = timing;
  const delay = known ? timing.settleMs : timing.firstMs;
  useEffect(() => {
    if (id === undefined || !ready) return;
    let live = true;
    const timer = setTimeout(
      () =>
        void (quiet ? whenNotSaving(id) : Promise.resolve())
          .then(() => (live ? ask(id) : undefined))
          .then(
            (v) => {
              if (live && v) setAnswer({ doc: id, value: v });
            },
            () => {},
          ),
      delay,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // A change of the settling delay alone (the palette shown or not) would ask again for
    // nothing; the first ask's delay changing (the palette opened before it) asks sooner.
  }, [id, doc?.revision, ready, known ? 0 : delay]);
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
  // Each drawing whose canvas has drawn: the asks with the palette not shown wait for it.
  const [drawn, setDrawn] = useState<ReadonlySet<number>>(() => new Set());
  const id = doc?.id;
  const block = doc?.block;
  useEffect(() => {
    if (id === undefined || block === undefined || drawn.has(id)) return;
    let live = true;
    void firstFrame(id, block).then(() => {
      if (live) setDrawn((d) => new Set(d).add(id));
    });
    return () => {
      live = false;
    };
  }, [id, block, drawn]);
  const timing = {
    ready: shown || (id !== undefined && drawn.has(id)),
    quiet: !shown,
    firstMs: shown ? 0 : HEALTH_HIDDEN_SETTLE_MS,
    settleMs: shown ? HEALTH_SHOWN_SETTLE_MS : HEALTH_HIDDEN_SETTLE_MS,
  };
  const checks = useEngineAnswer(doc, healthChecks, timing);
  const purge = useEngineAnswer(doc, purgeHealth, timing);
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
