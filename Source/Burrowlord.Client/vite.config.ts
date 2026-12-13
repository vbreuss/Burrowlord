import { defineConfig } from 'vitest/config';

export default defineConfig({
  /** Saves only load in the build that wrote them: another build's game code may not fit a saved game. */
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  build: {
    outDir: '../Burrowlord.Web/wwwroot',
    emptyOutDir: true,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
