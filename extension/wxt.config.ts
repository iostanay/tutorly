import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// Backend origin is baked in at build time. Only this origin is requested as a host permission.
const BACKEND_ORIGIN = process.env.TUTORLY_BACKEND_ORIGIN ?? 'http://localhost:8000';
// Store-policy switch: builds distributed through the Mac App Store must not sell credits through an
// external checkout (App Store Review Guideline 3.1.1). Safari builds hide the Buy buttons and point to
// the website instead; set TUTORLY_HIDE_PURCHASES=0/1 to override for any browser.
const hidePurchases = (browser: string) => (process.env.TUTORLY_HIDE_PURCHASES ? process.env.TUTORLY_HIDE_PURCHASES === '1' : browser === 'safari');
const CREDITS_URL = process.env.TUTORLY_CREDITS_URL ?? '';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  outDir: 'dist',
  vite: ({ browser }) => ({
    plugins: [tailwindcss()],
    define: {
      __BACKEND_ORIGIN__: JSON.stringify(BACKEND_ORIGIN),
      __HIDE_PURCHASES__: JSON.stringify(hidePurchases(browser)),
      __CREDITS_URL__: JSON.stringify(CREDITS_URL),
      __SUPABASE_URL__: JSON.stringify(process.env.TUTORLY_SUPABASE_URL ?? ''),
      __SUPABASE_ANON_KEY__: JSON.stringify(process.env.TUTORLY_SUPABASE_ANON_KEY ?? ''),
    },
  }),
  // Safari has no side panel API: the same panel opens in a standalone window (src/lib/panel.ts),
  // so the `sidePanel` permission and the `side_panel` manifest key are dropped for that target.
  // Build with `npm run build:safari`, then wrap with Xcode: docs/SAFARI.md.
  manifest: ({ browser }) => ({
    name: 'Tutorly — YouTube Learning Buddy',
    description:
      'Translate, explain and quiz yourself on YouTube educational videos in your language. Original audio is never changed.',
    version: '0.1.0',
    default_locale: 'en',
    // See PERMISSIONS.md for the reason behind each entry.
    permissions: browser === 'safari' ? ['storage'] : ['sidePanel', 'storage'],
    host_permissions: [`${BACKEND_ORIGIN}/*`],
    action: { default_title: 'Tutorly' },
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    ...(browser === 'safari' ? {} : { minimum_chrome_version: '116' }),
  }),
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.browser === 'safari') {
        delete (manifest as Record<string, unknown>).side_panel;
        delete (manifest as Record<string, unknown>).sidebar_action;
        // WXT adds `sidePanel` for the sidepanel entrypoint; Safari rejects unknown permissions.
        manifest.permissions = (manifest.permissions ?? []).filter((p) => p !== 'sidePanel');
      }
    },
  },
});
