// The render worker's message loop, kept apart from the worker entry so tests can drive it
// with an in-process endpoint. Messages are handled in order, so a hit test, flush, thumbnail or
// extents request answers after every change, view and frame posted before it.
//
// The drawing's engine also posts each change set it applies straight to the worker, on the
// change port it was handed at init (M2-62): after a click Chromium holds the main thread's
// tasks until its next frame, so the change drawn from there reaches the screen up to a frame
// earlier than the main thread's copy would. Both copies carry the change's number in the
// drawing's change log; one from the port is applied only when it is the next number, so a
// renderer that was linked after the engine applied a change (or replays the log on creation)
// waits for the main thread's copies, which always come, and none is applied twice.

import type { DocumentInit } from '@triya/engine';
import type { Surface } from './canvas2d';
import type {
  ChangeMessage,
  Endpoint,
  HostMessage,
  PreloadMessage,
  WarmMessage,
  WorkerMessage,
} from './protocol';
import {
  RenderSession,
  type FontSources,
  type PreparedDocument,
  type PreparingDocument,
} from './session';
import type { BitmapFactory } from './thumbnail';
import { fitView } from './types';

/**
 * The size of the canvas a warm-up drawing is drawn on (M10-01 part 4c), CSS pixels at one
 * device pixel each: a drawing area's, about.
 */
const WARM_CANVAS = { width: 1280, height: 720 } as const;

export interface ServeOptions {
  /** The surface for the transferred canvas. */
  readonly surfaceOf: (canvas: unknown) => Surface;
  readonly createLayer: () => Surface;
  readonly now?: () => number;
  readonly requestIdle?: (cb: () => void) => void;
  /** `createImageBitmap` by default (thumbnails, M1-22). */
  readonly createBitmap?: BitmapFactory;
}

