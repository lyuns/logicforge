import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Supports root hosting, GitHub Pages subpaths (/repo-name/), and Tauri embedded assets
  base: process.env.VITE_BASE_PATH ?? './',
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**', '**/crates/**', '**/ideas/**'],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
