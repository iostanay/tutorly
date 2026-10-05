import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  define: {
    __BACKEND_ORIGIN__: JSON.stringify('http://localhost:8000'),
    __SUPABASE_URL__: JSON.stringify(''),
    __SUPABASE_ANON_KEY__: JSON.stringify(''),
  },
});
