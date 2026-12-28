import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { resolveAdminPort } from './port.ts';

// Порт дашборда — тот же, что и у сервера: правило одно, иначе прокси уедет не туда.
const adminPort = resolveAdminPort(process.env);

export default defineConfig({
  root: 'src',
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      // Слэш обязателен: без него префиксное совпадение перехватывает
      // собственный модуль приложения /api.ts — он уходил бы на сервер дашборда.
      '/api/': `http://localhost:${adminPort}`
    }
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true
  }
});
