# Devpost Submission — QnxRingPort (`qnx-ringport-rtos`)

- **Track / Category:** Category 5 — Open-Source Contribution & Ports
- **Author:** Luu Quoc Trung (`@cocvn157`)
- **Repository:** https://github.com/cocvn157/qnx-ringport-rtos
- **Live Porting Bench:** https://cocvn157.github.io/qnx-ringport-rtos/
- **Live 5-Module Codelab:** https://cocvn157.github.io/qnx-ringport-rtos/#codelab
- **720p Demo Video:** https://cdn.jsdelivr.net/gh/cocvn157/qnx-ringport-rtos@media/qnx-ringport-demo.mp4
- **License:** MIT

---

## Inspiration

High-frequency IPC pipelines on QNX Neutrino 8.0 (sensor fusion, telemetry logging, control loops) often begin by porting an existing POSIX/Linux single-producer single-consumer (SPSC) lock-free ring buffer. In practice, naive ports suffer two silent regressions when moved onto multi-core QNX `x86_64` and `AArch64` targets:

1. **Cross-core MESI false sharing** when `head` and `tail` counters share a 64-byte cache line.
2. **Torn reads on weak memory models (ARMv8)** when legacy `volatile` qualifiers or `memory_order_relaxed` replace proper `acquire`/`release` (`STLR`/`LDAR`) barriers.

**QnxRingPort** provides a clean, MIT-licensed, header-only C11 SPSC ring buffer tailored for QNX Neutrino 8.0 alongside a deterministic host cache-line simulator, CLI verifier, and interactive 5-module porting codelab (`#codelab`).

## What It Does

- **Reusable QNX 8.0 Header Port (`qnx_target/include/qnx_spsc_ring.h`):**
  - Isolates producer `head` (`0x0010`, Cache Line 0) and consumer `tail` (`0x0040`, Cache Line 1) using C11 `_Alignas(64)` and compile-time `_Static_assert(offsetof(...))` guards.
  - Enforces portable `<stdatomic.h>` `memory_order_release` / `memory_order_acquire` synchronization.
  - Supports QNX `posix_typed_mem_open("/memory/below4G", ...)` contiguous DMA pools with automatic `shm_open` + `ftruncate` + `mmap64` POSIX fallback.
  - Provides zero-copy slot reservation (`qnx_spsc_acquire_write`, `qnx_spsc_commit_write`, `qnx_spsc_acquire_read`, `qnx_spsc_commit_read`) with power-of-two bitmask wraparound (`idx & mask`) and non-blocking `EAGAIN` backpressure.
- **QNX Core-Pinned Benchmark Harness (`qnx_target/src/qnx_ring_bench.c`):**
  - Pins producer and consumer threads to separate cores via `ThreadCtl(_NTO_TCTL_RUNMASK, ...)` and measures 1,000,000 zero-copy frames via `ClockCycles()` / `SYSPAGE_ENTRY(qtime)`.
- **Host Porting Bench & Interactive SVG Schematic (`web/`):**
  - Real-time 64-byte cache-line memory map (`0x0000`–`0x0080+`) and circular `2^k` ring wraparound visualizer.
  - Four built-in porting scenarios (`Clean QNX Shm SPSC 64B-Aligned`, `Unpadded False-Sharing Cache Thrash`, `Relaxed Ordering Torn Read Fault`, `Overrun Backpressure & Drop-Free Recovery`) plus live toggles and `.md`/`.json` audit export.
- **5-Module QNX Porting Codelab (`#codelab`):**
  - Step-by-step developer guide covering `shm_open` vs `posix_typed_mem_open`, `_Alignas(64)` MESI isolation, C11 `STLR`/`LDAR` ordering, `2^k` backpressure, and `ThreadCtl`/`ClockCycles()` benchmarking.

## How We Built It

- **Target C11 Port:** `qnx_target/include/qnx_spsc_ring.h`, `qnx_target/src/qnx_ring_bench.c`, `qnx_target/Makefile` (`qcc -Vgcc_ntox86_64` and `qcc -Vgcc_ntoaarch64le`).
- **Deterministic Simulation & CLI:** TypeScript (`shared/ringEngine.ts`, `shared/scenarios.ts`, `shared/codelab.ts`, `shared/cli.ts`), verified with **50 Vitest unit tests** (`0` failed, `0` skipped) and strict `tsc --noEmit`.
- **Frontend UI:** React 19, TypeScript, Vite 7, Tailwind CSS v4, bundled `@fontsource/ibm-plex-sans` & `@fontsource/ibm-plex-mono`, and `lucide-react` icons.

## Honest Scope & Verification

- The C11 QNX target source is structured and statically verified for QNX SDP 8.0 (`qcc`), while the browser workbench and 50-test Vitest suite verify the deterministic host cache-line and memory-ordering model.
- Live GitHub Pages (`#` and `#codelab`), Playwright headless Chrome checks (`CONSOLE_ERR=0`, `PAGE_ERR=0`, `BROKEN_IMG=0`, `MOBILE_OVERFLOW=False`), and the 720p H.264 demo video (`ffprobe` verified) were all tested end-to-end.