export function serveRenderer(port: Endpoint<HostMessage, WorkerMessage>, o: ServeOptions): void {
  let session: RenderSession | undefined;
  /** Whether the canvas has a size and a view: what a change from the engine needs to draw. */
  let sized = false;
  let viewed = false;
  /**
   * The document sent on the preload port (M10-01 part 2b), and its model and spatial index,
   * made in the fonts sent with the port as soon as it comes; undefined until then.
   */
  let preloaded:
    { init: DocumentInit; prepared: PreparedDocument; fonts: FontSources | undefined } | undefined;
  let preloading = false;
  /** What the host sent from an `init` that came before the preloaded document, in order. */
  let held: HostMessage[] | undefined;
  /** The warm-up under way (`warm`): its port, and the rounds drawn so far. */
  let warming: { port: { close?(): void }; rounds: number } | undefined;

  const fail = (e: unknown, id?: number): void => {
    const message = e instanceof Error ? e.message : String(e);
    port.postMessage(
      id === undefined ? { type: 'error', message } : { type: 'error', message, id },
    );
  };

  /** A change set from the drawing's engine (M2-62): applied and drawn when it is next. */
  const fromEngine = (m: ChangeMessage): void => {
    try {
      if (!session || m.seq !== session.applied + 1) return;
      session.apply(m.change, m.seq);
      if (sized && viewed) session.frame();
    } catch (e) {
      fail(e);
    }
  };

  /** Ends the warm-up, if one is under way, and says how far it got (`error`: why it stopped). */
  const endWarm = (error?: unknown): void => {
    if (!warming) return;
    const { port: p, rounds } = warming;
    warming = undefined;
    p.close?.();
    port.postMessage({
      type: 'warmed',
      rounds,
      ...(error !== undefined && { error: error instanceof Error ? error.message : String(error) }),
    });
  };

  /**
   * The warm-up port's messages (M10-01 part 4c, DEC-106): each warm-up drawing made as an open
   * makes its drawing (`preload`'s parts), then drawn once on a canvas of its own, as the open's
   * first frame is. Each message is one step: a `preload` that comes meanwhile is taken next.
   */
  const warm = (warmPort: unknown, fonts: FontSources | undefined): void => {
    const p = warmPort as Endpoint<WarmMessage, never> & { start?(): void; close?(): void };
    const w = { port: p, rounds: 0 };
    endWarm();
    warming = w;
    let preparing: PreparingDocument | undefined;
    p.addEventListener('message', ({ data }) => {
      if (warming !== w) return;
      try {
        if ('warmed' in data) {
          endWarm();
          return;
        }
        if ('head' in data) {
          preparing = RenderSession.preparing(data.head, fonts);
          return;
        }
        if (!preparing) throw new Error('render worker got a part of a document before its head');
        if ('entities' in data) {
          preparing.add(data.entities);
          return;
        }
        const { init, prepared } = preparing.finish(data.rest);
        preparing = undefined;
        drawWarm(init, prepared);
        w.rounds++;
      } catch (e) {
        endWarm(e);
      }
    });
    p.start?.();
  };

  /** A warm-up drawing's model space drawn as an open's first frame draws it, then let go. */
  const drawWarm = (init: DocumentInit, prepared: PreparedDocument): void => {
    const block = init.blocks?.find((b) => b.name.toUpperCase() === '*MODEL_SPACE')?.handle;
    if (!block) return;
    const warmed = new RenderSession({
      document: { init, block },
      prepared,
      surface: o.createLayer(),
      createLayer: o.createLayer,
      ...(o.now && { now: o.now }),
      // Nothing is left for idle time: the session is let go after its frame.
      requestIdle: () => undefined,
    });
    const { width, height } = WARM_CANVAS;
    warmed.renderer.resize(width, height, 1);
    const box = warmed.extents();
    warmed.renderer.setView(
      box ? fitView(box, width, height) : { center: { x: 0, y: 0 }, scale: 1 },
    );
    warmed.frame();
  };

  /**
   * The preload port's messages: the document in parts (M10-01 part 2c), whose entities are made
   * as each comes, and its model and spatial index once the rest comes.
   */
  const preload = (port: unknown, fonts: FontSources | undefined): void => {
    const p = port as Endpoint<PreloadMessage, never> & { start?(): void; close?(): void };
    preloading = true;
    let preparing: PreparingDocument | undefined;
    p.addEventListener('message', ({ data }) => {
      try {
        if ('head' in data) {
          preparing = RenderSession.preparing(data.head, fonts);
          return;
        }
        if (!preparing) throw new Error('render worker got a part of a document before its head');
        if ('entities' in data) {
          preparing.add(data.entities);
          return;
        }
        p.close?.();
        const { init, prepared } = preparing.finish(data.rest);
        preparing = undefined;
        preloaded = { init, prepared, fonts };
      } catch (e) {
        p.close?.();
        fail(e);
        return;
      }
      const waiting = held ?? [];
      held = undefined;
      for (const h of waiting) receive(h);
    });
    p.start?.();
  };

  const handle = (m: HostMessage): void => {
    if (held) {
      held.push(m);
      return;
    }
    if (m.type === 'warm') {
      warm(m.port, m.fonts);
      return;
    }
    if (m.type === 'preload') {
      // The drawing it waited for: no more warm-up drawings.
      endWarm();
      preload(m.port, m.fonts);
      return;
    }
    if (m.type === 'init') {
      let document = m.document;
      let prepared: PreparedDocument | undefined;
      if (!('init' in document)) {
        if (!preloading) throw new Error("render worker got 'init' with no document");
        // The document is on its way: the canvas waits for it, and so does all that follows.
        if (!preloaded) {
          held = [m];
          return;
        }
        document = { ...document, init: preloaded.init };
        prepared = preloaded.prepared;
        // Bounded at another tolerance than the canvas's: indexed again, on the same model.
        const tol = document.tol;
        if (tol && JSON.stringify(tol) !== JSON.stringify(prepared.tol))
          prepared = RenderSession.prepare(document.init, preloaded.fonts, tol, prepared.model);
        preloaded = undefined;
      }
      session = new RenderSession({
        document,
        ...(prepared && { prepared }),
        surface: o.surfaceOf(m.canvas),
        createLayer: o.createLayer,
        ...(m.style && { style: m.style }),
        ...(m.patterns && { patterns: m.patterns }),
        ...(m.fonts && { fonts: m.fonts }),
        ...(o.now && { now: o.now }),
        ...(o.requestIdle && { requestIdle: o.requestIdle }),
        onUnderlayRequest: (request) => port.postMessage({ type: 'underlayRequest', request }),
      });
      // Fonts that changed since the port's came with the canvas.
      if (prepared && m.fonts) session.setFonts(m.fonts);
      if (m.changes) {
        const changes = m.changes as Endpoint<ChangeMessage, never> & { start?(): void };
        changes.addEventListener('message', ({ data }) => fromEngine(data));
        // A MessagePort listened to with addEventListener delivers only once started.
        changes.start?.();
      }
      return;
    }
    if (!session) throw new Error(`render worker got '${m.type}' before 'init'`);
    const r = session.renderer;
    switch (m.type) {
      case 'resize':
        r.resize(m.width, m.height, m.dpr);
        sized = m.width > 0 && m.height > 0;
        break;
      case 'view':
        r.setView(m.view);
        viewed = true;
        break;
      case 'apply':
        session.apply(m.change, m.seq);
        break;
      case 'transient':
        r.setTransient(m.primitives);
        break;
      case 'style':
        r.setStyle(m.style);
        break;
      case 'patterns':
        r.setPatterns(m.sources);
        break;
      case 'fonts':
        session.setFonts(m.fonts);
        break;
      case 'frame':
        session.frame();
        break;
      case 'image':
        session.setImage(m.definition, m.pixels ?? undefined);
        break;
      case 'underlay':
        session.setUnderlay(m.definition, m.raster ?? undefined);
        break;
      case 'underlayPage':
        session.setUnderlayPage(m.definition, m.page ?? undefined);
        break;
      case 'underlaySnap':
        session.setUnderlaySnap(m.definition, m.page ?? undefined);
        break;
      case 'hitTest':
        port.postMessage({ type: 'reply', id: m.id, ids: r.hitTest(m.screen, m.aperture, m.view) });
        break;
      case 'nestedHit':
        port.postMessage({
          type: 'nested',
          id: m.id,
          hit: r.nestedHit(m.screen, m.aperture, m.entity, m.view),
        });
        break;
      case 'select':
        port.postMessage({ type: 'reply', id: m.id, ids: r.select(m.query) });
        break;
      case 'highlight':
        r.setHighlight(m.ids, m.constraints);
        break;
      case 'constraintAt':
        port.postMessage({
          type: 'constraint',
          id: m.id,
          handle: r.constraintAt(m.screen, m.aperture, m.view),
        });
        break;
      case 'constraintsIn':
        port.postMessage({
          type: 'constraints',
          id: m.id,
          handles: r.constraintsIn(m.query, m.view),
        });
        break;
      case 'active-viewport':
        r.setActiveViewport(m.handle ?? undefined, m.maximized);
        break;
      case 'ref-edit':
        r.setRefEdit(m.display ?? undefined);
        break;
      case 'drag':
        r.setDrag(m.motion ?? undefined);
        break;
      case 'grips':
        r.setGrips(m.ids, m.hot ?? undefined, m.groups, m.constraints);
        break;
      case 'grip-hover':
        r.setGripHover(m.at ?? undefined, m.within);
        break;
      case 'selection-preview':
        r.setSelectionPreview(m.preview ?? undefined);
        break;
      case 'bar-hover':
        port.postMessage({
          type: 'bar',
          id: m.id,
          hit: r.hoverConstraintBar(m.screen ?? undefined, m.view),
        });
        break;
      case 'bounds':
        port.postMessage({ type: 'extents', id: m.id, box: session.boundsOf(m.ids) ?? null });
        break;
      case 'textBox':
        port.postMessage({ type: 'extents', id: m.id, box: session.textBox(m.text) ?? null });
        break;
      case 'textWidths':
        port.postMessage({ type: 'widths', id: m.id, widths: session.textWidths(m.texts) });
        break;
      case 'textPieces':
        port.postMessage({ type: 'pieces', id: m.id, pieces: session.textPieces(m.texts) });
        break;
      case 'textFrames':
        port.postMessage({ type: 'frames', id: m.id, frames: session.textFrames(m.texts) });
        break;
      case 'columnCounts':
        port.postMessage({ type: 'counts', id: m.id, counts: session.columnCounts(m.texts) });
        break;
      case 'dimensionHealth':
        port.postMessage({ type: 'dimensionHealth', id: m.id, health: session.dimensionHealth() });
        break;
      case 'textOutlines':
        port.postMessage({ type: 'outlines', id: m.id, outlines: session.textOutlines(m.texts) });
        break;
      case 'snap':
        port.postMessage({ type: 'snap', id: m.id, hits: session.snap(m.query) });
        break;
      case 'quick':
        port.postMessage({ type: 'quick', id: m.id, measure: session.quickMeasure(m.query) });
        break;
      case 'enclosed':
        port.postMessage({
          type: 'enclosed',
          id: m.id,
          space: session.enclosedSpace(m.point, m.view) ?? null,
        });
        break;
      case 'entitiesIn':
        port.postMessage({ type: 'entities', id: m.id, entities: r.entitiesIn(m.rect) });
        break;
      case 'flush':
        port.postMessage({ type: 'reply', id: m.id });
        break;
      case 'drawnAt':
        port.postMessage({ type: 'drawnAt', id: m.id, at: session.drawnAt(m.seq) ?? null });
        break;
      case 'stats':
        port.postMessage({ type: 'stats', id: m.id, stats: session.stats() });
        break;
      case 'plot':
        port.postMessage({ type: 'plot', id: m.id, parts: session.plot(m.request) });
        break;
      case 'extents':
        port.postMessage({ type: 'extents', id: m.id, box: session.extents(m.block) ?? null });
        break;
      case 'dimStylePreview':
      case 'stylePreview': {
        const id = m.id;
        const drawn =
          m.type === 'dimStylePreview'
            ? session.dimStylePreview(m.preview, m.size, o.createBitmap)
            : session.stylePreview(m.preview, m.size, o.createBitmap);
        drawn.then(
          (bitmap) =>
            bitmap
              ? port.postMessage({ type: 'thumbnail', id, bitmap }, [bitmap])
              : port.postMessage({ type: 'thumbnail', id, bitmap: null }),
          (e: unknown) =>
            port.postMessage({
              type: 'error',
              id,
              message: e instanceof Error ? e.message : String(e),
            }),
        );
        break;
      }
      case 'thumbnail': {
        // The copy is taken now, in message order; only the answer waits for the bitmap.
        const id = m.id;
        session.thumbnail({ width: m.width, height: m.height }, o.createBitmap).then(
          (bitmap) =>
            bitmap
              ? port.postMessage({ type: 'thumbnail', id, bitmap }, [bitmap])
              : port.postMessage({ type: 'thumbnail', id, bitmap: null }),
          (e: unknown) =>
            port.postMessage({
              type: 'error',
              id,
              message: e instanceof Error ? e.message : String(e),
            }),
        );
        break;
      }
    }
  };

  function receive(data: HostMessage): void {
    try {
      handle(data);
    } catch (e) {
      fail(e, 'id' in data ? data.id : undefined);
    }
  }

  port.addEventListener('message', ({ data }) => receive(data));
}
