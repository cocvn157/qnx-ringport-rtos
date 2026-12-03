/*
 * qnx_spsc_ring.h — QNX Neutrino 8.0 Zero-Copy Lock-Free SPSC Ring Buffer Port
 *
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Luu Quoc Trung (@cocvn157)
 *
 * Designed for QNX SDP 8.0 (x86_64 & AArch64) with strict C11 <stdatomic.h>
 * acquire/release semantics, 64-byte cache-line separation between producer
 * head and consumer tail to eliminate MESI false sharing, and optional
 * posix_typed_mem_open() DMA-contiguous backing with shm_open() + mmap64()
 * fallback.
 */

#ifndef QNX_SPSC_RING_H
#define QNX_SPSC_RING_H

#include <errno.h>
#include <fcntl.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#ifdef __QNXNTO__
#include <sys/neutrino.h>
#include <sys/typed_mem.h>
#endif

#ifdef __cplusplus
extern "C" {
#endif

#ifndef QNX_RING_CACHE_LINE
#define QNX_RING_CACHE_LINE 64U
#endif

#define QNX_RING_MAGIC 0x51524E47U /* 'QRNG' */
#define QNX_RING_VERSION 1U
#define QNX_RING_SLOT_BYTES 64U

typedef struct qnx_ring_slot {
    uint64_t seq;
    uint64_t timestamp_ns;
    uint32_t payload_len;
    uint32_t crc32;
    uint8_t  data[40];
} qnx_ring_slot_t;

_Static_assert(sizeof(qnx_ring_slot_t) == QNX_RING_SLOT_BYTES,
               "qnx_ring_slot_t must be exactly 64 bytes (1 cache line)");

/*
 * Shared-memory header layout:
 *   Cache Line 0 (0x0000..0x003F): Immutable config + producer atomic head
 *   Cache Line 1 (0x0040..0x007F): Consumer atomic tail + diagnostics
 *   Cache Line 2+ (0x0080...):     2^k aligned 64B slot payload array
 */
typedef struct qnx_spsc_shm_region {
    /* Cache Line 0 — Producer-owned write domain */
    _Alignas(QNX_RING_CACHE_LINE) uint32_t magic;
    uint32_t version;
    uint32_t capacity;
    uint32_t mask;
    _Atomic uint64_t head;
    uint64_t cached_tail;
    uint8_t  pad_line0[QNX_RING_CACHE_LINE - 32U];

    /* Cache Line 1 — Consumer-owned write domain */
    _Alignas(QNX_RING_CACHE_LINE) _Atomic uint64_t tail;
    uint64_t cached_head;
    uint64_t overrun_retries;
    uint64_t reserved_flags;
    uint8_t  pad_line1[QNX_RING_CACHE_LINE - 32U];

    /* Cache Line 2+ — Zero-copy slot ring */
    _Alignas(QNX_RING_CACHE_LINE) qnx_ring_slot_t slots[];
} qnx_spsc_shm_region_t;

_Static_assert(offsetof(qnx_spsc_shm_region_t, tail) == QNX_RING_CACHE_LINE,
               "tail must begin on Cache Line 1 (0x40) to prevent false sharing");
_Static_assert(offsetof(qnx_spsc_shm_region_t, slots) == QNX_RING_CACHE_LINE * 2U,
               "slots[] must align on Cache Line 2 (0x80)");

typedef struct qnx_spsc_handle {
    int                    fd;
    size_t                 mapped_bytes;
    bool                   is_owner;
    bool                   used_typed_mem;
    qnx_spsc_shm_region_t *region;
} qnx_spsc_handle_t;

static inline bool qnx_spsc_is_pow2(uint32_t v) {
    return (v >= 2U) && ((v & (v - 1U)) == 0U);
}

static inline size_t qnx_spsc_region_bytes(uint32_t capacity) {
    return sizeof(qnx_spsc_shm_region_t) + ((size_t)capacity * sizeof(qnx_ring_slot_t));
}

/*
 * Attach or create a shared-memory SPSC ring.
 * When typed_mem_path is non-NULL on QNX Neutrino (__QNXNTO__), opens a
 * contiguous DMA pool via posix_typed_mem_open() before falling back to
 * POSIX shm_open() + mmap64().
 */
static inline int qnx_spsc_shm_attach(
    qnx_spsc_handle_t *out,
    const char        *shm_name,
    const char        *typed_mem_path,
    uint32_t           capacity,
    bool               create_owner
) {
    if (!out || !shm_name || !qnx_spsc_is_pow2(capacity)) {
        return -EINVAL;
    }

    memset(out, 0, sizeof(*out));
    out->fd = -1;
    out->is_owner = create_owner;
    out->mapped_bytes = qnx_spsc_region_bytes(capacity);

    int fd = -1;
#ifdef __QNXNTO__
    if (typed_mem_path != NULL) {
        fd = posix_typed_mem_open(typed_mem_path, O_RDWR, POSIX_TYPED_MEM_ALLOCATE_CONTIG);
        if (fd >= 0) {
            out->used_typed_mem = true;
        }
    }
#else
    (void)typed_mem_path;
#endif

    if (fd < 0) {
        int oflag = create_owner ? (O_CREAT | O_RDWR) : O_RDWR;
        fd = shm_open(shm_name, oflag, S_IRUSR | S_IWUSR | S_IRGRP | S_IWGRP);
        if (fd < 0) {
            return -errno;
        }
        if (create_owner && ftruncate(fd, (off_t)out->mapped_bytes) != 0) {
            int err = errno;
            close(fd);
            return -err;
        }
    }

#ifdef __QNXNTO__
    void *addr = mmap64(NULL, out->mapped_bytes, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
#else
    void *addr = mmap(NULL, out->mapped_bytes, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
#endif
    if (addr == MAP_FAILED) {
        int err = errno;
        close(fd);
        return -err;
    }

    qnx_spsc_shm_region_t *reg = (qnx_spsc_shm_region_t *)addr;
    if (create_owner) {
        memset(reg, 0, out->mapped_bytes);
        reg->magic = QNX_RING_MAGIC;
        reg->version = QNX_RING_VERSION;
        reg->capacity = capacity;
        reg->mask = capacity - 1U;
        atomic_init(&reg->head, 0ULL);
        atomic_init(&reg->tail, 0ULL);
        atomic_thread_fence(memory_order_seq_cst);
    } else {
        if (reg->magic != QNX_RING_MAGIC || reg->version != QNX_RING_VERSION ||
            reg->capacity != capacity) {
            munmap(addr, out->mapped_bytes);
            close(fd);
            return -EPROTO;
        }
    }

    out->fd = fd;
    out->region = reg;
    return 0;
}

static inline void qnx_spsc_shm_detach(qnx_spsc_handle_t *handle, const char *shm_name) {
    if (!handle) {
        return;
    }
    if (handle->region != NULL) {
        munmap((void *)handle->region, handle->mapped_bytes);
        handle->region = NULL;
    }
    if (handle->fd >= 0) {
        close(handle->fd);
        handle->fd = -1;
    }
    if (handle->is_owner && !handle->used_typed_mem && shm_name != NULL) {
        shm_unlink(shm_name);
    }
}

/*
 * Zero-copy producer API:
 *   1. Call qnx_spsc_acquire_write() to get direct pointer into shared slot.
 *   2. Fill payload fields directly in mapped SHM (no intermediate memcpy).
 *   3. Call qnx_spsc_commit_write() to publish with memory_order_release.
 */
static inline qnx_ring_slot_t *qnx_spsc_acquire_write(qnx_spsc_shm_region_t *reg) {
    const uint64_t head = atomic_load_explicit(&reg->head, memory_order_relaxed);
    if ((head - reg->cached_tail) >= reg->capacity) {
        reg->cached_tail = atomic_load_explicit(&reg->tail, memory_order_acquire);
        if ((head - reg->cached_tail) >= reg->capacity) {
            reg->overrun_retries++;
            return NULL; /* Ring full — caller applies non-blocking backpressure */
        }
    }
    return &reg->slots[head & reg->mask];
}

static inline void qnx_spsc_commit_write(qnx_spsc_shm_region_t *reg) {
    const uint64_t head = atomic_load_explicit(&reg->head, memory_order_relaxed);
    atomic_store_explicit(&reg->head, head + 1ULL, memory_order_release);
}

/*
 * Zero-copy consumer API:
 *   1. Call qnx_spsc_acquire_read() with memory_order_acquire barrier.
 *   2. Inspect/process slot directly in mapped SHM.
 *   3. Call qnx_spsc_commit_read() to advance tail with memory_order_release.
 */
static inline const qnx_ring_slot_t *qnx_spsc_acquire_read(qnx_spsc_shm_region_t *reg) {
    const uint64_t tail = atomic_load_explicit(&reg->tail, memory_order_relaxed);
    if (tail == reg->cached_head) {
        reg->cached_head = atomic_load_explicit(&reg->head, memory_order_acquire);
        if (tail == reg->cached_head) {
            return NULL; /* Ring empty */
        }
    }
    return &reg->slots[tail & reg->mask];
}

static inline void qnx_spsc_commit_read(qnx_spsc_shm_region_t *reg) {
    const uint64_t tail = atomic_load_explicit(&reg->tail, memory_order_relaxed);
    atomic_store_explicit(&reg->tail, tail + 1ULL, memory_order_release);
}

#ifdef __cplusplus
}
#endif

#endif /* QNX_SPSC_RING_H */
