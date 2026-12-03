import {
  createRingState,
  runRingTick,
  stepRingConsumerDrain,
  stepRingProducerBurst,
  type RingConfig,
  type RingState,
} from './ringEngine.ts';

export interface PortScenario {
  id: string;
  name: string;
  shortLabel: string;
  summary: string;
  qnxContext: string;
  config: RingConfig;
  buildState: () => RingState;
}

export const PORT_SCENARIOS: PortScenario[] = [
  {
    id: 'clean-qnx-shm-64b',
    name: 'Clean QNX Shm SPSC 64B-Aligned',
    shortLabel: '64B Aligned Shm',
    summary:
      'Producer head (0x0010, CL#0) and consumer tail (0x0040, CL#1) live on isolated 64-byte cache lines with C11 acquire/release barriers.',
    qnxContext: 'shm_open + mmap64 + _Alignas(64) + STLR/LDAR',
    config: {
      capacity: 16,
      alignment: 'padded_64b',
      ordering: 'acquire_release',
      backend: 'shm_open_mmap64',
      producerCpu: 0,
      consumerCpu: 1,
    },
    buildState: () => {
      let s = createRingState({
        capacity: 16,
        alignment: 'padded_64b',
        ordering: 'acquire_release',
        backend: 'shm_open_mmap64',
        producerCpu: 0,
        consumerCpu: 1,
      });
      s = runRingTick(s, 10, 6);
      return s;
    },
  },
  {
    id: 'unpadded-false-sharing',
    name: 'Unpadded False-Sharing Cache Thrash',
    shortLabel: 'False Sharing',
    summary:
      'Head (0x0010) and tail (0x0018) share Cache Line 0. Concurrent CPU 0 / CPU 1 writes trigger continuous MESI RFO invalidations.',
    qnxContext: 'Packed struct without _Alignas(64) padding',
    config: {
      capacity: 16,
      alignment: 'unpadded_packed',
      ordering: 'acquire_release',
      backend: 'shm_open_mmap64',
      producerCpu: 0,
      consumerCpu: 1,
    },
    buildState: () => {
      let s = createRingState({
        capacity: 16,
        alignment: 'unpadded_packed',
        ordering: 'acquire_release',
        backend: 'shm_open_mmap64',
        producerCpu: 0,
        consumerCpu: 1,
      });
      s = runRingTick(s, 14, 10);
      return s;
    },
  },
  {
    id: 'relaxed-torn-read',
    name: 'Relaxed Ordering Torn Read Fault',
    shortLabel: 'Relaxed Race',
    summary:
      'Replacing release/acquire barriers with memory_order_relaxed allows the consumer to observe an incremented head before payload stores commit.',
    qnxContext: 'ARMv8 weak ordering without STLR/LDAR barriers',
    config: {
      capacity: 16,
      alignment: 'padded_64b',
      ordering: 'relaxed',
      backend: 'typed_mem_dma',
      producerCpu: 0,
      consumerCpu: 1,
    },
    buildState: () => {
      let s = createRingState({
        capacity: 16,
        alignment: 'padded_64b',
        ordering: 'relaxed',
        backend: 'typed_mem_dma',
        producerCpu: 0,
        consumerCpu: 1,
      });
      s = runRingTick(s, 9, 9);
      return s;
    },
  },
  {
    id: 'overrun-backpressure',
    name: 'Overrun Backpressure & Drop-Free Recovery',
    shortLabel: 'Backpressure',
    summary:
      'An 8-slot typed-memory ring absorbs a 12-frame producer burst via non-blocking EAGAIN retries with zero dropped frames after consumer drain.',
    qnxContext: 'posix_typed_mem_open(/memory/below4G) + shadow tail',
    config: {
      capacity: 8,
      alignment: 'padded_64b',
      ordering: 'acquire_release',
      backend: 'typed_mem_dma',
      producerCpu: 0,
      consumerCpu: 1,
    },
    buildState: () => {
      let s = createRingState({
        capacity: 8,
        alignment: 'padded_64b',
        ordering: 'acquire_release',
        backend: 'typed_mem_dma',
        producerCpu: 0,
        consumerCpu: 1,
      });
      s = stepRingProducerBurst(s, 11);
      s = stepRingConsumerDrain(s, 4);
      return s;
    },
  },
];

export function getScenarioById(id: string): PortScenario {
  return PORT_SCENARIOS.find((s) => s.id === id) ?? PORT_SCENARIOS[0];
}
