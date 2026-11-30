import { ScenarioResult, listScenarios, loadScenario, runScenario } from './runner';

const LABEL = { pass: 'GEÇTİ', fail: 'KALDI', known: 'BİLİNEN', xpass: 'BEKLENMEDİK-GEÇTİ' } as const;

async function main(): Promise<number> {
  const filterIndex = process.argv.indexOf('--filter');
  const names = listScenarios(filterIndex >= 0 ? process.argv[filterIndex + 1] : undefined);
  const verbose = process.argv.includes('--verbose');
  const results: ScenarioResult[] = [];
  const started = performance.now();
  for (const name of names) {
    let result: ScenarioResult;
    try {
      result = await runScenario(name);
    } catch (err) {
      result = { name, status: loadScenario(name).knownFailure ? 'known' : 'fail', problems: [String(err instanceof Error ? err.message : err)], serialTail: [], realtimePct: 0, wallMs: 0 };
    }
    results.push(result);
    console.log(`${LABEL[result.status].padEnd(8)} ${name.padEnd(36)} %${result.realtimePct.toFixed(0).padStart(4)}  ${(result.wallMs / 1000).toFixed(1)} s`);
    if (verbose || result.status === 'fail' || result.status === 'xpass') {
      for (const problem of result.problems) console.log(`    - ${problem}`);
      if (verbose) for (const d of result.diagnostics ?? []) console.log(`    ! ${d}`);
      if (result.serialTail.length) console.log(`    son seri satırlar:\n${result.serialTail.map((l) => `      | ${l}`).join('\n')}`);
    }
  }
  const count = (status: ScenarioResult['status']): number => results.filter((r) => r.status === status).length;
  console.log(`\n${results.length} senaryo: ${count('pass')} geçti, ${count('known')} bilinen hata, ${count('fail')} kaldı, ${count('xpass')} beklenmedik geçti — ${((performance.now() - started) / 1000).toFixed(0)} s`);
  return count('fail') + count('xpass') ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
