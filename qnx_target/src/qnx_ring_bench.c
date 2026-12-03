/*
 * qnx_ring_bench.c — QNX Neutrino 8.0 Core-Pinned SPSC Ring Benchmark & Integrity Self-Test
 *
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Luu Quoc Trung (@cocvn157)
 *
 * Pins producer to CPU 0 and consumer to CPU 1 (via ThreadCtl _NTO_TCTL_RUNMASK
 * on QNX Neutrino 8.0) and measures zero-copy throughput, backpressure retries,
 * and strict monotonic sequence + CRC32 integrity across 1,000,000 frames.
 */

#define _POSIX_C_SOURCE 200809L
#include "../include/qnx_spsc_ring.h"

#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

#ifdef __QNXNTO__
#include <sys/syspage.h>
#endif

#define BENCH_SHM_NAME "/qnx_ringport_spsc_v1"
#define BENCH_CAPACITY 1024U
#define BENCH_FRAMES   1000000ULL

typedef struct bench_ctx {
    qnx_spsc_shm_region_t *region;
    uint64_t               total_frames;
    uint64_t               torn_errors;
    uint64_t               elapsed_ns;
} bench_ctx_t;

static inline uint64_t now_ns(void) {
#ifdef __QNXNTO__
    uint64_t cycles = ClockCycles();
    uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    return (cycles * 1000000000ULL) / (cps ? cps : 1ULL);
#else
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ((uint64_t)ts.tv_sec * 1000000000ULL) + (uint64_t)ts.tv_nsec;
#endif
}

static inline void pin_thread_cpu(unsigned cpu_idx) {
#ifdef __QNXNTO__
    unsigned runmask = 1U << cpu_idx;
    (void)ThreadCtl(_NTO_TCTL_RUNMASK, (void *)(uintptr_t)runmask);
#else
    (void)cpu_idx;
#endif
}

static inline uint32_t fast_crc32_tag(uint64_t seq, uint64_t ts) {
    uint64_t x = seq ^ (ts * 0x9E3779B97F4A7C15ULL);
    x ^= x >> 33;
    x *= 0xFF51AFD7ED558CCDULL;
    x ^= x >> 33;
    return (uint32_t)(x & 0xFFFFFFFFULL);
}

static void *producer_worker(void *arg) {
    bench_ctx_t *ctx = (bench_ctx_t *)arg;
    pin_thread_cpu(0U);

    uint64_t t0 = now_ns();
    for (uint64_t seq = 1ULL; seq <= ctx->total_frames; ++seq) {
        qnx_ring_slot_t *slot = NULL;
        while ((slot = qnx_spsc_acquire_write(ctx->region)) == NULL) {
            /* Non-blocking spin yield on full backpressure */
        }
        uint64_t ts = t0 + seq;
        slot->seq = seq;
        slot->timestamp_ns = ts;
        slot->payload_len = 32U;
        slot->crc32 = fast_crc32_tag(seq, ts);
        slot->data[0] = (uint8_t)(seq & 0xFFU);
        qnx_spsc_commit_write(ctx->region);
    }
    return NULL;
}

static void *consumer_worker(void *arg) {
    bench_ctx_t *ctx = (bench_ctx_t *)arg;
    pin_thread_cpu(1U);

    uint64_t t0 = now_ns();
    uint64_t expected_seq = 1ULL;
    while (expected_seq <= ctx->total_frames) {
        const qnx_ring_slot_t *slot = qnx_spsc_acquire_read(ctx->region);
        if (slot == NULL) {
            continue;
        }
        uint32_t expected_crc = fast_crc32_tag(slot->seq, slot->timestamp_ns);
        if (slot->seq != expected_seq || slot->crc32 != expected_crc) {
            ctx->torn_errors++;
        }
        qnx_spsc_commit_read(ctx->region);
        expected_seq++;
    }
    ctx->elapsed_ns = now_ns() - t0;
    return NULL;
}

int main(void) {
    qnx_spsc_handle_t handle;
    int rc = qnx_spsc_shm_attach(&handle, BENCH_SHM_NAME, "/memory/below4G", BENCH_CAPACITY, true);
    if (rc != 0) {
        fprintf(stderr, "qnx_spsc_shm_attach failed: %s\n", strerror(-rc));
        return EXIT_FAILURE;
    }

    bench_ctx_t ctx = {
        .region = handle.region,
        .total_frames = BENCH_FRAMES,
        .torn_errors = 0ULL,
        .elapsed_ns = 0ULL,
    };

    pthread_t prod_thr, cons_thr;
    pthread_create(&cons_thr, NULL, consumer_worker, &ctx);
    pthread_create(&prod_thr, NULL, producer_worker, &ctx);

    pthread_join(prod_thr, NULL);
    pthread_join(cons_thr, NULL);

    double sec = (double)ctx.elapsed_ns / 1e9;
    double mops = sec > 0.0 ? ((double)ctx.total_frames / 1e6) / sec : 0.0;

    printf("[QnxRingPort] backend=%s capacity=%u frames=%llu\n",
           handle.used_typed_mem ? "posix_typed_mem_open" : "shm_open+mmap64",
           BENCH_CAPACITY,
           (unsigned long long)ctx.total_frames);
    printf("[QnxRingPort] elapsed=%.3f ms throughput=%.2f Mops/s torn_errors=%llu retries=%llu\n",
           (double)ctx.elapsed_ns / 1e6,
           mops,
           (unsigned long long)ctx.torn_errors,
           (unsigned long long)handle.region->overrun_retries);

    qnx_spsc_shm_detach(&handle, BENCH_SHM_NAME);
    return ctx.torn_errors == 0ULL ? EXIT_SUCCESS : EXIT_FAILURE;
}
