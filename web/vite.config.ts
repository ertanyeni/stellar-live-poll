import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Deployed to GitHub Pages at https://<user>.github.io/stellar-live-poll/.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/stellar-live-poll/' : '/',
  plugins: [react()],
  define: {
    global: 'globalThis',
  },
  build: {
    target: 'esnext',
  },
}));
