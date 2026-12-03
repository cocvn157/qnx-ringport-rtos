import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SUPPORTED_CAPACITIES,
  computeCacheLineLayout,
  createRingState,
  stepRingConsumerDrain,
  stepRingProducerBurst,
  type RingCapacity,
} from '../shared/ringEngine';

const ROOT_DIR = path.resolve(__dirname, '..');
const CLI_PATH = path.join(ROOT_DIR, 'shared', 'cli.ts');

describe('capacity invariants across 8, 16, 32, 64 slots', () => {
  it.each(SUPPORTED_CAPACITIES)('capacity %i produces aligned 64B slot offsets', (cap: RingCapacity) => {
    const layout = computeCacheLineLayout('padded_64b', cap);
    expect(layout.totalRegionBytes).toBe(128 + cap * 64);

    const state = createRingState({ capacity: cap });
    expect(state.slots).toHaveLength(cap);
    expect(state.slots[0].offsetBytes).toBe(128);
    expect(state.slots[cap - 1].offsetBytes).toBe(128 + (cap - 1) * 64);
  });

  it.each(SUPPORTED_CAPACITIES)('capacity %i wraps cleanly at 2*capacity frames', (cap: RingCapacity) => {
    let state = createRingState({ capacity: cap });
    state = stepRingProducerBurst(state, cap);
    state = stepRingConsumerDrain(state, cap);
    state = stepRingProducerBurst(state, cap);
    expect(state.head).toBe(cap * 2);
    expect(state.tail).toBe(cap);
    expect(state.slots[0].writeCount).toBe(2);
    expect(state.slots[cap - 1].writeCount).toBe(2);
    expect(state.metrics.droppedFrames).toBe(0);
  });
});

describe('CLI verification commands', () => {
  it('lists all 4 scenarios via CLI list command', () => {
    const out = execFileSync(
      process.execPath,
      ['--experimental-strip-types', CLI_PATH, 'list'],
      { encoding: 'utf8' },
    );
    expect(out).toContain('clean-qnx-shm-64b');
    expect(out).toContain('unpadded-false-sharing');
    expect(out).toContain('relaxed-torn-read');
    expect(out).toContain('overrun-backpressure');
  });

  it('outputs valid JSON audit from CLI verify --format json', () => {
    const out = execFileSync(
      process.execPath,
      ['--experimental-strip-types', CLI_PATH, 'verify', '--scenario', 'clean-qnx-shm-64b', '--format', 'json'],
      { encoding: 'utf8' },
    );
    const parsed = JSON.parse(out);
    expect(parsed.metrics.verdict).toBe('VERIFIED_PASS');
    expect(parsed.config.alignment).toBe('padded_64b');
  });

  it('outputs benchmark comparison JSON via CLI bench', () => {
    const out = execFileSync(
      process.execPath,
      ['--experimental-strip-types', CLI_PATH, 'bench', '--capacity', '32', '--backend', 'typed_mem_dma'],
      { encoding: 'utf8' },
    );
    const parsed = JSON.parse(out);
    expect(parsed.capacity).toBe(32);
    expect(parsed.backend).toBe('typed_mem_dma');
    expect(parsed.results).toHaveLength(3);
  });

  it('outputs markdown audit from CLI verify --format md', () => {
    const out = execFileSync(
      process.execPath,
      ['--experimental-strip-types', CLI_PATH, 'verify', '--scenario', 'overrun-backpressure', '--format', 'md'],
      { encoding: 'utf8' },
    );
    expect(out).toContain('# QnxRingPort');
    expect(out).toContain('BackpressureRetries=');
  });
});
