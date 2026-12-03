import type { RingState } from '@shared/ringEngine';

interface CacheLineRingSvgProps {
  state: RingState;
}

export function CacheLineRingSvg({ state }: CacheLineRingSvgProps) {
  const { config, layout, head, tail, slots } = state;
  const capacity = config.capacity;
  const mask = capacity - 1;
  const headSlot = head & mask;
  const tailSlot = tail & mask;
  const isPadded = config.alignment === 'padded_64b';
  const isRelaxed = config.ordering === 'relaxed';

  // Ring geometry (right half of schematic)
  const cx = 560;
  const cy = 160;
  const outerR = 112;
  const innerR = 72;
  const labelR = 128;

  const slotAngles = slots.map((slot, idx) => {
    const step = (Math.PI * 2) / capacity;
    const startAngle = -Math.PI / 2 + idx * step;
    const endAngle = startAngle + step - 0.035;
    const midAngle = (startAngle + endAngle) / 2;

    const x1 = cx + Math.cos(startAngle) * innerR;
    const y1 = cy + Math.sin(startAngle) * innerR;
    const x2 = cx + Math.cos(startAngle) * outerR;
    const y2 = cy + Math.sin(startAngle) * outerR;
    const x3 = cx + Math.cos(endAngle) * outerR;
    const y3 = cy + Math.sin(endAngle) * outerR;
    const x4 = cx + Math.cos(endAngle) * innerR;
    const y4 = cy + Math.sin(endAngle) * innerR;

    const largeArc = step > Math.PI ? 1 : 0;
    const path = [
      `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
      `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x3.toFixed(1)} ${y3.toFixed(1)}`,
      `L ${x4.toFixed(1)} ${y4.toFixed(1)}`,
      `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x1.toFixed(1)} ${y1.toFixed(1)}`,
      'Z',
    ].join(' ');

    const lx = cx + Math.cos(midAngle) * labelR;
    const ly = cy + Math.sin(midAngle) * labelR;

    return { slot, path, lx, ly };
  });

  const maskHex = `0x${mask.toString(16).toUpperCase().padStart(2, '0')}`;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox="0 0 740 320"
        className="h-auto w-full min-w-[600px] select-none"
        role="img"
        aria-label="QNX 64-byte cache-line shared-memory map and circular SPSC ring wraparound diagram"
      >
        {/* Background schematic grid rules */}
        <rect x="0" y="0" width="740" height="320" rx="8" fill="#FAF9F7" />
        <line x1="376" y1="20" x2="376" y2="300" stroke="#1C1917" strokeOpacity="0.1" strokeDasharray="3 3" />

        {/* Left panel title */}
        <text x="20" y="30" fill="#1C1917" fontSize="12" fontWeight="600" fontFamily="IBM Plex Sans">
          Shared-memory cache-line layout (64 B / line)
        </text>
        <text x="20" y="47" fill="#57534E" fontSize="11" fontFamily="IBM Plex Mono">
          {config.backend === 'typed_mem_dma'
            ? 'posix_typed_mem_open(/memory/below4G) + mmap64()'
            : 'shm_open(/qnx_ringport_spsc) + mmap64()'}
        </text>

        {/* Cache Line 0: 0x0000..0x003F */}
        <text x="20" y="76" fill="#78716C" fontSize="10" fontFamily="IBM Plex Mono">
          0x0000
        </text>
        <rect
          x="68"
          y="62"
          width="288"
          height="64"
          rx="6"
          fill={isPadded ? '#FFFFFF' : '#FEF2F2'}
          stroke={isPadded ? '#0369A1' : '#B91C1C'}
          strokeWidth="1.25"
        />
        <text x="78" y="78" fill="#1C1917" fontSize="10" fontWeight="600" fontFamily="IBM Plex Mono">
          CL#0 · 64B · {isPadded ? 'Producer CPU 0 exclusive' : 'COLLISION: CPU 0 & CPU 1'}
        </text>

        {/* Magic + Mask block */}
        <rect x="78" y="86" width="66" height="30" rx="4" fill="#E7E5E4" />
        <text x="84" y="100" fill="#1C1917" fontSize="9.5" fontFamily="IBM Plex Mono">
          QRNG
        </text>
        <text x="84" y="111" fill="#57534E" fontSize="8.5" fontFamily="IBM Plex Mono">
          0x0000
        </text>

        {/* Atomic head block */}
        <rect
          x="150"
          y="86"
          width="94"
          height="30"
          rx="4"
          fill="#E0F2FE"
          stroke="#0369A1"
          strokeWidth="1"
        />
        <text x="157" y="99" fill="#0369A1" fontSize="9.5" fontWeight="600" fontFamily="IBM Plex Mono">
          head={head}
        </text>
        <text x="157" y="111" fill="#0369A1" fontSize="8.5" fontFamily="IBM Plex Mono">
          {layout.headOffsetHex} atomic
        </text>

        {isPadded ? (
          <>
            <rect x="250" y="86" width="96" height="30" rx="4" fill="#F5F5F4" stroke="#1C1917" strokeOpacity="0.14" strokeDasharray="2 2" />
            <text x="257" y="99" fill="#57534E" fontSize="9" fontFamily="IBM Plex Mono">
              pad_line0[32]
            </text>
            <text x="257" y="111" fill="#78716C" fontSize="8.5" fontFamily="IBM Plex Mono">
              cached_tail={state.cachedTail}
            </text>
          </>
        ) : (
          <>
            <rect
              x="250"
              y="86"
              width="96"
              height="30"
              rx="4"
              fill="#FEE2E2"
              stroke="#B91C1C"
              strokeWidth="1"
            />
            <text x="257" y="99" fill="#B91C1C" fontSize="9.5" fontWeight="600" fontFamily="IBM Plex Mono">
              tail={tail}
            </text>
            <text x="257" y="111" fill="#B91C1C" fontSize="8.5" fontFamily="IBM Plex Mono">
              0x0018 RFO!
            </text>
          </>
        )}

        {/* Cache Line 1: 0x0040..0x007F */}
        <text x="20" y="156" fill="#78716C" fontSize="10" fontFamily="IBM Plex Mono">
          0x0040
        </text>
        {isPadded ? (
          <g>
            <rect
              x="68"
              y="142"
              width="288"
              height="64"
              rx="6"
              fill="#FFFFFF"
              stroke="#B45309"
              strokeWidth="1.25"
            />
            <text x="78" y="158" fill="#1C1917" fontSize="10" fontWeight="600" fontFamily="IBM Plex Mono">
              CL#1 · 64B · Consumer CPU 1 exclusive
            </text>
            <rect
              x="78"
              y="166"
              width="112"
              height="30"
              rx="4"
              fill="#FEF3C7"
              stroke="#B45309"
              strokeWidth="1"
            />
            <text x="85" y="179" fill="#B45309" fontSize="9.5" fontWeight="600" fontFamily="IBM Plex Mono">
              tail={tail}
            </text>
            <text x="85" y="191" fill="#B45309" fontSize="8.5" fontFamily="IBM Plex Mono">
              0x0040 atomic
            </text>
            <rect x="196" y="166" width="150" height="30" rx="4" fill="#F5F5F4" stroke="#1C1917" strokeOpacity="0.14" strokeDasharray="2 2" />
            <text x="203" y="179" fill="#57534E" fontSize="9" fontFamily="IBM Plex Mono">
              pad_line1[32]
            </text>
            <text x="203" y="191" fill="#78716C" fontSize="8.5" fontFamily="IBM Plex Mono">
              cached_head={state.cachedHead}
            </text>
          </g>
        ) : (
          <g>
            <rect
              x="68"
              y="142"
              width="288"
              height="64"
              rx="6"
              fill="#FFFFFF"
              stroke="#1C1917"
              strokeOpacity="0.22"
              strokeWidth="1"
            />
            <text x="78" y="158" fill="#1C1917" fontSize="10" fontWeight="600" fontFamily="IBM Plex Mono">
              CL#1 · 0x0040 · slots[0] begins immediately
            </text>
            <rect x="78" y="166" width="268" height="30" rx="4" fill="#E7E5E4" />
            <text x="86" y="185" fill="#57534E" fontSize="9.5" fontFamily="IBM Plex Mono">
              MESI invalidation bounces on every push/pop
            </text>
          </g>
        )}

        {/* Cache Line 2: 0x0080+ */}
        <text x="20" y="236" fill="#78716C" fontSize="10" fontFamily="IBM Plex Mono">
          {layout.slotsOffsetHex}
        </text>
        <rect
          x="68"
          y="222"
          width="288"
          height="58"
          rx="6"
          fill="#FFFFFF"
          stroke={isRelaxed ? '#B91C1C' : '#15803D'}
          strokeWidth="1.15"
        />
        <text x="78" y="238" fill="#1C1917" fontSize="10" fontWeight="600" fontFamily="IBM Plex Mono">
          CL#2+ · slots[0..{capacity - 1}] · 64B each
        </text>
        <text x="78" y="255" fill={isRelaxed ? '#B91C1C' : '#15803D'} fontSize="9.5" fontFamily="IBM Plex Mono">
          {isRelaxed
            ? 'Ordering: memory_order_relaxed (torn read risk)'
            : 'Ordering: STLR release / LDAR acquire verified'}
        </text>
        <text x="78" y="270" fill="#57534E" fontSize="9" fontFamily="IBM Plex Mono">
          Total SHM: {layout.totalRegionBytes} bytes ({capacity} x 64B slots)
        </text>

        {/* Bottom status line */}
        <text x="68" y="300" fill="#57534E" fontSize="10" fontFamily="IBM Plex Mono">
          {isPadded
            ? 'L1d status: Producer and consumer counters isolated on separate 64B lines'
            : 'L1d status: Head/tail share 0x0000..0x003F — cross-core MESI RFO stall'}
        </text>

        {/* Right panel title */}
        <text x="396" y="30" fill="#1C1917" fontSize="12" fontWeight="600" fontFamily="IBM Plex Sans">
          Zero-copy 2^k wraparound ring
        </text>
        <text x="396" y="47" fill="#57534E" fontSize="11" fontFamily="IBM Plex Mono">
          idx = counter &amp; {maskHex} · occ={state.metrics.occupancy}/{capacity}
        </text>

        {/* Ring slots */}
        {slotAngles.map(({ slot, path, lx, ly }) => {
          const isHead = slot.index === headSlot;
          const isTail = slot.index === tailSlot;

          let fill = '#E7E5E4';
          let stroke = '#FAF9F7';
          if (slot.state === 'committed') {
            fill = '#0369A1';
          } else if (slot.state === 'torn') {
            fill = '#B91C1C';
          }
          if (isHead && isTail) {
            stroke = '#1C1917';
          } else if (isHead) {
            stroke = '#0369A1';
          } else if (isTail) {
            stroke = '#B45309';
          }

          const showSlotLabel = capacity <= 16 || slot.index % 2 === 0;

          return (
            <g key={slot.index}>
              <path
                d={path}
                fill={fill}
                fillOpacity={slot.state === 'empty' ? 0.9 : 0.88}
                stroke={stroke}
                strokeWidth={isHead || isTail ? 2 : 1}
              />
              {showSlotLabel && (
                <text
                  x={lx}
                  y={ly + 3}
                  textAnchor="middle"
                  fill={isHead ? '#0369A1' : isTail ? '#B45309' : '#78716C'}
                  fontSize="9"
                  fontWeight={isHead || isTail ? '600' : '400'}
                  fontFamily="IBM Plex Mono"
                >
                  {slot.index}
                </text>
              )}
            </g>
          );
        })}

        {/* Center ring telemetry */}
        <circle cx={cx} cy={cy} r={58} fill="#FFFFFF" stroke="#1C1917" strokeOpacity="0.12" />
        <text x={cx} y={cy - 18} textAnchor="middle" fill="#57534E" fontSize="10" fontFamily="IBM Plex Mono">
          head &amp; mask = {headSlot}
        </text>
        <text x={cx} y={cy - 2} textAnchor="middle" fill="#0369A1" fontSize="12" fontWeight="600" fontFamily="IBM Plex Mono">
          H:{head} / T:{tail}
        </text>
        <text x={cx} y={cy + 16} textAnchor="middle" fill="#B45309" fontSize="10" fontFamily="IBM Plex Mono">
          tail &amp; mask = {tailSlot}
        </text>
        <text
          x={cx}
          y={cy + 33}
          textAnchor="middle"
          fill={
            state.metrics.verdict === 'VERIFIED_PASS'
              ? '#15803D'
              : state.metrics.verdict === 'CONTENTION_WARN'
                ? '#B45309'
                : '#B91C1C'
          }
          fontSize="9.5"
          fontWeight="600"
          fontFamily="IBM Plex Mono"
        >
          {state.metrics.verdict}
        </text>

        {/* Ring legend */}
        <rect x="404" y="290" width="10" height="10" rx="2" fill="#0369A1" />
        <text x="419" y="299" fill="#57534E" fontSize="10" fontFamily="IBM Plex Sans">
          Committed slot / Head (CPU 0)
        </text>
        <rect x="572" y="290" width="10" height="10" rx="2" fill="#B45309" />
        <text x="587" y="299" fill="#57534E" fontSize="10" fontFamily="IBM Plex Sans">
          Tail pointer (CPU 1)
        </text>
      </svg>
    </div>
  );
}
