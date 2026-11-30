import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // strictPort: as APIs só liberam CORS para a origem 5173; melhor falhar do que subir silenciosamente na 5174.
  server: { port: 5173, strictPort: true },
})
