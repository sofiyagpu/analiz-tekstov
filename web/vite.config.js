import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // GitHub Codespaces пробрасывает порт через *.app.github.dev
    allowedHosts: ['.app.github.dev', '.github.dev'],
    proxy: { '/api': 'http://localhost:3001' },
  },
});
