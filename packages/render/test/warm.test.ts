// M10-01 part 4c (DEC-106): the render worker waiting for the next drawing draws the I/O worker's
// warm-up drawing as an open draws a drawing (its model built from parts, its text laid out, its
// spatial index, a scene cache and a frame), so the drawing it is started for meets code the
// JavaScript engine has optimised. Here the worker runs in-process (`serveRenderer`) and Node's
// MessageChannel stands in for the port the I/O worker posts the warm-up drawing's parts on.
import { MessageChannel } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import {
  serveRenderer,
  type HostMessage,
  type WarmMessage,
  type WorkerMessage,
} from '../src/index';
import { documentParts, drawingInit, entity, line, MODEL, surface } from './fixtures';

type Recorded = ReturnType<typeof surface>;

function inProcess() {
  const layers: Recorded[] = [];
  const visible: Recorded[] = [];
  const toWorker: ((e: { data: HostMessage }) => void)[] = [];
  const fromWorker: WorkerMessage[] = [];
  serveRenderer(
    {
      postMessage: (m) => fromWorker.push(m),
      addEventListener: (_type, l) => toWorker.push(l),
    },
    {
      surfaceOf: (canvas) => {
        const s = canvas as Recorded;
        visible.push(s);
        return s;
      },
      createLayer: () => {
        const s = surface('layer');
        layers.push(s);
        return s;
      },
      requestIdle: () => undefined,
    },
  );
  const send = (m: HostMessage) => toWorker.forEach((l) => l({ data: m }));
  return { layers, visible, fromWorker, send };
}

/** Lets the ports deliver what was posted. */
const delivered = () => new Promise((r) => setTimeout(r, 20));

const INIT = drawingInit([
  entity('100', line(0, 0, 10, 0)),
  entity('101', line(0, 0, 0, 10)),
  entity('102', line(10, 10, 20, 5)),
]);

describe('the render worker warm-up', () => {
  it('draws each warm-up drawing sent on its port, and says so when the I/O worker is done', async () => {
    const w = inProcess();
    const { port1, port2 } = new MessageChannel();
    w.send({ type: 'warm', port: port2 });
    const post = (m: WarmMessage) => port1.postMessage(m);
    for (let round = 0; round < 2; round++) documentParts(INIT).forEach(post);
    post({ warmed: 2 });
    await delivered();
    expect(w.fromWorker).toEqual([{ type: 'warmed', rounds: 2 }]);
    // A frame on a canvas of its own each round: lines stroked on its scene cache.
    const stroked = w.layers.filter((s) => s.ctx.calls.some(([name]) => name === 'stroke'));
    expect(stroked.length).toBeGreaterThanOrEqual(2);
    port1.close();
  });

  it('stops when the drawing it was started for comes, which it then draws', async () => {
    const w = inProcess();
    const warm = new MessageChannel();
    w.send({ type: 'warm', port: warm.port2 });
    const parts = documentParts(INIT);
    // A round half sent when the open comes.
    parts.slice(0, 2).forEach((m) => warm.port1.postMessage(m));
    await delivered();
    const preload = new MessageChannel();
    w.send({ type: 'preload', port: preload.port2 });
    // The rest of the round, and another, are not drawn.
    parts.slice(2).forEach((m) => warm.port1.postMessage(m));
    parts.forEach((m) => warm.port1.postMessage(m));
    warm.port1.postMessage({ warmed: 2 });
    await delivered();
    expect(w.fromWorker).toEqual([{ type: 'warmed', rounds: 0 }]);
    const layersWarmed = w.layers.length;
    expect(layersWarmed).toBe(0);

    documentParts(INIT).forEach((m) => preload.port1.postMessage(m));
    await delivered();
    const canvas = surface('visible');
    w.send({ type: 'init', canvas, document: { block: MODEL } });
    w.send({ type: 'resize', width: 200, height: 100, dpr: 1 });
    w.send({ type: 'view', view: { center: { x: 10, y: 5 }, scale: 5 } });
    w.send({ type: 'frame' });
    expect(w.fromWorker.filter((m) => m.type === 'error')).toEqual([]);
    expect(w.visible).toEqual([canvas]);
    expect(canvas.ctx.calls.some(([name]) => name === 'drawImage')).toBe(true);
    warm.port1.close();
    preload.port1.close();
  });

  it('ends with what it drew when a warm-up drawing fails, the open unaffected', async () => {
    const w = inProcess();
    const { port1, port2 } = new MessageChannel();
    w.send({ type: 'warm', port: port2 });
    // Entities before any head: not a drawing it can make.
    port1.postMessage({ entities: [] });
    await delivered();
    expect(w.fromWorker).toEqual([
      { type: 'warmed', rounds: 0, error: expect.stringContaining('head') as string },
    ]);
    port1.close();
  });
});
