import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Cpu,
  Download,
  Layers,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  SUPPORTED_CAPACITIES,
  computeBenchComparison,
  exportAuditJson,
  exportAuditMarkdown,
  resetRingState,
  stepRingConsumerDrain,
  stepRingProducerBurst,
  toggleBackendMode,
  toggleOrderingMode,
  togglePaddingMode,
  updateRingConfig,
  type RingCapacity,
  type RingState,
} from '@shared/ringEngine';
import { PORT_SCENARIOS, getScenarioById } from '@shared/scenarios';
import { CacheLineRingSvg } from './components/CacheLineRingSvg';
import { CodelabView } from './components/CodelabView';

type ActiveRoute = 'bench' | 'codelab';

function resolveRouteFromHash(): ActiveRoute {
  return window.location.hash === '#codelab' ? 'codelab' : 'bench';
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>(resolveRouteFromHash);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    PORT_SCENARIOS[0].id,
  );
  const [ringState, setRingState] = useState<RingState>(() =>
    PORT_SCENARIOS[0].buildState(),
  );

  useEffect(() => {
    const onHashChange = () => {
      setRoute(resolveRouteFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  function navigateTo(next: ActiveRoute) {
    window.location.hash = next === 'codelab' ? '#codelab' : '#';
    setRoute(next);
  }

  function handleSelectScenario(id: string) {
    setSelectedScenarioId(id);
    setRingState(getScenarioById(id).buildState());
  }

  const benchRows = useMemo(
    () => computeBenchComparison(ringState.config.capacity, ringState.config.backend),
    [ringState.config.capacity, ringState.config.backend],
  );

  const verdictBadge = useMemo(() => {
    switch (ringState.metrics.verdict) {
      case 'VERIFIED_PASS':
        return {
          label: 'Verified pass',
          classes: 'border-[#15803D]/25 bg-[#F0FDF4] text-[#15803D]',
          Icon: ShieldCheck,
        };
      case 'CONTENTION_WARN':
        return {
          label: 'Cache-line contention',
          classes: 'border-[#B45309]/25 bg-[#FFFBEB] text-[#B45309]',
          Icon: Layers,
        };
      case 'RACE_FAULT':
        return {
          label: 'Relaxed ordering fault',
          classes: 'border-[#B91C1C]/25 bg-[#FEF2F2] text-[#B91C1C]',
          Icon: ShieldAlert,
        };
    }
  }, [ringState.metrics.verdict]);

  const VerdictIcon = verdictBadge.Icon;

  return (
    <div className="min-h-screen bg-[#F5F5F4] text-[#1C1917]">
      {/* Quiet Top Bar */}
      <header className="border-b border-[#1C1917]/12 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1C1917]/12 bg-[#F5F5F4]">
              <Cpu className="h-4 w-4 text-[#0369A1]" strokeWidth={1.5} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-[#1C1917]">
                  QnxRingPort
                </h1>
                <span className="rounded border border-[#1C1917]/12 bg-[#F5F5F4] px-1.5 py-0.5 font-mono text-xs text-[#57534E]">
                  QNX 8.0 MIT Port
                </span>
              </div>
              <p className="text-xs text-[#57534E]">
                POSIX zero-copy lock-free SPSC ring buffer, 64-byte cache-line verifier, and porting manual
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <nav className="flex items-center rounded-lg border border-[#1C1917]/12 bg-[#F5F5F4] p-1" aria-label="Primary views">
              <button
                type="button"
                onClick={() => navigateTo('bench')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  route === 'bench'
                    ? 'bg-white text-[#1C1917] shadow-xs'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                <Activity className="h-4 w-4" strokeWidth={1.5} />
                Porting Bench
              </button>
              <button
                type="button"
                onClick={() => navigateTo('codelab')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  route === 'codelab'
                    ? 'bg-white text-[#1C1917] shadow-xs'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                <BookOpen className="h-4 w-4" strokeWidth={1.5} />
                Porting Codelab
              </button>
            </nav>

            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  'qnx-ringport-audit.md',
                  exportAuditMarkdown(ringState),
                  'text/markdown',
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1C1917]/15 bg-white px-3 py-1.5 text-sm font-medium text-[#1C1917] transition-colors hover:bg-[#F5F5F4]"
            >
              <Download className="h-4 w-4 text-[#57534E]" strokeWidth={1.5} />
              Export .md
            </button>

            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  'qnx-ringport-audit.json',
                  exportAuditJson(ringState),
                  'application/json',
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1C1917]/15 bg-white px-3 py-1.5 text-sm font-medium text-[#1C1917] transition-colors hover:bg-[#F5F5F4]"
            >
              <Terminal className="h-4 w-4 text-[#57534E]" strokeWidth={1.5} />
              Export .json
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-6 px-6 py-6">
        {route === 'codelab' ? (
          <CodelabView onBackToBench={() => navigateTo('bench')} />
        ) : (
          <>
            {/* Scenario Selector Strip */}
            <section
              aria-label="Porting scenarios"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              {PORT_SCENARIOS.map((sc) => {
                const isActive = selectedScenarioId === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => handleSelectScenario(sc.id)}
                    className={`rounded-xl border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1] ${
                      isActive
                        ? 'border-[#0369A1] bg-white ring-1 ring-[#0369A1]/20'
                        : 'border-[#1C1917]/12 bg-white hover:bg-[#FAF9F7]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#1C1917]">
                        {sc.name}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-[#0369A1]">
                      {sc.qnxContext}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs leading-snug text-[#57534E]">
                      {sc.summary}
                    </p>
                  </button>
                );
              })}
            </section>

            {/* Interactive Controls Bar */}
            <section
              aria-label="Ring architecture controls"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1C1917]/12 bg-white px-4 py-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRingState((s) => togglePaddingMode(s))}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    ringState.config.alignment === 'padded_64b'
                      ? 'border-[#0369A1]/35 bg-[#F0F9FF] text-[#0369A1]'
                      : 'border-[#B45309]/40 bg-[#FFFBEB] text-[#B45309]'
                  }`}
                >
                  {ringState.config.alignment === 'padded_64b'
                    ? '64B Pad: On (Isolated)'
                    : '64B Pad: Off (Packed)'}
                </button>

                <button
                  type="button"
                  onClick={() => setRingState((s) => toggleOrderingMode(s))}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    ringState.config.ordering === 'acquire_release'
                      ? 'border-[#1C1917]/15 bg-[#F5F5F4] text-[#1C1917] hover:bg-[#E7E5E4]'
                      : 'border-[#B91C1C]/40 bg-[#FEF2F2] text-[#B91C1C]'
                  }`}
                >
                  {ringState.config.ordering === 'acquire_release'
                    ? 'Ordering: Acquire / Release'
                    : 'Ordering: Relaxed (Fault)'}
                </button>

                <button
                  type="button"
                  onClick={() => setRingState((s) => toggleBackendMode(s))}
                  className="rounded-lg border border-[#1C1917]/15 bg-[#F5F5F4] px-2.5 py-1 font-mono text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#E7E5E4]"
                >
                  {ringState.config.backend === 'typed_mem_dma'
                    ? 'posix_typed_mem_open'
                    : 'shm_open + mmap64'}
                </button>

                <div className="flex items-center gap-1 rounded-lg border border-[#1C1917]/12 bg-[#F5F5F4] p-0.5">
                  <span className="px-1.5 text-xs text-[#57534E]">Slots</span>
                  {SUPPORTED_CAPACITIES.map((cap: RingCapacity) => (
                    <button
                      key={cap}
                      type="button"
                      onClick={() =>
                        setRingState((s) => updateRingConfig(s, { capacity: cap }))
                      }
                      className={`rounded px-1.5 py-0.5 font-mono text-xs tabular-nums transition-colors ${
                        ringState.config.capacity === cap
                          ? 'bg-white font-semibold text-[#1C1917]'
                          : 'text-[#57534E] hover:text-[#1C1917]'
                      }`}
                    >
                      {cap}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRingState((s) => stepRingProducerBurst(s, 4))}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0369A1] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#075985]"
                >
                  <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Burst Producer (+4)
                </button>
                <button
                  type="button"
                  onClick={() => setRingState((s) => stepRingConsumerDrain(s, 4))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1C1917]/15 bg-white px-3 py-1.5 text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#F5F5F4]"
                >
                  Drain Consumer (-4)
                </button>
                <button
                  type="button"
                  onClick={() => setRingState((s) => resetRingState(s))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1C1917]/15 bg-white px-2.5 py-1.5 text-xs font-medium text-[#57534E] transition-colors hover:bg-[#F5F5F4] hover:text-[#1C1917]"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Reset Ring
                </button>
              </div>
            </section>

            {/* 4 Key Telemetry Stat Cards */}
            <section
              aria-label="Porting telemetry metrics"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="rounded-xl border border-[#1C1917]/12 bg-white p-4">
                <p className="text-xs font-medium text-[#57534E]">Sustained throughput</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
                  {ringState.metrics.throughputMops.toFixed(1)} Mops/s
                </p>
                <p className="mt-1 text-xs text-[#78716C] tabular-nums">
                  {ringState.config.alignment === 'padded_64b'
                    ? '4.7x faster vs packed false sharing'
                    : 'Degraded by cross-core L1d ping-pong'}
                </p>
              </div>

              <div className="rounded-xl border border-[#1C1917]/12 bg-white p-4">
                <p className="text-xs font-medium text-[#57534E]">P99 slot handoff latency</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
                  {ringState.metrics.p99LatencyNs} ns
                </p>
                <p className="mt-1 text-xs text-[#78716C] tabular-nums">
                  P50 {ringState.metrics.p50LatencyNs} ns · CPU {ringState.config.producerCpu} to CPU{' '}
                  {ringState.config.consumerCpu}
                </p>
              </div>

              <div className="rounded-xl border border-[#1C1917]/12 bg-white p-4">
                <p className="text-xs font-medium text-[#57534E]">L1d MESI invalidations</p>
                <p
                  className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
                    ringState.metrics.l1Invalidations > 0 ? 'text-[#B45309]' : 'text-[#15803D]'
                  }`}
                >
                  {ringState.metrics.l1Invalidations}
                </p>
                <p className="mt-1 text-xs text-[#78716C] tabular-nums">
                  head@{ringState.layout.headOffsetHex} · tail@{ringState.layout.tailOffsetHex}
                </p>
              </div>

              <div className="rounded-xl border border-[#1C1917]/12 bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#57534E]">Ordering &amp; drop integrity</p>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${verdictBadge.classes}`}
                  >
                    <VerdictIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                    {verdictBadge.label}
                  </span>
                </div>
                <p
                  className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
                    ringState.metrics.tornReads > 0 ? 'text-[#B91C1C]' : 'text-[#1C1917]'
                  }`}
                >
                  {ringState.metrics.tornReads} torn / {ringState.metrics.droppedFrames} dropped
                </p>
                <p className="mt-1 text-xs text-[#78716C] tabular-nums">
                  {ringState.metrics.backpressureRetries} EAGAIN retries ·{' '}
                  {ringState.metrics.consumedFrames} drained
                </p>
              </div>
            </section>

            {/* Primary Asymmetric Workspace: Schematic + Benchmark Left (7 cols), Trace + Slots Right (5 cols) */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-7">
                {/* Interactive Cache-Line & Ring SVG */}
                <div className="rounded-xl border border-[#1C1917]/12 bg-white p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-[#1C1917]">
                        Cache-line alignment &amp; ring wraparound schematic
                      </h2>
                      <p className="text-xs text-[#57534E]">
                        Inspect physical byte offsets (0x0000 to {ringState.layout.slotsOffsetHex}) and live head/tail mask wraparound
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[#57534E] tabular-nums">
                      sizeof(slot) = 64 B · capacity = {ringState.config.capacity}
                    </span>
                  </div>
                  <CacheLineRingSvg state={ringState} />
                </div>

                {/* Porting Benchmark Matrix */}
                <div className="rounded-xl border border-[#1C1917]/12 bg-white p-5">
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-[#1C1917]">
                        Cross-core port comparison matrix
                      </h2>
                      <p className="text-xs text-[#57534E]">
                        Simulated CPU 0 producer vs CPU 1 consumer behavior across QNX alignment and memory-order choices
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#1C1917]/12 text-xs font-medium text-[#57534E]">
                          <th className="py-2 pr-4">Configuration</th>
                          <th className="px-3 py-2 text-right">Throughput</th>
                          <th className="px-3 py-2 text-right">P99 latency</th>
                          <th className="px-3 py-2 text-right">MESI / 1k</th>
                          <th className="py-2 pl-3 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1C1917]/8">
                        {benchRows.map((row) => {
                          const isCurrent =
                            row.alignment === ringState.config.alignment &&
                            row.ordering === ringState.config.ordering;
                          return (
                            <tr
                              key={row.id}
                              className={isCurrent ? 'bg-[#F0F9FF]/60' : undefined}
                            >
                              <td className="py-2.5 pr-4 font-medium text-[#1C1917]">
                                {row.label}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-xs text-[#1C1917] tabular-nums">
                                {row.throughputMops.toFixed(1)} Mops/s
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-xs text-[#57534E] tabular-nums">
                                {row.p99LatencyNs} ns
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-xs text-[#57534E] tabular-nums">
                                {row.mesiBouncesPer1k}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono text-xs">
                                <span
                                  className={
                                    row.verdict === 'VERIFIED_PASS'
                                      ? 'text-[#15803D]'
                                      : row.verdict === 'CONTENTION_WARN'
                                        ? 'text-[#B45309]'
                                        : 'text-[#B91C1C]'
                                  }
                                >
                                  {row.verdict}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Right Column: Live Trace Log + Slot Memory Table */}
              <div className="space-y-6 lg:col-span-5">
                {/* Memory-Ordering & MESI Event Trace */}
                <div className="rounded-xl border border-[#1C1917]/12 bg-white p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-[#1C1917]">
                      Atomic barrier &amp; MESI event trace
                    </h2>
                    <span className="font-mono text-xs text-[#78716C] tabular-nums">
                      {ringState.trace.length} recent events
                    </span>
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {[...ringState.trace].reverse().map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-[#1C1917]/10 bg-[#FAF9F7] px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-xs">
                          <span className="font-semibold text-[#1C1917] tabular-nums">
                            #{ev.id} · {ev.actor} · {ev.op}
                          </span>
                          <span
                            className={
                              ev.mesiEvent === 'RELAXED_TORN_LOAD'
                                ? 'text-[#B91C1C]'
                                : ev.mesiEvent === 'MESI_RFO_BOUNCE'
                                  ? 'text-[#B45309]'
                                  : 'text-[#57534E]'
                            }
                          >
                            {ev.mesiEvent}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#57534E]">{ev.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Slot Memory Inspector */}
                <div className="rounded-xl border border-[#1C1917]/12 bg-white p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-[#1C1917]">
                      Shared-memory slot inspector
                    </h2>
                    <span className="font-mono text-xs text-[#78716C] tabular-nums">
                      First 8 of {ringState.config.capacity} slots
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left font-mono text-xs">
                      <thead>
                        <tr className="border-b border-[#1C1917]/12 text-[#57534E]">
                          <th className="py-2 pr-2">Slot</th>
                          <th className="px-2 py-2">Offset</th>
                          <th className="px-2 py-2 text-right">Seq</th>
                          <th className="px-2 py-2">CRC32</th>
                          <th className="py-2 pl-2 text-right">State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1C1917]/8">
                        {ringState.slots.slice(0, 8).map((slot) => (
                          <tr key={slot.index}>
                            <td className="py-2 pr-2 text-[#1C1917] tabular-nums">
                              [{slot.index}]
                            </td>
                            <td className="px-2 py-2 text-[#57534E] tabular-nums">
                              {slot.offsetHex}
                            </td>
                            <td className="px-2 py-2 text-right text-[#1C1917] tabular-nums">
                              {slot.seq}
                            </td>
                            <td className="px-2 py-2 text-[#57534E] tabular-nums">
                              {slot.crc32}
                            </td>
                            <td className="py-2 pl-2 text-right">
                              <span
                                className={
                                  slot.state === 'committed'
                                    ? 'text-[#0369A1]'
                                    : slot.state === 'torn'
                                      ? 'text-[#B91C1C]'
                                      : 'text-[#78716C]'
                                }
                              >
                                {slot.state}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* Honest Systems Manual Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-[#1C1917]/12 pt-4 text-xs text-[#57534E]">
          <p>
            QnxRingPort · MIT License (2026 Luu Quoc Trung, @cocvn157) · Target C11 header:{' '}
            <code className="text-[#1C1917]">qnx_target/include/qnx_spsc_ring.h</code>
          </p>
          <p>
            Browser telemetry runs a deterministic host cache-line and memory-order model; native target execution uses QNX SDP 8.0{' '}
            <code className="text-[#1C1917]">qcc</code>.
          </p>
        </footer>
      </main>
    </div>
  );
}
