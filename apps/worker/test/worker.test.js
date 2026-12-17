import { describe, it, expect } from 'vitest';
import { createWorker } from '../src/worker.js';

describe('@tokentrail/worker', () => {
  it('starts, ticks, and stops cleanly', async () => {
    const worker = createWorker({ pool: null, pollIntervalMs: 5000 });
    expect(worker.isRunning()).toBe(false);
    worker.start();
    expect(worker.isRunning()).toBe(true);
    await worker.tick();
    await worker.stop();
    expect(worker.isRunning()).toBe(false);
  });
});
