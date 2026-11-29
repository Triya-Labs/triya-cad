// M10-01 part 4b (DEC-105): the I/O worker waiting for the next drawing reads and maps a small
// drawing of its own, so the drawing it is started for meets a reader the engine has optimised.
// Here a MessageChannel stands in for the Worker, as in worker-rpc.test.ts.
import * as Comlink from 'comlink';
import { describe, expect, it, vi } from 'vitest';
import {
  createIoApi,
  KeptDrawing,
  readCadDocument,
  summarizeDocument,
  type IoWorker,
} from '../src/index';
import { openKeptInWorker, warmInWorker } from '../src/worker/client';
import { WARM_ROUNDS, warmUp, warmUpDrawing } from '../src/worker/warm';

// io compiles without DOM or Node types; Node provides MessageChannel at runtime.
interface Port extends Comlink.Endpoint {
  close(): void;
  start?(): void;
}
declare function setTimeout(f: () => void, ms: number): unknown;
declare const MessageChannel: new () => { port1: Port; port2: Port };

function fakeWorker(api: object): IoWorker & { terminate: ReturnType<typeof vi.fn> } {
  const { port1, port2 } = new MessageChannel();
  Comlink.expose(api, port1);
  const terminate = vi.fn(() => {
    port1.close();
    port2.close();
  });
  return Object.assign(port2, { terminate });
}

describe('the I/O worker warm-up', () => {
  it('reads and maps a drawing of the kinds of entity drafted drawings are made of', () => {
    const bytes = warmUpDrawing();
    const doc = readCadDocument(bytes, 'dxf');
    const kinds = summarizeDocument(doc, 'dxf').modelSpaceEntities;
    expect(Object.keys(kinds).sort()).toEqual(
      [
        'ARC',
        'CIRCLE',
        'DIMENSION',
        'ELLIPSE',
        'HATCH',
        'INSERT',
        'LINE',
        'LWPOLYLINE',
        'MTEXT',
        'POINT',
        'TEXT',
      ].sort(),
    );
    expect(Object.values(kinds).reduce((a, b) => a + b, 0)).toBe(1200);
    // As an open maps it: the parts for the render worker, then the extents.
    const kept = new KeptDrawing(bytes, 'dxf');
    const parts: unknown[] = [];
    const mapped = kept.mapFirst(kept.read(), (p) => parts.push(p));
    expect(mapped.modelSpace).toBeDefined();
    expect(parts.length).toBeGreaterThan(1);
    expect(kept.measure()[mapped.modelSpace!]).toBeDefined();
  });

  it('runs its rounds a step at a time, and stops at the first step after it is told to', async () => {
    expect(await warmUp(() => false)).toBe(WARM_ROUNDS);
    expect(await warmUp(() => true)).toBe(0);
    let steps = 0;
    // Asked before the drawing is made, then before each read and each mapping.
    expect(await warmUp(() => ++steps > 4)).toBe(1);
  });

  it('posts each round of the drawing to a render worker to warm up on, then the rounds it did (M10-01 part 4c)', async () => {
    const posted: { kind: string; rounds?: number }[] = [];
    const render = {
      postMessage: (m: object) =>
        posted.push(
          'warmed' in m
            ? { kind: 'warmed', rounds: (m as { warmed: number }).warmed }
            : { kind: Object.keys(m)[0]! },
        ),
    };
    expect(await warmUp(() => false, render)).toBe(WARM_ROUNDS);
    const heads = posted.filter((p) => p.kind === 'head').length;
    const rests = posted.filter((p) => p.kind === 'rest').length;
    expect([heads, rests]).toEqual([WARM_ROUNDS, WARM_ROUNDS]);
    expect(posted.filter((p) => p.kind === 'entities').length).toBeGreaterThanOrEqual(WARM_ROUNDS);
    expect(posted.at(-1)).toEqual({ kind: 'warmed', rounds: WARM_ROUNDS });
    // Stopped at once: the render worker is told so, with nothing drawn.
    posted.length = 0;
    expect(await warmUp(() => true, render)).toBe(0);
    expect(posted).toEqual([{ kind: 'warmed', rounds: 0 }]);
  });

  it('passes the warm-up port of a render worker on to the worker (M10-01 part 4c)', async () => {
    const w = fakeWorker(createIoApi());
    const { port1, port2 } = new MessageChannel();
    const kinds: string[] = [];
    port1.addEventListener('message', (e: unknown) =>
      kinds.push(Object.keys((e as { data: object }).data)[0]!),
    );
    port1.start?.();
    expect(await warmInWorker(w, port2)).toBe(WARM_ROUNDS);
    await new Promise<void>((r) => setTimeout(r, 20));
    expect(kinds.filter((k) => k === 'head')).toHaveLength(WARM_ROUNDS);
    expect(kinds.at(-1)).toBe('warmed');
    port1.close();
    w.terminate();
  });

  it('ends when the worker is given its job, which it then does', async () => {
    const w = fakeWorker(createIoApi());
    const warming = warmInWorker(w);
    const bytes = warmUpDrawing();
    const { opened, drawing } = await openKeptInWorker(bytes, { createWorker: () => w });
    expect(await warming).toBeLessThan(WARM_ROUNDS);
    expect(opened.summary.modelSpaceEntities['LINE']).toBe(400);
    // A worker already given a job does not warm up again.
    expect(await warmInWorker(w)).toBe(0);
    drawing.close();
  });
});
