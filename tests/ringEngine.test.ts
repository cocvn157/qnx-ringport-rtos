import { describe, expect, it } from 'vitest';
import {
  CACHE_LINE_BYTES,
  SLOT_BYTES,
  SUPPORTED_CAPACITIES,
  computeBenchComparison,
  computeCacheLineLayout,
  computeTagCrc32,
  createRingState,
  exportAuditJson,
  exportAuditMarkdown,
  formatHexOffset,
  isPowerOfTwo,
  resetRingState,
  runRingTick,
  stepRingConsumerDrain,
  stepRingProducerBurst,
  toggleBackendMode,
  toggleOrderingMode,
  togglePaddingMode,
  updateRingConfig,
} from '../shared/ringEngine';

describe('ringEngine primitives & layout', () => {
  it('validates power-of-two capacities correctly', () => {
    for (const cap of SUPPORTED_CAPACITIES) {
      expect(isPowerOfTwo(cap)).toBe(true);
    }
    expect(isPowerOfTwo(0)).toBe(false);
    expect(isPowerOfTwo(1)).toBe(false);
    expect(isPowerOfTwo(6)).toBe(false);
    expect(isPowerOfTwo(12)).toBe(false);
    expect(isPowerOfTwo(-8)).toBe(false);
  });

  it('throws on non-power-of-two capacity in createRingState', () => {
    expect(() => createRingState({ capacity: 12 as 8 })).toThrow(/power of two/i);
  });

  it('formats hexadecimal memory offsets cleanly', () => {
    expect(formatHexOffset(0)).toBe('0x0000');
    expect(formatHexOffset(16)).toBe('0x0010');
    expect(formatHexOffset(64)).toBe('0x0040');
    expect(formatHexOffset(128)).toBe('0x0080');
  });

  it('isolates head and tail onto separate 64B cache lines when padded_64b is enabled', () => {
    const layout = computeCacheLineLayout('padded_64b', 16);
    expect(layout.cacheLineBytes).toBe(CACHE_LINE_BYTES);
    expect(layout.headOffset).toBe(0x0010);
    expect(layout.tailOffset).toBe(0x0040);
    expect(layout.slotsOffset).toBe(0x0080);
    expect(layout.headCacheLine).toBe(0);
    expect(layout.tailCacheLine).toBe(1);
    expect(layout.falseSharingRisk).toBe(false);
    expect(layout.totalRegionBytes).toBe(128 + 16 * SLOT_BYTES);
  });

  it('places head and tail in Cache Line 0 when unpadded_packed is enabled', () => {
    const layout = computeCacheLineLayout('unpadded_packed', 16);
    expect(layout.headOffset).toBe(0x0010);
    expect(layout.tailOffset).toBe(0x0018);
    expect(layout.slotsOffset).toBe(0x0040);
    expect(layout.headCacheLine).toBe(0);
    expect(layout.tailCacheLine).toBe(0);
    expect(layout.falseSharingRisk).toBe(true);
    expect(layout.totalRegionBytes).toBe(64 + 16 * SLOT_BYTES);
  });

  it('produces deterministic CRC32 tags', () => {
    const a = computeTagCrc32(42, 1026880);
    const b = computeTagCrc32(42, 1026880);
    const c = computeTagCrc32(43, 1026880);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^0x[0-9A-F]{8}$/);
  });
});

