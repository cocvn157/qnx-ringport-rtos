# QnxRingPort — QNX Neutrino 8.0 POSIX Zero-Copy Lock-Free SPSC Ring Buffer Port

[![License: MIT](https://img.shields.io/badge/License-MIT-0369A1.svg)](LICENSE)

**QnxRingPort** (`qnx-ringport-rtos`) is an open-source **Category 5 (Open-Source Contribution & Ports)** C11 library port, host cache-line contention verifier, CLI audit tool, and 5-module `#codelab` porting guide targeting **QNX Neutrino 8.0** (`x86_64` and `AArch64`).

- **Live Porting Bench:** https://cocvn157.github.io/qnx-ringport-rtos/
- **Interactive 5-Module Porting Codelab:** https://cocvn157.github.io/qnx-ringport-rtos/#codelab
- **720p H.264 Demo Video:** https://cdn.jsdelivr.net/gh/cocvn157/qnx-ringport-rtos@media/qnx-ringport-demo.mp4

---

## Why This Port Exists

Generic POSIX/Linux SPSC ring buffers frequently break or stall when ported to multi-core QNX Neutrino 8.0 automotive and industrial targets:

1. **MESI False Sharing:** Packing `head` and `tail` into the same 64-byte cache line (`0x0010` and `0x0018`) forces cross-core L1d Read-For-Ownership (RFO) invalidations on every push/pop.
2. **Weak-Ordering Torn Reads:** Relying on `volatile` or `memory_order_relaxed` survives on x86_64 TSO but exposes torn payload reads on ARMv8/AArch64 targets.
3. **QNX Memory & Core Pinning Idioms:** Real QNX deployments benefit from `mmap64()`, optional `posix_typed_mem_open("/memory/below4G", ...)` contiguous DMA pools, `ThreadCtl(_NTO_TCTL_RUNMASK, ...)` core pinning, and `ClockCycles()` telemetry.

`qnx_target/include/qnx_spsc_ring.h` solves all three in a reusable, header-only MIT-licensed C11 implementation verified by compile-time `_Static_assert` checks.

---

## Architecture

| Layer | Path | Purpose |
| --- | --- | --- |
| **QNX C11 Header Port** | `qnx_target/include/qnx_spsc_ring.h` | Header-only SPSC ring (`_Alignas(64)` head/tail isolation, `<stdatomic.h>` `acquire`/`release`, `posix_typed_mem_open` + `shm_open`/`mmap64` fallback, zero-copy `acquire_write`/`commit_write`). |
| **QNX Target Benchmark** | `qnx_target/src/qnx_ring_bench.c` | Core-pinned (`_NTO_TCTL_RUNMASK`) 1M-frame integrity & throughput harness using `ClockCycles()` and `SYSPAGE_ENTRY(qtime)`. |
| **QNX Build Rules** | `qnx_target/Makefile` | Cross-compile targets for QNX SDP 8.0 (`qcc -Vgcc_ntox86_64`, `qcc -Vgcc_ntoaarch64le`) and POSIX host (`cc -std=c11`). |
| **Deterministic Host Engine** | `shared/ringEngine.ts`, `shared/scenarios.ts` | Models 64B cache-line offsets (`0x0000`–`0x0080`), MESI invalidations, `acquire_release` vs `relaxed` torn-read faults, `2^k` bitmask wraparound, and `.md`/`.json` audit export. |
| **CLI Verifier** | `shared/cli.ts` | Terminal commands (`list`, `verify`, `bench`) using Node `--experimental-strip-types`. |
| **Systems Manual UI & Codelab** | `web/` | Interactive SVG 64B cache-line & circular ring visualizer, live toggles, benchmark matrix, and 5-module `#codelab`. |

---

## Quick Start (Host Verification & UI)

```bash
npm install
npx tsc --noEmit
npx vitest run
npm run build
npm run dev
```

### CLI Verification

```bash
node --experimental-strip-types shared/cli.ts list
node --experimental-strip-types shared/cli.ts verify --scenario clean-qnx-shm-64b --format md
node --experimental-strip-types shared/cli.ts bench --capacity 16 --backend typed_mem_dma
```

### Building on QNX SDP 8.0

On a host with QNX SDP 8.0 (`qnxsdp-env.sh` sourced):

```bash
cd qnx_target
make qnx-x86_64
# or for ARMv8:
make qnx-aarch64
```

*Honest note:* Browser telemetry and Vitest tests run a deterministic host simulation of the C11 cache-line and memory-ordering model; native binary execution requires QNX SDP 8.0 `qcc` and a QNX Neutrino 8.0 target/VM.

---

## License

MIT License — Copyright (c) 2026 Luu Quoc Trung (`@cocvn157`). See [LICENSE](LICENSE).
