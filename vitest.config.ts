import { defineConfig } from 'vitest/config';

// Each ESP32 test file starts QEMU instances and big compiles; run in parallel they starve each other
// into timeouts, so they get their own project that runs one file at a time.
const QEMU_TESTS = ['packages/mcu-esp32/test/**/*.test.ts', 'validation/validation-qemu.test.ts'];

export default defineConfig({
  test: {
    testTimeout: 120_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['packages/*/test/**/*.test.ts', 'apps/desktop/src/**/*.test.ts', 'validation/validation.test.ts'],
          exclude: [...QEMU_TESTS, '**/node_modules/**'],
        },
      },
      {
        extends: true,
        test: { name: 'qemu', include: QEMU_TESTS, fileParallelism: false },
      },
    ],
  },
});
