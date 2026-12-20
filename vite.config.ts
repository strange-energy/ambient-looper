import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/ambient/' : '/',
  server: {
    port: 5174,
    strictPort: false,
  },
}));
