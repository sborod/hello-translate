import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  plugins: [tailwind(), solid()],
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
});
