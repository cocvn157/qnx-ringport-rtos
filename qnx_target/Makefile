# QnxRingPort — QNX Neutrino 8.0 & POSIX Host Makefile
# Target: QNX SDP 8.0 qcc (x86_64 / aarch64le) or POSIX C11 host compiler

QCC ?= qcc
CC  ?= cc

CFLAGS_COMMON = -std=c11 -O2 -Wall -Wextra -Werror -Iinclude
LDFLAGS_QNX   = -pthread
LDFLAGS_POSIX = -pthread -lrt

.PHONY: all qnx-x86_64 qnx-aarch64 host clean

all: qnx-x86_64

qnx-x86_64:
	$(QCC) -Vgcc_ntox86_64 $(CFLAGS_COMMON) src/qnx_ring_bench.c -o build/qnx_ring_bench_x86_64 $(LDFLAGS_QNX)

qnx-aarch64:
	$(QCC) -Vgcc_ntoaarch64le $(CFLAGS_COMMON) src/qnx_ring_bench.c -o build/qnx_ring_bench_aarch64 $(LDFLAGS_QNX)

host:
	mkdir -p build
	$(CC) $(CFLAGS_COMMON) src/qnx_ring_bench.c -o build/qnx_ring_bench_host $(LDFLAGS_POSIX)

clean:
	rm -rf build
