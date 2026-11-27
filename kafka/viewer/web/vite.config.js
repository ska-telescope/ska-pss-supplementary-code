import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// npm run dev forwards the API and WebSocket to a running pss-candidate-viewer on port 8000
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/ws': { target: 'ws://127.0.0.1:8000', ws: true },
    },
  },
  test: { environment: 'node' },
})
