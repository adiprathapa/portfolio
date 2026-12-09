import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { projectPages } from './scripts/vite-project-pages.ts'
import { animePage } from './scripts/vite-anime-page.ts'
import { supportPage } from './scripts/vite-support-page.ts'
import { arcadePage } from './scripts/vite-arcade-page.ts'
import { buildMetaPlugin } from './scripts/vite-build-meta.ts'

export default defineConfig({
  build: {
    sourcemap: 'hidden',
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        projects: fileURLToPath(new URL('./projects/index.html', import.meta.url)),
        anime: fileURLToPath(new URL('./anime/index.html', import.meta.url)),
        support: fileURLToPath(new URL('./support/index.html', import.meta.url)),
        arcade: fileURLToPath(new URL('./arcade/index.html', import.meta.url)),
      },
    },
  },
  plugins: [
    react(),
    buildMetaPlugin(),
    projectPages(),
    animePage(),
    supportPage(),
    arcadePage(),
  ],
  resolve: {
    alias: {
      '@': '/src',
    },
  },
})
