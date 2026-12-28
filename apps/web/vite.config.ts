import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const live = 'http://127.0.0.1:8787'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { rolldownOptions: { input: ['app/index.html'] } },
  // `npm run panel` serves the demo and its payment feed.
  server: { proxy: { '/demo': live, '/events': live } },
})
