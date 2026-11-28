// Module Web Worker entry for file I/O (ARCHITECTURE.md §3): parses DWG/DXF off the main thread.
// Spawn one per job through `readInWorker`, which terminates it when the job ends, or one per open
// drawing through `openKeptInWorker`, which keeps it for the drawing's saves (DEC-098):
// `new Worker(new URL('…/io.worker.ts', import.meta.url), { type: 'module' })`.
import * as Comlink from 'comlink';
import { createIoApi } from './api';

Comlink.expose(createIoApi());