describe('ringEngine producer/consumer & wraparound', () => {
  it('initializes clean empty ring state', () => {
    const state = createRingState();
    expect(state.config.capacity).toBe(16);
    expect(state.head).toBe(0);
    expect(state.tail).toBe(0);
    expect(state.slots).toHaveLength(16);
    expect(state.metrics.verdict).toBe('VERIFIED_PASS');
    expect(state.metrics.occupancy).toBe(0);
  });

  it('commits producer bursts into sequential 2^k slots', () => {
    let state = createRingState({ capacity: 8 });
    state = stepRingProducerBurst(state, 5);
    expect(state.head).toBe(5);
    expect(state.tail).toBe(0);
    expect(state.metrics.producedFrames).toBe(5);
    expect(state.metrics.occupancy).toBe(5);
    expect(state.slots[0].state).toBe('committed');
    expect(state.slots[4].seq).toBe(5);
    expect(state.slots[5].state).toBe('empty');
  });

  it('drains consumer frames and preserves zero-drop FIFO order', () => {
    let state = createRingState({ capacity: 8 });
    state = stepRingProducerBurst(state, 6);
    state = stepRingConsumerDrain(state, 4);
    expect(state.head).toBe(6);
    expect(state.tail).toBe(4);
    expect(state.metrics.consumedFrames).toBe(4);
    expect(state.metrics.occupancy).toBe(2);
    expect(state.slots[0].state).toBe('empty');
    expect(state.slots[4].state).toBe('committed');
    expect(state.slots[5].state).toBe('committed');
  });

  it('wraps around 2^k boundary seamlessly over multiple cycles', () => {
    let state = createRingState({ capacity: 8 });
    for (let round = 0; round < 5; round++) {
      state = runRingTick(state, 6, 6);
    }
    expect(state.head).toBe(30);
    expect(state.tail).toBe(30);
    expect(state.metrics.producedFrames).toBe(30);
    expect(state.metrics.consumedFrames).toBe(30);
    expect(state.metrics.occupancy).toBe(0);
    expect(state.metrics.tornReads).toBe(0);
    expect(state.metrics.verdict).toBe('VERIFIED_PASS');
  });

  it('handles full-ring backpressure via EAGAIN retries without dropping frames', () => {
    let state = createRingState({ capacity: 8 });
    state = stepRingProducerBurst(state, 12);
    expect(state.head).toBe(8);
    expect(state.metrics.producedFrames).toBe(8);
    expect(state.metrics.backpressureRetries).toBe(4);
    expect(state.metrics.droppedFrames).toBe(0);

    state = stepRingConsumerDrain(state, 5);
    expect(state.tail).toBe(5);
    expect(state.metrics.occupancy).toBe(3);

    state = stepRingProducerBurst(state, 4);
    expect(state.head).toBe(12);
    expect(state.metrics.producedFrames).toBe(12);
    expect(state.metrics.droppedFrames).toBe(0);
  });

  it('does not advance tail when draining an empty ring', () => {
    let state = createRingState({ capacity: 8 });
    state = stepRingConsumerDrain(state, 3);
    expect(state.tail).toBe(0);
    expect(state.metrics.consumedFrames).toBe(0);
  });
});

