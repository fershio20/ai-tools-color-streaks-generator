import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' keeps the build portable (any folder, static host or artifact).
export default defineConfig({
  base: './',
  plugins: [react()],
});
