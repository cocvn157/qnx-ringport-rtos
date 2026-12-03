import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
} from 'lucide-react';
import { CODELAB_MODULES } from '@shared/codelab';

interface CodelabViewProps {
  onBackToBench: () => void;
}

export function CodelabView({ onBackToBench }: CodelabViewProps) {
  const [activeId, setActiveId] = useState<string>(CODELAB_MODULES[0].id);
  const [completed, setCompleted] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeModule =
    CODELAB_MODULES.find((m) => m.id === activeId) ?? CODELAB_MODULES[0];
  const completedCount = Object.values(completed).filter(Boolean).length;

  function toggleComplete(id: string) {
    setCompleted((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  async function handleCopyCode(snippet: string, id: string) {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable in restricted headless context
    }
  }

  return (
    <section aria-label="QNX POSIX Shared-Memory and Atomics Porting Codelab" className="space-y-6">
      <div className="flex flex-col gap-4 rounded-xl border border-[#1C1917]/12 bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-xs text-[#0369A1] tabular-nums">
            QNX Neutrino 8.0 Porting Guide · {completedCount}/{CODELAB_MODULES.length} modules completed
          </p>
          <h2 className="text-xl font-semibold tracking-tight text-[#1C1917]">
            POSIX Shared-Memory &amp; C11 Atomics Porting Codelab
          </h2>
          <p className="text-sm text-[#57534E]">
            Five focused steps to port a Linux/POSIX lock-free SPSC ring buffer onto QNX Neutrino 8.0 x86_64 and AArch64 targets.
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToBench}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[#1C1917]/15 bg-[#F5F5F4] px-4 py-2 text-sm font-medium text-[#1C1917] transition-colors hover:bg-[#E7E5E4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1]"
        >
          <ArrowLeft className="h-4 w-4 text-[#57534E]" strokeWidth={1.5} />
          Return to Porting Bench
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Navigation Rail */}
        <aside className="space-y-2 lg:col-span-4">
          <div className="rounded-xl border border-[#1C1917]/12 bg-white p-4">
            <div className="mb-3 flex items-center justify-between px-2">
              <span className="text-sm font-medium text-[#1C1917]">Modules</span>
              <span className="font-mono text-xs text-[#78716C] tabular-nums">
                47 min total
              </span>
            </div>

            <nav className="space-y-1" aria-label="Codelab modules">
              {CODELAB_MODULES.map((mod) => {
                const isSelected = mod.id === activeModule.id;
                const isDone = Boolean(completed[mod.id]);
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => setActiveId(mod.id)}
                    className={`flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0369A1] ${
                      isSelected
                        ? 'border border-[#0369A1]/30 bg-[#F0F9FF] text-[#1C1917]'
                        : 'border border-transparent text-[#57534E] hover:bg-[#F5F5F4]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono text-xs tabular-nums ${
                        isDone
                          ? 'bg-[#15803D] text-white'
                          : isSelected
                            ? 'bg-[#0369A1] text-white'
                            : 'bg-[#E7E5E4] text-[#57534E]'
                      }`}
                    >
                      {isDone ? <Check className="h-3.5 w-3.5" strokeWidth={2} /> : mod.number}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium leading-snug text-[#1C1917]">
                        {mod.title}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-[#78716C] tabular-nums">
                        {mod.durationMin} min
                      </p>
                    </div>
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Active Module Content */}
        <article className="space-y-5 rounded-xl border border-[#1C1917]/12 bg-white p-6 lg:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1C1917]/10 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-mono text-xs text-[#57534E]">
                <span>Module {activeModule.number}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
                  {activeModule.durationMin} min
                </span>
              </div>
              <h3 className="text-lg font-semibold text-[#1C1917]">
                {activeModule.title}
              </h3>
              <p className="text-sm text-[#57534E]">{activeModule.subtitle}</p>
            </div>

            <button
              type="button"
              onClick={() => toggleComplete(activeModule.id)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1] ${
                completed[activeModule.id]
                  ? 'border-[#15803D]/30 bg-[#DCFCE7] text-[#15803D]'
                  : 'border-[#1C1917]/15 bg-[#F5F5F4] text-[#1C1917] hover:bg-[#E7E5E4]'
              }`}
            >
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
              {completed[activeModule.id] ? 'Completed' : 'Mark complete'}
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {activeModule.apiFocus.map((api) => (
              <span
                key={api}
                className="rounded-md border border-[#1C1917]/12 bg-[#F5F5F4] px-2.5 py-1 font-mono text-xs text-[#1C1917]"
              >
                {api}
              </span>
            ))}
          </div>

          <div className="space-y-3 text-sm leading-relaxed text-[#1C1917]">
            {activeModule.explanation.map((para, idx) => (
              <p key={idx}>{para}</p>
            ))}
          </div>

          <div className="overflow-hidden rounded-lg border border-[#1C1917]/15 bg-[#1C1917] text-[#F5F5F4]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
              <span className="font-mono text-xs text-[#D6D3D1]">
                qnx_target/include/qnx_spsc_ring.h
              </span>
              <button
                type="button"
                onClick={() => handleCopyCode(activeModule.codeSnippet, activeModule.id)}
                className="inline-flex items-center gap-1.5 rounded px-2 py-1 font-mono text-xs text-[#E7E5E4] transition-colors hover:bg-white/10"
              >
                {copiedId === activeModule.id ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#86EFAC]" strokeWidth={1.5} />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Copy C11 snippet
                  </>
                )}
              </button>
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[#F5F5F4]">
              <code>{activeModule.codeSnippet}</code>
            </pre>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-[#B45309]/25 bg-[#FFFBEB] p-4">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-medium text-[#B45309]">
                <AlertTriangle className="h-4 w-4" strokeWidth={1.5} />
                Porting pitfall
              </div>
              <p className="text-sm leading-relaxed text-[#1C1917]">
                {activeModule.pitfall}
              </p>
            </div>

            <div className="rounded-lg border border-[#15803D]/25 bg-[#F0FDF4] p-4">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-medium text-[#15803D]">
                <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                Verification gate
              </div>
              <p className="text-sm leading-relaxed text-[#1C1917]">
                {activeModule.verificationCheck}
              </p>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
