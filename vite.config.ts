import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

// Extension pages and the service worker. The content script has its own config.
export default defineConfig({
  root: 'src',
  base: './',
  publicDir: '../public',
  plugins: [preact()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve('src/popup/popup.html'),
        options: resolve('src/options/options.html'),
        background: resolve('src/background/background.ts'),
      },
      output: { entryFileNames: '[name].js' },
    },
  },
});
