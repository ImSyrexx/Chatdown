import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

// Chrome loads content scripts as classic scripts, so `import` does not work there.
// This build puts all the code in one file. Chrome adds the CSS through the manifest.
export default defineConfig({
  plugins: [preact()],
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: { content: resolve('src/content/content.ts') },
      output: { format: 'iife', entryFileNames: 'content.js', assetFileNames: 'content[extname]' },
    },
  },
});
