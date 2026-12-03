export const CACHE_LINE_BYTES = 64;
export const SLOT_BYTES = 64;
export const SUPPORTED_CAPACITIES = [8, 16, 32, 64] as const;

export type RingCapacity = (typeof SUPPORTED_CAPACITIES)[number];
export type AlignmentMode = 'padded_64b' | 'unpadded_packed';
export type MemoryOrderMode = 'acquire_release' | 'relaxed';
export type BackendKind = 'typed_mem_dma' | 'shm_open_mmap64';
export type SlotState = 'empty' | 'committed' | 'torn';
export type RingVerdict = 'VERIFIED_PASS' | 'CONTENTION_WARN' | 'RACE_FAULT';

export interface RingConfig {
  capacity: RingCapacity;
  alignment: AlignmentMode;
  ordering: MemoryOrderMode;
  backend: BackendKind;
  producerCpu: number;
  consumerCpu: number;
}

export interface CacheLineLayout {
  alignment: AlignmentMode;
  cacheLineBytes: number;
  headOffset: number;
  headOffsetHex: string;
  tailOffset: number;
  tailOffsetHex: string;
  slotsOffset: number;
  slotsOffsetHex: string;
  headCacheLine: number;
  tailCacheLine: number;
  falseSharingRisk: boolean;
  totalRegionBytes: number;
}

export interface RingSlot {
  index: number;
  offsetBytes: number;
  offsetHex: string;
  seq: number;
  timestampNs: number;
  crc32: string;
  payloadHex: string;
  state: SlotState;
  writeCount: number;
}

export interface RingTraceStep {
  id: number;
  actor: 'PRODUCER' | 'CONSUMER' | 'SHM';
  op: 'ACQUIRE_WRITE' | 'COMMIT_WRITE' | 'BACKPRESSURE_EAGAIN' | 'ACQUIRE_READ' | 'COMMIT_READ' | 'REORDER_FAULT' | 'CONFIG_CHANGE';
  slotIndex: number | null;
  head: number;
  tail: number;
  mesiEvent: 'NONE' | 'L1_SHARED_HIT' | 'MESI_RFO_BOUNCE' | 'RELAXED_TORN_LOAD';
  detail: string;
}

export interface RingMetrics {
  occupancy: number;
  fillRatio: number;
  producedFrames: number;
  consumedFrames: number;
  backpressureRetries: number;
  droppedFrames: number;
  l1Invalidations: number;
  tornReads: number;
  crcMismatches: number;
  throughputMops: number;
  p50LatencyNs: number;
  p99LatencyNs: number;
  verdict: RingVerdict;
}

export interface RingState {
  config: RingConfig;
  layout: CacheLineLayout;
  head: number;
  tail: number;
  cachedTail: number;
  cachedHead: number;
  nextSeq: number;
  stepCounter: number;
  slots: RingSlot[];
  metrics: RingMetrics;
  trace: RingTraceStep[];
}

export interface BenchVariantRow {
  id: string;
  label: string;
  alignment: AlignmentMode;
  ordering: MemoryOrderMode;
  backend: BackendKind;
  throughputMops: number;
  p50LatencyNs: number;
  p99LatencyNs: number;
  mesiBouncesPer1k: number;
  tornRatePct: number;
  verdict: RingVerdict;
}

export function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

