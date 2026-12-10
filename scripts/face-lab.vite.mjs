import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist/face-lab',
    rollupOptions: { input: 'face-lab.html' },
  },
});
