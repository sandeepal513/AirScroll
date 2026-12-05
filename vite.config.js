import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  build: {
    target: 'chrome120',
    rollupOptions: {
      input: {
        popup: resolve('popup.html'),
        setup: resolve('setup.html'),
        offscreen: resolve('offscreen.html'),
        options: resolve('options.html'),
        preview: resolve('preview.html'),
        background: resolve('src/background.js'),
        content: resolve('src/content.js')
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'assets/[name]-[hash].js'
      }
    }
  }
});
