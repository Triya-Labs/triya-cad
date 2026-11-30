// Warming a waiting I/O worker (M10-01 part 4b, DEC-105). A drawing opens in a worker started for
// it, whose JavaScript engine has never run the DXF reader or the mapping: bench-ga's first read in
// a fresh worker took 0.65 s, a second 0.4 s and a third 0.3 s, the difference being the engine
// compiling and optimising the reader as it runs. The app starts the next drawing's I/O worker
// before the user opens one (`nextIoWorker`); this runs an open's code on a small drawing made
// here, so the user's file meets code that is already optimised.

import type { DocumentPart } from '@triya/engine';
import type { XY } from '@node-projects/acad-ts';
import {
  ACadVersion,
  Arc,
  BlockRecord,
  CadDocument,
  Circle,
  Color,
  DimensionLinear,
  Ellipse,
  Hatch,
  HatchBoundaryPath,
  HatchBoundaryPathPolyline,
  Insert,
  Layer,
  Line,
  LwPolyline,
  MText,
  Point,
  TextEntity,
  XYZ,
  type Entity,
} from '@node-projects/acad-ts';
import { KeptDrawing } from '../export/kept';
import { writeCadDocument } from '../write';

/** Model-space entities in the drawing: a few thousand reads of each common group. */
const ENTITIES = 1200;

/** How many times the drawing is read and mapped. */
export const WARM_ROUNDS = 4;

/**
 * A small drawing with the entities drafted drawings are mostly made of, a few of each kind on a
 * few layers, with block references, as an AC1032 DXF (the format Triya saves, DEC-047).
 */
export function warmUpDrawing(): Uint8Array {
  const doc = new CadDocument(ACadVersion.AC1032);
  doc.updateCollections(true, true);
  const layers: Layer[] = [];
  for (let i = 0; i < 4; i++) {
    const layer = new Layer(`WARM-${i}`);
    layer.color = new Color(1 + i);
    doc.layers!.add(layer);
    layers.push(doc.layers!.tryGetValue(layer.name) ?? layer);
  }
  const block = new BlockRecord('WARM_SYMBOL');
  block.entities.add(new Circle(new XYZ(0, 0, 0), 5));
  block.entities.add(new Line(new XYZ(-5, 0, 0), new XYZ(5, 0, 0)));
  block.entities.add(new Arc(new XYZ(0, 0, 0), 3, 0, Math.PI));
  doc.blockRecords!.add(block);

  for (let i = 0; i < ENTITIES; i++) {
    // Coordinates with the 15 to 17 significant digits a drafted drawing's doubles have.
    const x = (i % 40) * 20 + i / 7;
    const y = Math.floor(i / 40) * 20 + i / 13;
    const e = warmEntity(i, x, y, block);
    doc.entities!.add(e);
    e.layer = layers[i % layers.length]!;
  }
  return writeCadDocument(doc, { format: 'dxf' });
}

function warmEntity(i: number, x: number, y: number, block: BlockRecord): Entity {
  switch (i % 12) {
    case 0:
    case 1:
    case 2:
    case 3:
      return new Line(new XYZ(x, y, 0), new XYZ(x + 7.3, y + i / 11, 0));
    case 4: {
      const pl = new LwPolyline([
        [x, y],
        [x + 5, y],
        [x + 5, y + 3],
        [x, y + 3],
      ] as unknown as XY[]);
      pl.isClosed = i % 24 === 4;
      return pl;
    }
    case 5:
      return new Circle(new XYZ(x, y, 0), 1 + i / 1000);
    case 6:
      return new Arc(new XYZ(x, y, 0), 2 + i / 1000, i / 100, i / 100 + 2);
    case 7: {
      const t = new TextEntity(`WARM ${i}`);
      t.insertPoint = new XYZ(x, y, 0);
      t.height = 2.5;
      return t;
    }
    case 8: {
      const t = new MText(`NOTE ${i}\\PSECOND LINE`);
      t.insertPoint = new XYZ(x, y, 0);
      t.height = 2.5;
      t.rectangleWidth = 18;
      return t;
    }
    case 9: {
      const ins = new Insert(block);
      ins.insertPoint = new XYZ(x, y, 0);
      ins.rotation = i / 100;
      return ins;
    }
    case 10:
      return i % 24 === 10 ? warmHatch(x, y) : warmEllipse(x, y);
    default: {
      if (i % 24 === 11) return new Point(new XYZ(x, y, 0));
      const d = new DimensionLinear();
      d.firstPoint = new XYZ(x, y, 0);
      d.secondPoint = new XYZ(x + 10, y, 0);
      d.definitionPoint = new XYZ(x + 10, y + 4, 0);
      return d;
    }
  }
}

function warmEllipse(x: number, y: number): Ellipse {
  const e = new Ellipse();
  e.center = new XYZ(x, y, 0);
  e.majorAxisEndPoint = new XYZ(4, 1, 0);
  e.radiusRatio = 0.5;
  return e;
}

function warmHatch(x: number, y: number): Hatch {
  const h = new Hatch();
  h.isSolid = true;
  const path = new HatchBoundaryPath();
  const poly = new HatchBoundaryPathPolyline();
  poly.vertices = [new XYZ(x, y, 0), new XYZ(x + 4, y, 0), new XYZ(x + 4, y + 4, 0)];
  poly.isClosed = true;
  path.edges.push(poly);
  h.paths.push(path);
  return h;
}

// io compiles without DOM or Node types; workers and Node both have timers.
declare function setTimeout(f: () => void, ms: number): unknown;

/** One step of the warm-up, then a turn for any message that came meanwhile. */
const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * A waiting render worker's warm-up port (M10-01 part 4c, DEC-106; `warmRenderWorker`): each
 * round's drawing is posted on it in parts as it is mapped, as an open posts its drawing to the
 * drawing's render worker, and the rounds done when the warm-up ends.
 */
export interface WarmRenderPort {
  postMessage(message: DocumentPart | { readonly warmed: number }): void;
}

/**
 * Reads and maps the warm-up drawing `WARM_ROUNDS` times, as `open` reads and maps a drawing,
 * one step at a time. Between steps a message waiting for the worker is taken first; the warm-up
 * ends at the first step after `stopped` says so (the worker was given a job). Resolves with the
 * rounds done. `render`, a waiting render worker's warm-up port, is posted each round's drawing as
 * it is mapped, and the rounds done at the end (M10-01 part 4c).
 */
export async function warmUp(stopped: () => boolean, render?: WarmRenderPort): Promise<number> {
  let rounds = 0;
  try {
    await nextTurn();
    if (stopped()) return 0;
    const bytes = warmUpDrawing();
    const post = render && ((p: DocumentPart) => render.postMessage(p));
    for (; rounds < WARM_ROUNDS; rounds++) {
      await nextTurn();
      if (stopped()) break;
      const kept = new KeptDrawing(bytes, 'dxf');
      const doc = kept.read();
      await nextTurn();
      if (stopped()) break;
      kept.mapFirst(doc, post);
      kept.measure();
    }
    return rounds;
  } finally {
    render?.postMessage({ warmed: rounds });
  }
}
