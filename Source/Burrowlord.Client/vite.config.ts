import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    outDir: '../Burrowlord.Web/wwwroot',
    emptyOutDir: true,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
