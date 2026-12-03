export interface CodelabModule {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  durationMin: number;
  apiFocus: string[];
  explanation: string[];
  codeSnippet: string;
  pitfall: string;
  verificationCheck: string;
}

export const CODELAB_MODULES: CodelabModule[] = [
  {
    id: 'mod-1-shm-typed-mem',
    number: '01',
    title: 'POSIX shm_open vs QNX posix_typed_mem_open',
    subtitle: 'Mapping deterministic shared memory and DMA-contiguous pools across QNX processes',
    durationMin: 8,
    apiFocus: ['shm_open()', 'ftruncate()', 'mmap64()', 'posix_typed_mem_open()'],
    explanation: [
      'Standard Linux/POSIX lock-free rings rely on shm_open() + mmap() backed by anonymous page-cache memory. When porting to QNX Neutrino 8.0 for sensor or FPGA pipelines, you can optionally swap the file descriptor source to posix_typed_mem_open("/memory/below4G", O_RDWR, POSIX_TYPED_MEM_ALLOCATE_CONTIG) while keeping the exact same zero-copy ring header.',
      'QNX provides mmap64() for 64-bit physical address space compatibility, and shm_open() resides directly inside /dev/shmem managed by procnto.',
    ],
    codeSnippet: `int fd = -1;
#ifdef __QNXNTO__
fd = posix_typed_mem_open("/memory/below4G", O_RDWR,
                          POSIX_TYPED_MEM_ALLOCATE_CONTIG);
#endif
if (fd < 0) {
    fd = shm_open("/qnx_ringport_spsc_v1", O_CREAT | O_RDWR, 0660);
    ftruncate(fd, (off_t)region_bytes);
}
void *addr = mmap64(NULL, region_bytes, PROT_READ | PROT_WRITE,
                    MAP_SHARED, fd, 0);`,
    pitfall:
      'Forgetting ftruncate() after shm_open(O_CREAT) leaves the /dev/shmem object at 0 bytes and triggers SIGBUS on the first atomic_init() write.',
    verificationCheck:
      'Validate non-NULL mmap64() return, check reg->magic == 0x51524E47, and verify shm_unlink() cleanup on owner exit.',
  },
  {
    id: 'mod-2-cache-line-pad',
    number: '02',
    title: 'Eliminating MESI False Sharing with _Alignas(64)',
    subtitle: 'Isolating producer head and consumer tail onto separate L1 cache lines',
    durationMin: 10,
    apiFocus: ['_Alignas(64)', '_Static_assert', 'offsetof()', 'CACHE_LINE_SIZE'],
    explanation: [
      'When head and tail sit adjacent in a packed struct (0x0010 and 0x0018), CPU 0 writing head invalidates the entire 64-byte Cache Line 0 in CPU 1 L1d cache. CPU 1 must stall on a Read-For-Ownership (RFO) bus transaction just to read tail.',
      'Using C11 _Alignas(64) pushes tail to offset 0x0040 (Cache Line 1) and the slot array to 0x0080 (Cache Line 2). Compile-time _Static_assert checks guarantee the port never regresses across compiler versions.',
    ],
    codeSnippet: `typedef struct qnx_spsc_shm_region {
    _Alignas(64) uint32_t magic;
    uint32_t capacity;
    uint32_t mask;
    _Atomic uint64_t head;
    uint64_t cached_tail;
    uint8_t pad_line0[64 - 28];

    _Alignas(64) _Atomic uint64_t tail;
    uint64_t cached_head;
    uint8_t pad_line1[64 - 16];

    _Alignas(64) qnx_ring_slot_t slots[];
} qnx_spsc_shm_region_t;

_Static_assert(offsetof(qnx_spsc_shm_region_t, tail) == 64,
               "tail must isolate on Cache Line 1");`,
    pitfall:
      'Using __attribute__((packed)) on IPC structs strips cache-line alignment and drops cross-core throughput by more than 4x.',
    verificationCheck:
      'Assert offsetof(region, tail) == 64 and offsetof(region, slots) == 128 at compile time via _Static_assert.',
  },
  {
    id: 'mod-3-stdatomic-barriers',
    number: '03',
    title: 'C11 <stdatomic.h> Acquire/Release on ARMv8 & x86_64',
    subtitle: 'Replacing x86-only volatile hacks with portable C11 memory ordering',
    durationMin: 12,
    apiFocus: ['memory_order_release', 'memory_order_acquire', 'memory_order_relaxed', 'STLR / LDAR'],
    explanation: [
      'Many legacy ring buffers rely on volatile pointers and compiler barriers (asm volatile("" ::: "memory")), which happen to survive on strongly ordered x86_64 TSO but silently corrupt data on QNX AArch64 targets (NXP i.MX8, Qualcomm Snapdragon Ride, Jetson Orin).',
      'C11 atomic_store_explicit(&reg->head, next, memory_order_release) emits a single ARMv8 STLR instruction, ensuring every payload byte in slots[idx] is globally visible before the consumer atomic_load_explicit(..., memory_order_acquire) (LDAR) observes the new head.',
    ],
    codeSnippet: `static inline void qnx_spsc_commit_write(qnx_spsc_shm_region_t *reg) {
    uint64_t h = atomic_load_explicit(&reg->head, memory_order_relaxed);
    /* Guarantees payload writes complete before head advances */
    atomic_store_explicit(&reg->head, h + 1ULL, memory_order_release);
}

static inline const qnx_ring_slot_t *qnx_spsc_acquire_read(
        qnx_spsc_shm_region_t *reg) {
    uint64_t t = atomic_load_explicit(&reg->tail, memory_order_relaxed);
    if (t == reg->cached_head) {
        reg->cached_head = atomic_load_explicit(&reg->head,
                                                memory_order_acquire);
        if (t == reg->cached_head) return NULL;
    }
    return &reg->slots[t & reg->mask];
}`,
    pitfall:
      'Downgrading commit_write or acquire_read to memory_order_relaxed creates torn reads where seq advances before crc32 and data[] reach RAM.',
    verificationCheck:
      'Verify 0 torn reads and 0 CRC32 mismatches across 1,000,000 frames under simultaneous cross-core load.',
  },
  {
    id: 'mod-4-power2-backpressure',
    number: '04',
    title: 'Power-of-Two Wraparound & Zero-Drop Backpressure',
    subtitle: 'Branchless bitmask indexing and shadow-index caching',
    durationMin: 8,
    apiFocus: ['head & mask', 'cached_tail', 'overrun_retries', 'EAGAIN'],
    explanation: [
      'Restricting ring capacity to 2^k turns expensive integer modulo (%) into a single-cycle bitwise AND (head & (capacity - 1)).',
      'Because the producer caches cached_tail in Cache Line 0 and the consumer caches cached_head in Cache Line 1, neither core reads the remote atomic variable unless its local shadow indicates empty or full—cutting cross-core coherence traffic to near zero.',
    ],
    codeSnippet: `if ((head - reg->cached_tail) >= reg->capacity) {
    reg->cached_tail = atomic_load_explicit(&reg->tail,
                                            memory_order_acquire);
    if ((head - reg->cached_tail) >= reg->capacity) {
        reg->overrun_retries++;
        return NULL; /* Backpressure: never overwrite unconsumed slot */
    }
}
return &reg->slots[head & reg->mask];`,
    pitfall:
      'Allowing modulo wrap on non-power-of-two capacities or using signed int32 indices causes wraparound corruption when counters cross 2^31.',
    verificationCheck:
      'Test ring full boundary at capacity=8, confirm EAGAIN returns NULL with 0 dropped frames, and drain to resume.',
  },
  {
    id: 'mod-5-qnx-runmask-bench',
    number: '05',
    title: 'Core Pinning & ClockCycles() Benchmarking on QNX 8.0',
    subtitle: 'Reproducing deterministic cross-core telemetry with qcc and ThreadCtl',
    durationMin: 9,
    apiFocus: ['ThreadCtl(_NTO_TCTL_RUNMASK)', 'ClockCycles()', 'SYSPAGE_ENTRY(qtime)', 'qcc'],
    explanation: [
      'Running producer and consumer on the same core hides false sharing. On QNX Neutrino 8.0, ThreadCtl(_NTO_TCTL_RUNMASK, (void *)(1U << cpu)) locks producer to CPU 0 and consumer to CPU 1 so cache-line effects are measured honestly.',
      'ClockCycles() normalized by SYSPAGE_ENTRY(qtime)->cycles_per_sec provides sub-nanosecond overhead timing without kernel-call syscall jitter.',
    ],
    codeSnippet: `unsigned runmask = 1U << cpu_idx;
ThreadCtl(_NTO_TCTL_RUNMASK, (void *)(uintptr_t)runmask);

uint64_t cycles = ClockCycles();
uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
uint64_t ns = (cycles * 1000000000ULL) / cps;`,
    pitfall:
      'Benchmarking with clock_gettime() inside the inner frame loop adds syscall latency that masks the actual 18ns SPSC slot transfer cost.',
    verificationCheck:
      'Compile qnx_ring_bench.c with qcc -Vgcc_ntox86_64 or qcc -Vgcc_ntoaarch64le and inspect throughput and torn_errors=0.',
  },
];
