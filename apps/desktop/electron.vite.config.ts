import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

// Workspace packages are TypeScript sources, so they must be bundled instead of externalized.
const bundled = ['@sim/compiler', '@sim/core', '@sim/mcu-avr', '@sim/mcu-esp32', '@sim/mcu-rp2040', '@sim/parts', '@sim/project'];

export default defineConfig({
  main: {
    build: { externalizeDeps: { exclude: bundled } },
  },
  preload: {
    build: { externalizeDeps: { exclude: bundled } },
  },
  renderer: {
    plugins: [react()],
    worker: { format: 'es' },
  },
});