export function formatHexOffset(bytes: number): string {
  return `0x${bytes.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function computeTagCrc32(seq: number, timestampNs: number): string {
  let x = (seq ^ ((timestampNs * 2654435761) >>> 0)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return `0x${x.toString(16).toUpperCase().padStart(8, '0')}`;
}

export function computeCacheLineLayout(
  alignment: AlignmentMode,
  capacity: RingCapacity,
): CacheLineLayout {
  const headOffset = 0x0010;
  const tailOffset = alignment === 'padded_64b' ? 0x0040 : 0x0018;
  const slotsOffset = alignment === 'padded_64b' ? 0x0080 : 0x0040;
  const headCacheLine = Math.floor(headOffset / CACHE_LINE_BYTES);
  const tailCacheLine = Math.floor(tailOffset / CACHE_LINE_BYTES);

  return {
    alignment,
    cacheLineBytes: CACHE_LINE_BYTES,
    headOffset,
    headOffsetHex: formatHexOffset(headOffset),
    tailOffset,
    tailOffsetHex: formatHexOffset(tailOffset),
    slotsOffset,
    slotsOffsetHex: formatHexOffset(slotsOffset),
    headCacheLine,
    tailCacheLine,
    falseSharingRisk: headCacheLine === tailCacheLine,
    totalRegionBytes: slotsOffset + capacity * SLOT_BYTES,
  };
}

function buildEmptySlots(capacity: RingCapacity, slotsOffset: number): RingSlot[] {
  const slots: RingSlot[] = [];
  for (let i = 0; i < capacity; i++) {
    const offsetBytes = slotsOffset + i * SLOT_BYTES;
    slots.push({
      index: i,
      offsetBytes,
      offsetHex: formatHexOffset(offsetBytes),
      seq: 0,
      timestampNs: 0,
      crc32: '0x00000000',
      payloadHex: '00 00 00 00',
      state: 'empty',
      writeCount: 0,
    });
  }
  return slots;
}

function deriveThroughputAndLatency(
  config: RingConfig,
  l1Invalidations: number,
  tornReads: number,
): {
  throughputMops: number;
  p50LatencyNs: number;
  p99LatencyNs: number;
  verdict: RingVerdict;
} {
  const crossCore = config.producerCpu !== config.consumerCpu;
  const backendBonus = config.backend === 'typed_mem_dma' ? 1.12 : 1.0;

  let baseMops = 148.5 * backendBonus;
  let p50 = config.backend === 'typed_mem_dma' ? 18 : 22;
  let p99 = config.backend === 'typed_mem_dma' ? 38 : 49;

  if (config.alignment === 'unpadded_packed' && crossCore) {
    baseMops = 31.4 * backendBonus;
    p50 = 96;
    p99 = 340;
  }

  let verdict: RingVerdict = 'VERIFIED_PASS';
  if (config.ordering === 'relaxed' || tornReads > 0) {
    verdict = 'RACE_FAULT';
    p99 = Math.max(p99, 285);
  } else if (config.alignment === 'unpadded_packed' && (crossCore || l1Invalidations > 0)) {
    verdict = 'CONTENTION_WARN';
  }

  return {
    throughputMops: Number(baseMops.toFixed(1)),
    p50LatencyNs: p50,
    p99LatencyNs: p99,
    verdict,
  };
}

export function createRingState(partialConfig?: Partial<RingConfig>): RingState {
  const config: RingConfig = {
    capacity: partialConfig?.capacity ?? 16,
    alignment: partialConfig?.alignment ?? 'padded_64b',
    ordering: partialConfig?.ordering ?? 'acquire_release',
    backend: partialConfig?.backend ?? 'shm_open_mmap64',
    producerCpu: partialConfig?.producerCpu ?? 0,
    consumerCpu: partialConfig?.consumerCpu ?? 1,
  };

  if (!isPowerOfTwo(config.capacity)) {
    throw new Error(`Ring capacity must be a power of two, received ${config.capacity}`);
  }

  const layout = computeCacheLineLayout(config.alignment, config.capacity);
  const perf = deriveThroughputAndLatency(config, 0, 0);

  return {
    config,
    layout,
    head: 0,
    tail: 0,
    cachedTail: 0,
    cachedHead: 0,
    nextSeq: 1,
    stepCounter: 0,
    slots: buildEmptySlots(config.capacity, layout.slotsOffset),
    metrics: {
      occupancy: 0,
      fillRatio: 0,
      producedFrames: 0,
      consumedFrames: 0,
      backpressureRetries: 0,
      droppedFrames: 0,
      l1Invalidations: 0,
      tornReads: 0,
      crcMismatches: 0,
      throughputMops: perf.throughputMops,
      p50LatencyNs: perf.p50LatencyNs,
      p99LatencyNs: perf.p99LatencyNs,
      verdict: perf.verdict,
    },
    trace: [
      {
        id: 0,
        actor: 'SHM',
        op: 'CONFIG_CHANGE',
        slotIndex: null,
        head: 0,
        tail: 0,
        mesiEvent: 'NONE',
        detail: `Attached ${config.backend === 'typed_mem_dma' ? 'posix_typed_mem_open(/memory/below4G)' : 'shm_open(/qnx_ringport_spsc)'} (${config.capacity} slots, ${layout.totalRegionBytes} B)`,
      },
    ],
  };
}

function appendTrace(trace: RingTraceStep[], entry: RingTraceStep): RingTraceStep[] {
  const next = [...trace, entry];
  return next.length > 24 ? next.slice(next.length - 24) : next;
}

function refreshMetrics(state: RingState): RingState {
  const occupancy = state.head - state.tail;
  const fillRatio = Number((occupancy / state.config.capacity).toFixed(3));
  const perf = deriveThroughputAndLatency(
    state.config,
    state.metrics.l1Invalidations,
    state.metrics.tornReads,
  );

  return {
    ...state,
    metrics: {
      ...state.metrics,
      occupancy,
      fillRatio,
      throughputMops: perf.throughputMops,
      p50LatencyNs: perf.p50LatencyNs,
      p99LatencyNs: perf.p99LatencyNs,
      verdict: perf.verdict,
    },
  };
}

export function stepRingProducerBurst(state: RingState, count = 1): RingState {
  let next = state;
  const mask = next.config.capacity - 1;
  const crossCore = next.config.producerCpu !== next.config.consumerCpu;

  for (let i = 0; i < count; i++) {
    const stepId = next.stepCounter + 1;
    let cachedTail = next.cachedTail;
    let l1Invalidations = next.metrics.l1Invalidations;

    if (next.head - cachedTail >= next.config.capacity) {
      cachedTail = next.tail;
      if (next.layout.falseSharingRisk && crossCore) {
        l1Invalidations += 1;
      }
      if (next.head - cachedTail >= next.config.capacity) {
        next = {
          ...next,
          cachedTail,
          stepCounter: stepId,
          metrics: {
            ...next.metrics,
            backpressureRetries: next.metrics.backpressureRetries + 1,
            l1Invalidations,
          },
          trace: appendTrace(next.trace, {
            id: stepId,
            actor: 'PRODUCER',
            op: 'BACKPRESSURE_EAGAIN',
            slotIndex: null,
            head: next.head,
            tail: next.tail,
            mesiEvent: next.layout.falseSharingRisk && crossCore ? 'MESI_RFO_BOUNCE' : 'NONE',
            detail: `Ring full (${next.config.capacity}/${next.config.capacity}); non-blocking EAGAIN retry without dropping frame`,
          }),
        };
        continue;
      }
    }

    const slotIndex = next.head & mask;
    const seq = next.nextSeq;
    const timestampNs = 1_000_000 + seq * 640;
    const isTorn = next.config.ordering === 'relaxed' && seq % 3 === 0;
    const crc32 = isTorn
      ? '0xDEAD0000'
      : computeTagCrc32(seq, timestampNs);
    const payloadHex = `${(seq & 0xff).toString(16).toUpperCase().padStart(2, '0')} ${((seq >> 4) & 0xff).toString(16).toUpperCase().padStart(2, '0')} A5 ${isTorn ? '00' : '5A'}`;

    const slots = next.slots.map((slot, idx) =>
      idx === slotIndex
        ? {
            ...slot,
            seq,
            timestampNs,
            crc32,
            payloadHex,
            state: (isTorn ? 'torn' : 'committed') as SlotState,
            writeCount: slot.writeCount + 1,
          }
        : slot,
    );

    if (next.layout.falseSharingRisk && crossCore) {
      l1Invalidations += 2;
    }

    const newHead = next.head + 1;
    next = {
      ...next,
      head: newHead,
      cachedTail,
      nextSeq: seq + 1,
      stepCounter: stepId,
      slots,
      metrics: {
        ...next.metrics,
        producedFrames: next.metrics.producedFrames + 1,
        l1Invalidations,
      },
      trace: appendTrace(next.trace, {
        id: stepId,
        actor: 'PRODUCER',
        op: isTorn ? 'REORDER_FAULT' : 'COMMIT_WRITE',
        slotIndex,
        head: newHead,
        tail: next.tail,
        mesiEvent: isTorn
          ? 'RELAXED_TORN_LOAD'
          : next.layout.falseSharingRisk && crossCore
            ? 'MESI_RFO_BOUNCE'
            : 'L1_SHARED_HIT',
        detail: isTorn
          ? `Slot[${slotIndex}] seq=${seq} visible before payload store (memory_order_relaxed)`
          : `Slot[${slotIndex}] seq=${seq} published via ${next.config.ordering === 'acquire_release' ? 'STLR release' : 'relaxed store'}`,
      }),
    };
  }

  return refreshMetrics(next);
}

export function stepRingConsumerDrain(state: RingState, count = 1): RingState {
  let next = state;
  const mask = next.config.capacity - 1;
  const crossCore = next.config.producerCpu !== next.config.consumerCpu;

  for (let i = 0; i < count; i++) {
    let cachedHead = next.cachedHead;
    let l1Invalidations = next.metrics.l1Invalidations;

    if (next.tail === cachedHead) {
      cachedHead = next.head;
      if (next.layout.falseSharingRisk && crossCore) {
        l1Invalidations += 1;
      }
      if (next.tail === cachedHead) {
        next = {
          ...next,
          cachedHead,
          metrics: {
            ...next.metrics,
            l1Invalidations,
          },
        };
        break;
      }
    }

    const stepId = next.stepCounter + 1;
    const slotIndex = next.tail & mask;
    const slot = next.slots[slotIndex];
    const expectedCrc = computeTagCrc32(slot.seq, slot.timestampNs);
    const torn = slot.state === 'torn' || (slot.seq > 0 && slot.crc32 !== expectedCrc);

    if (next.layout.falseSharingRisk && crossCore) {
      l1Invalidations += 2;
    }

    const slots = next.slots.map((item, idx) =>
      idx === slotIndex
        ? {
            ...item,
            state: 'empty' as SlotState,
          }
        : item,
    );

    const newTail = next.tail + 1;
    next = {
      ...next,
      tail: newTail,
      cachedHead,
      stepCounter: stepId,
      slots,
      metrics: {
        ...next.metrics,
        consumedFrames: next.metrics.consumedFrames + 1,
        l1Invalidations,
        tornReads: next.metrics.tornReads + (torn ? 1 : 0),
        crcMismatches: next.metrics.crcMismatches + (torn ? 1 : 0),
      },
      trace: appendTrace(next.trace, {
        id: stepId,
        actor: 'CONSUMER',
        op: torn ? 'REORDER_FAULT' : 'COMMIT_READ',
        slotIndex,
        head: next.head,
        tail: newTail,
        mesiEvent: torn
          ? 'RELAXED_TORN_LOAD'
          : next.layout.falseSharingRisk && crossCore
            ? 'MESI_RFO_BOUNCE'
            : 'L1_SHARED_HIT',
        detail: torn
          ? `CRC mismatch on Slot[${slotIndex}] seq=${slot.seq}: torn store observed under relaxed ordering`
          : `Drained Slot[${slotIndex}] seq=${slot.seq} CRC=${slot.crc32} via ${next.config.ordering === 'acquire_release' ? 'LDAR acquire' : 'relaxed load'}`,
      }),
    };
  }

  return refreshMetrics(next);
}

export function runRingTick(
  state: RingState,
  producerCount: number,
  consumerCount: number,
): RingState {
  const afterProduce = stepRingProducerBurst(state, producerCount);
  return stepRingConsumerDrain(afterProduce, consumerCount);
}

export function updateRingConfig(
  state: RingState,
  patch: Partial<RingConfig>,
): RingState {
  const nextConfig: RingConfig = {
    ...state.config,
    ...patch,
  };
  if (!isPowerOfTwo(nextConfig.capacity)) {
    throw new Error(`Ring capacity must be a power of two, received ${nextConfig.capacity}`);
  }

  const capacityChanged = nextConfig.capacity !== state.config.capacity;
  if (capacityChanged) {
    return createRingState(nextConfig);
  }

  const layout = computeCacheLineLayout(nextConfig.alignment, nextConfig.capacity);
  const slots = state.slots.map((slot, idx) => {
    const offsetBytes = layout.slotsOffset + idx * SLOT_BYTES;
    return {
      ...slot,
      offsetBytes,
      offsetHex: formatHexOffset(offsetBytes),
    };
  });

  const stepId = state.stepCounter + 1;
  const updated: RingState = {
    ...state,
    config: nextConfig,
    layout,
    stepCounter: stepId,
    slots,
    trace: appendTrace(state.trace, {
      id: stepId,
      actor: 'SHM',
      op: 'CONFIG_CHANGE',
      slotIndex: null,
      head: state.head,
      tail: state.tail,
      mesiEvent: 'NONE',
      detail: `Updated layout=${nextConfig.alignment}, ordering=${nextConfig.ordering}, backend=${nextConfig.backend}`,
    }),
  };

  return refreshMetrics(updated);
}

export function togglePaddingMode(state: RingState): RingState {
  const nextAlignment: AlignmentMode =
    state.config.alignment === 'padded_64b' ? 'unpadded_packed' : 'padded_64b';
  return updateRingConfig(state, { alignment: nextAlignment });
}

export function toggleOrderingMode(state: RingState): RingState {
  const nextOrdering: MemoryOrderMode =
    state.config.ordering === 'acquire_release' ? 'relaxed' : 'acquire_release';
  return updateRingConfig(state, { ordering: nextOrdering });
}

export function toggleBackendMode(state: RingState): RingState {
  const nextBackend: BackendKind =
    state.config.backend === 'shm_open_mmap64' ? 'typed_mem_dma' : 'shm_open_mmap64';
  return updateRingConfig(state, { backend: nextBackend });
}

export function resetRingState(state: RingState): RingState {
  return createRingState(state.config);
}

export function computeBenchComparison(
  capacity: RingCapacity,
  backend: BackendKind,
): BenchVariantRow[] {
  const variants: Array<{
    id: string;
    label: string;
    alignment: AlignmentMode;
    ordering: MemoryOrderMode;
  }> = [
    {
      id: 'qnx-padded-acqrel',
      label: '64B Padded + Acquire/Release',
      alignment: 'padded_64b',
      ordering: 'acquire_release',
    },
    {
      id: 'unpadded-false-share',
      label: 'Unpadded Packed + Acquire/Release',
      alignment: 'unpadded_packed',
      ordering: 'acquire_release',
    },
    {
      id: 'padded-relaxed-race',
      label: '64B Padded + Relaxed (Unsafe)',
      alignment: 'padded_64b',
      ordering: 'relaxed',
    },
  ];

  return variants.map((v) => {
    let sim = createRingState({
      capacity,
      alignment: v.alignment,
      ordering: v.ordering,
      backend,
      producerCpu: 0,
      consumerCpu: 1,
    });
    sim = runRingTick(sim, 12, 12);
    return {
      id: v.id,
      label: v.label,
      alignment: v.alignment,
      ordering: v.ordering,
      backend,
      throughputMops: sim.metrics.throughputMops,
      p50LatencyNs: sim.metrics.p50LatencyNs,
      p99LatencyNs: sim.metrics.p99LatencyNs,
      mesiBouncesPer1k:
        v.alignment === 'unpadded_packed' ? 1840 : 0,
      tornRatePct:
        v.ordering === 'relaxed'
          ? Number(((sim.metrics.tornReads / Math.max(1, sim.metrics.consumedFrames)) * 100).toFixed(1))
          : 0,
      verdict: sim.metrics.verdict,
    };
  });
}

export function exportAuditMarkdown(state: RingState): string {
  const lines = [
    '# QnxRingPort — SPSC Shared-Memory & Cache-Line Verification Audit',
    '',
    `- **Verdict:** \`${state.metrics.verdict}\``,
    `- **Backend:** \`${state.config.backend}\``,
    `- **Cache Alignment:** \`${state.config.alignment}\` (head=${state.layout.headOffsetHex} CL#${state.layout.headCacheLine}, tail=${state.layout.tailOffsetHex} CL#${state.layout.tailCacheLine})`,
    `- **Memory Ordering:** \`${state.config.ordering}\``,
    `- **Capacity:** \`${state.config.capacity}\` slots (${state.layout.totalRegionBytes} bytes)`,
    `- **Throughput / Latency:** \`${state.metrics.throughputMops} Mops/s\` | P50 \`${state.metrics.p50LatencyNs} ns\` | P99 \`${state.metrics.p99LatencyNs} ns\``,
    `- **Counters:** Produced=${state.metrics.producedFrames}, Consumed=${state.metrics.consumedFrames}, BackpressureRetries=${state.metrics.backpressureRetries}, Dropped=${state.metrics.droppedFrames}, L1Invalidations=${state.metrics.l1Invalidations}, TornReads=${state.metrics.tornReads}`,
    '',
    '## Recent Trace Events',
    '',
    '| Step | Actor | Operation | Slot | Head/Tail | MESI / Barrier | Detail |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const row of state.trace.slice(-8)) {
    lines.push(
      `| ${row.id} | ${row.actor} | ${row.op} | ${row.slotIndex ?? '-'} | ${row.head}/${row.tail} | ${row.mesiEvent} | ${row.detail} |`,
    );
  }

  return lines.join('\n');
}

export function exportAuditJson(state: RingState): string {
  return JSON.stringify(
    {
      product: 'QnxRingPort',
      target: 'QNX Neutrino 8.0 (x86_64 / AArch64)',
      config: state.config,
      layout: state.layout,
      metrics: state.metrics,
      head: state.head,
      tail: state.tail,
      recentTrace: state.trace.slice(-10),
    },
    null,
    2,
  );
}
