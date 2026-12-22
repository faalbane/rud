import { defineConfig } from 'vite';

// Relative base: works at https://<user>.github.io/<repo>/ and at a custom domain unchanged.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 2048 },
  worker: { format: 'es' },
  server: { hmr: false, watch: { ignored: ['**/tools/**', '**/shots/**'] } },
});
