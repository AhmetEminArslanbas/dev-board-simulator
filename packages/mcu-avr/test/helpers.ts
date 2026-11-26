import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';

const cli = new ArduinoCli(defaultCliOptions());

export async function compileOrThrow(code: string, fqbn = 'arduino:avr:uno'): Promise<string> {
  const result = await compileWithLibraries(cli, { code, fqbn });
  if (!result.success || !result.hex) throw new Error(`Compile failed:\n${result.output}`);
  return result.hex;
}
