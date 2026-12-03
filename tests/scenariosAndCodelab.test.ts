import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CODELAB_MODULES } from '../shared/codelab';
import { PORT_SCENARIOS, getScenarioById } from '../shared/scenarios';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('PORT_SCENARIOS verification', () => {
  it('defines exactly 4 distinct porting scenarios', () => {
    expect(PORT_SCENARIOS).toHaveLength(4);
    const ids = new Set(PORT_SCENARIOS.map((s) => s.id));
    expect(ids.size).toBe(4);
  });

  it('scenario 1 (clean-qnx-shm-64b) yields VERIFIED_PASS with zero invalidations', () => {
    const state = getScenarioById('clean-qnx-shm-64b').buildState();
    expect(state.metrics.verdict).toBe('VERIFIED_PASS');
    expect(state.metrics.l1Invalidations).toBe(0);
    expect(state.metrics.tornReads).toBe(0);
    expect(state.metrics.droppedFrames).toBe(0);
  });

  it('scenario 2 (unpadded-false-sharing) triggers CONTENTION_WARN', () => {
    const state = getScenarioById('unpadded-false-sharing').buildState();
    expect(state.config.alignment).toBe('unpadded_packed');
    expect(state.metrics.verdict).toBe('CONTENTION_WARN');
    expect(state.metrics.l1Invalidations).toBeGreaterThan(0);
  });

  it('scenario 3 (relaxed-torn-read) triggers RACE_FAULT with CRC mismatches', () => {
    const state = getScenarioById('relaxed-torn-read').buildState();
    expect(state.config.ordering).toBe('relaxed');
    expect(state.metrics.verdict).toBe('RACE_FAULT');
    expect(state.metrics.tornReads).toBeGreaterThan(0);
    expect(state.metrics.crcMismatches).toBeGreaterThan(0);
  });

  it('scenario 4 (overrun-backpressure) absorbs burst with EAGAIN and zero drops', () => {
    const state = getScenarioById('overrun-backpressure').buildState();
    expect(state.config.capacity).toBe(8);
    expect(state.metrics.backpressureRetries).toBeGreaterThan(0);
    expect(state.metrics.droppedFrames).toBe(0);
    expect(state.metrics.verdict).toBe('VERIFIED_PASS');
  });

  it('falls back to the first scenario when an unknown id is requested', () => {
    const fallback = getScenarioById('non-existent-id');
    expect(fallback.id).toBe(PORT_SCENARIOS[0].id);
  });
});

describe('CODELAB_MODULES completeness', () => {
  it('provides 5 QNX porting codelab modules with sequential numbering', () => {
    expect(CODELAB_MODULES).toHaveLength(5);
    expect(CODELAB_MODULES.map((m) => m.number)).toEqual(['01', '02', '03', '04', '05']);
  });

  it.each(CODELAB_MODULES)('module $number ($title) contains API focus, C11 snippet, pitfall, and check', (mod) => {
    expect(mod.title.length).toBeGreaterThan(10);
    expect(mod.apiFocus.length).toBeGreaterThanOrEqual(3);
    expect(mod.explanation.length).toBeGreaterThanOrEqual(2);
    expect(mod.codeSnippet.trim().length).toBeGreaterThan(40);
    expect(mod.pitfall.length).toBeGreaterThan(20);
    expect(mod.verificationCheck.length).toBeGreaterThan(20);
  });

  it('covers QNX-specific APIs across the 5 modules', () => {
    const combined = CODELAB_MODULES.map((m) => `${m.apiFocus.join(' ')} ${m.codeSnippet}`).join('\n');
    expect(combined).toContain('posix_typed_mem_open');
    expect(combined).toContain('mmap64');
    expect(combined).toContain('_Alignas(64)');
    expect(combined).toContain('memory_order_release');
    expect(combined).toContain('memory_order_acquire');
    expect(combined).toContain('ThreadCtl');
    expect(combined).toContain('ClockCycles');
  });
});

describe('QNX C11 target source integrity', () => {
  const headerPath = path.join(ROOT_DIR, 'qnx_target', 'include', 'qnx_spsc_ring.h');
  const benchPath = path.join(ROOT_DIR, 'qnx_target', 'src', 'qnx_ring_bench.c');
  const makefilePath = path.join(ROOT_DIR, 'qnx_target', 'Makefile');

  it('qnx_spsc_ring.h exists and enforces 64B cache-line alignment and C11 atomics', () => {
    const src = fs.readFileSync(headerPath, 'utf8');
    expect(src).toContain('#define QNX_RING_CACHE_LINE 64U');
    expect(src).toContain('_Alignas(QNX_RING_CACHE_LINE)');
    expect(src).toContain('_Static_assert(offsetof(qnx_spsc_shm_region_t, tail) == QNX_RING_CACHE_LINE');
    expect(src).toContain('memory_order_acquire');
    expect(src).toContain('memory_order_release');
    expect(src).toContain('posix_typed_mem_open');
    expect(src).toContain('shm_open');
    expect(src).toContain('mmap64');
  });

  it('qnx_ring_bench.c pins CPU cores and validates monotonic CRC32 sequence', () => {
    const src = fs.readFileSync(benchPath, 'utf8');
    expect(src).toContain('ThreadCtl(_NTO_TCTL_RUNMASK');
    expect(src).toContain('ClockCycles()');
    expect(src).toContain('SYSPAGE_ENTRY(qtime)');
    expect(src).toContain('qnx_spsc_acquire_write');
    expect(src).toContain('qnx_spsc_acquire_read');
    expect(src).toContain('torn_errors');
  });

  it('qnx_target/Makefile declares QNX SDP 8.0 x86_64 and aarch64le targets', () => {
    const mk = fs.readFileSync(makefilePath, 'utf8');
    expect(mk).toContain('qcc');
    expect(mk).toContain('-Vgcc_ntox86_64');
    expect(mk).toContain('-Vgcc_ntoaarch64le');
    expect(mk).toContain('-std=c11');
  });
});
