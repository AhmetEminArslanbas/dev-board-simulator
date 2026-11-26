import { describe, expect, it } from 'vitest';
import { listScenarios, loadScenario, runScenario, scenarioUsesEsp32, sketchbookAvailable } from './runner';

const FIRST_COMPILE_TIMEOUT_MS = 900_000;

/** One test per scenario folder; known failures must keep failing so a fixed bug gets noticed. */
export function registerScenarios(esp32: boolean): void {
  const names = listScenarios().filter((name) => scenarioUsesEsp32(name) === esp32);
  describe(esp32 ? 'validation (ESP32 / QEMU)' : 'validation (AVR / Pico)', () => {
    for (const name of names) {
      const scenario = loadScenario(name);
      it.skipIf(!sketchbookAvailable(scenario))(`${name}: ${scenario.title}${scenario.knownFailure ? ' [knownFailure]' : ''}`, { timeout: FIRST_COMPILE_TIMEOUT_MS }, async () => {
        const result = await runScenario(name);
        const report = [...result.problems, ...result.serialTail.map((l) => `| ${l}`)].join('\n');
        expect(['pass', 'known'], `${result.status}\n${report}`).toContain(result.status);
      });
    }
  });
}
