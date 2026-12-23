import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { defineConfig } from 'vitest/config';

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const buildDate = `v${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())}.${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`;

export default defineConfig({
  define: {
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
  plugins: [
    react(),
    {
      name: 'build-service-worker',
      apply: 'build',
      async writeBundle({ dir }) {
        if (!dir) throw new Error('Expected a Vite output directory');
        // Include public files and the final HTML with its hashed asset links.
        const precache = globSync('**/*.{js,css,html,ico,png,svg,woff2,webmanifest}', { cwd: dir })
          .filter((url) => url !== 'sw.js')
          .sort()
          .map((url) => ({
            url,
            revision: url.startsWith('assets/')
              ? null
              : createHash('sha256')
                  .update(readFileSync(join(dir, url)))
                  .digest('hex'),
          }));

        await build({
          configFile: false,
          publicDir: false,
          define: {
            'self.__WB_MANIFEST': JSON.stringify(precache),
            'process.env.NODE_ENV': '"production"',
          },
          build: {
            outDir: dir,
            emptyOutDir: false,
            lib: {
              name: 'FeedOverflowWorker',
              entry: 'src/sw.ts',
              formats: ['iife'],
              fileName: () => 'sw.js',
            },
          },
        });
      },
    },
  ],
  server: {
    port: 3000,
    proxy: {
      '/api': 'http://localhost:3002',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/__tests__/**',
        'src/main.tsx',
        'src/vite-env.d.ts',
        'src/types.ts',
      ],
    },
  },
});
