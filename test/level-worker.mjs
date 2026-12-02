// Measures one level in a worker thread for test/logic.test.mjs (test/level-measures.mjs).
import { parentPort, workerData } from 'node:worker_threads';
import { measureLevel } from './level-measures.mjs';
parentPort.postMessage(measureLevel(workerData));
