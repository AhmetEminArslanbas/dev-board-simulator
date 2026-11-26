import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';

const cli = new ArduinoCli(defaultCliOptions());
export const PICO_FQBN = 'rp2040:rp2040:rpipico';

export async function compilePico(code: string): Promise<Uint8Array> {
  const result = await compileWithLibraries(cli, { code, fqbn: PICO_FQBN });
  if (!result.success || !result.uf2) throw new Error(`Compile failed:\n${result.output}`);
  return result.uf2;
}
