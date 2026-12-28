import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { build } from 'vite';
import { defineConfig } from 'vitest/config';

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const buildDate = `v${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())}.${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`;

export default defineConfig({
  define: {
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
  resolve: {
    alias: {
      'underreact/x/context': resolve(import.meta.dirname, 'src/vendor/underreact/x/context.ts'),
      'underreact/x/testing': resolve(import.meta.dirname, 'src/vendor/underreact/x/testing.ts'),
      'underreact/x/icon': resolve(import.meta.dirname, 'src/vendor/underreact/x/icon/lucide.ts'),
      'underreact/x/ui/portal': resolve(
        import.meta.dirname,
        'src/vendor/underreact/x/ui/portal.ts',
      ),
      'underreact/x/ui/dialog': resolve(
        import.meta.dirname,
        'src/vendor/underreact/x/ui/dialog.ts',
      ),
      'underreact/x/ui/tabs': resolve(import.meta.dirname, 'src/vendor/underreact/x/ui/tabs.ts'),
      'underreact/x/ui/select': resolve(
        import.meta.dirname,
        'src/vendor/underreact/x/ui/select.ts',
      ),
      'underreact/x/ui/popover': resolve(
        import.meta.dirname,
        'src/vendor/underreact/x/ui/popover.ts',
      ),
      'underreact/jsx-dev-runtime': resolve(
        import.meta.dirname,
        'src/vendor/underreact/jsx-dev-runtime.ts',
      ),
      'underreact/jsx-runtime': resolve(
        import.meta.dirname,
        'src/vendor/underreact/jsx-runtime.ts',
      ),
      underreact: resolve(import.meta.dirname, 'src/vendor/underreact/index.ts'),
    },
  },
  plugins: [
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
        'src/vendor/**',
      ],
    },
  },
});
