import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// Backend origin is baked in at build time. Only this origin is requested as a host permission.
const BACKEND_ORIGIN = process.env.TUTORLY_BACKEND_ORIGIN ?? 'http://localhost:8000';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  outDir: 'dist',
  vite: () => ({
    plugins: [tailwindcss()],
    define: {
      __BACKEND_ORIGIN__: JSON.stringify(BACKEND_ORIGIN),
      __SUPABASE_URL__: JSON.stringify(process.env.TUTORLY_SUPABASE_URL ?? ''),
      __SUPABASE_ANON_KEY__: JSON.stringify(process.env.TUTORLY_SUPABASE_ANON_KEY ?? ''),
    },
  }),
  manifest: {
    name: 'Tutorly — YouTube Learning Buddy',
    description:
      'Translate, explain and quiz yourself on YouTube educational videos in your language. Original audio is never changed.',
    version: '0.1.0',
    default_locale: 'en',
    // See PERMISSIONS.md for the reason behind each entry.
    permissions: ['sidePanel', 'storage'],
    host_permissions: [`${BACKEND_ORIGIN}/*`],
    action: { default_title: 'Tutorly' },
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    minimum_chrome_version: '116',
  },
});