describe('cache-line contention & memory ordering physics', () => {
  it('records zero L1 invalidations for 64B padded cross-core execution', () => {
    let state = createRingState({
      alignment: 'padded_64b',
      ordering: 'acquire_release',
      producerCpu: 0,
      consumerCpu: 1,
    });
    state = runRingTick(state, 10, 10);
    expect(state.metrics.l1Invalidations).toBe(0);
    expect(state.metrics.verdict).toBe('VERIFIED_PASS');
  });

  it('records MESI RFO invalidations and CONTENTION_WARN for unpadded cross-core execution', () => {
    let state = createRingState({
      alignment: 'unpadded_packed',
      ordering: 'acquire_release',
      producerCpu: 0,
      consumerCpu: 1,
    });
    state = runRingTick(state, 10, 10);
    expect(state.metrics.l1Invalidations).toBeGreaterThan(20);
    expect(state.metrics.verdict).toBe('CONTENTION_WARN');
    expect(state.metrics.throughputMops).toBeLessThan(50);
    expect(state.metrics.p99LatencyNs).toBeGreaterThan(200);
  });

  it('detects torn reads and RACE_FAULT under memory_order_relaxed', () => {
    let state = createRingState({
      alignment: 'padded_64b',
      ordering: 'relaxed',
      producerCpu: 0,
      consumerCpu: 1,
    });
    state = runRingTick(state, 9, 9);
    expect(state.metrics.tornReads).toBeGreaterThan(0);
    expect(state.metrics.crcMismatches).toBe(state.metrics.tornReads);
    expect(state.metrics.verdict).toBe('RACE_FAULT');
  });

  it('gives typed_mem_dma higher throughput and lower latency than shm_open_mmap64', () => {
    const shm = createRingState({ backend: 'shm_open_mmap64' });
    const typed = createRingState({ backend: 'typed_mem_dma' });
    expect(typed.metrics.throughputMops).toBeGreaterThan(shm.metrics.throughputMops);
    expect(typed.metrics.p99LatencyNs).toBeLessThan(shm.metrics.p99LatencyNs);
  });

  it('supports toggling padding, ordering, backend, and resetting state', () => {
    let state = createRingState();
    state = stepRingProducerBurst(state, 4);
    state = togglePaddingMode(state);
    expect(state.config.alignment).toBe('unpadded_packed');
    expect(state.layout.falseSharingRisk).toBe(true);

    state = toggleOrderingMode(state);
    expect(state.config.ordering).toBe('relaxed');
    expect(state.metrics.verdict).toBe('RACE_FAULT');

    state = toggleBackendMode(state);
    expect(state.config.backend).toBe('typed_mem_dma');

    state = resetRingState(state);
    expect(state.head).toBe(0);
    expect(state.tail).toBe(0);
    expect(state.metrics.producedFrames).toBe(0);
  });

  it('rebuilds slots cleanly when capacity changes via updateRingConfig', () => {
    let state = createRingState({ capacity: 16 });
    state = stepRingProducerBurst(state, 5);
    state = updateRingConfig(state, { capacity: 32 });
    expect(state.config.capacity).toBe(32);
    expect(state.slots).toHaveLength(32);
    expect(state.head).toBe(0);
  });

  it('rejects invalid capacity in updateRingConfig', () => {
    const state = createRingState({ capacity: 16 });
    expect(() => updateRingConfig(state, { capacity: 10 as 16 })).toThrow(/power of two/i);
  });
});

describe('benchmark matrix & exports', () => {
  it('computes 3 benchmark variants showing 64B padded acquire/release winning', () => {
    const rows = computeBenchComparison(16, 'shm_open_mmap64');
    expect(rows).toHaveLength(3);
    expect(rows[0].verdict).toBe('VERIFIED_PASS');
    expect(rows[1].verdict).toBe('CONTENTION_WARN');
    expect(rows[2].verdict).toBe('RACE_FAULT');
    expect(rows[0].throughputMops).toBeGreaterThan(rows[1].throughputMops * 3);
    expect(rows[0].mesiBouncesPer1k).toBe(0);
    expect(rows[1].mesiBouncesPer1k).toBeGreaterThan(0);
    expect(rows[2].tornRatePct).toBeGreaterThan(0);
  });

  it('exports valid markdown and JSON audit reports', () => {
    const state = runRingTick(createRingState({ capacity: 16 }), 6, 4);
    const md = exportAuditMarkdown(state);
    expect(md).toContain('# QnxRingPort');
    expect(md).toContain('VERIFIED_PASS');
    expect(md).toContain('0x0040');

    const jsonText = exportAuditJson(state);
    const parsed = JSON.parse(jsonText);
    expect(parsed.product).toBe('QnxRingPort');
    expect(parsed.metrics.producedFrames).toBe(6);
    expect(parsed.metrics.consumedFrames).toBe(4);
    expect(parsed.layout.headCacheLine).toBe(0);
    expect(parsed.layout.tailCacheLine).toBe(1);
  });

  it('caps recent trace length at 24 entries under long runs', () => {
    let state = createRingState({ capacity: 16 });
    state = runRingTick(state, 20, 20);
    expect(state.trace.length).toBeLessThanOrEqual(24);
  });
});
