import {
  computeBenchComparison,
  createRingState,
  exportAuditJson,
  exportAuditMarkdown,
  runRingTick,
  type BackendKind,
  type RingCapacity,
} from './ringEngine.ts';
import { getScenarioById, PORT_SCENARIOS } from './scenarios.ts';

function printHelp(): void {
  console.log(`QnxRingPort CLI — QNX 8.0 SPSC Ring & Cache-Line Verifier

Usage:
  node --experimental-strip-types shared/cli.ts verify [--scenario <id>] [--format json|md]
  node --experimental-strip-types shared/cli.ts bench [--capacity 8|16|32|64] [--backend shm_open_mmap64|typed_mem_dma]
  node --experimental-strip-types shared/cli.ts list
`);
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

const args = process.argv.slice(2);
const cmd = args[0] ?? 'verify';

if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
  printHelp();
  process.exit(0);
}

if (cmd === 'list') {
  for (const s of PORT_SCENARIOS) {
    console.log(`${s.id}\t${s.name}\t[${s.config.alignment} / ${s.config.ordering}]`);
  }
  process.exit(0);
}

if (cmd === 'bench') {
  const capNum = Number(getArg(args, '--capacity') ?? '16') as RingCapacity;
  const backend = (getArg(args, '--backend') ?? 'shm_open_mmap64') as BackendKind;
  const rows = computeBenchComparison(capNum, backend);
  console.log(JSON.stringify({ capacity: capNum, backend, results: rows }, null, 2));
  process.exit(0);
}

if (cmd === 'verify') {
  const scenarioId = getArg(args, '--scenario');
  const format = getArg(args, '--format') ?? 'md';
  const state = scenarioId
    ? getScenarioById(scenarioId).buildState()
    : runRingTick(createRingState(), 12, 10);

  console.log(format === 'json' ? exportAuditJson(state) : exportAuditMarkdown(state));
  process.exit(state.metrics.verdict === 'RACE_FAULT' ? 2 : 0);
}

printHelp();
process.exit(1);
