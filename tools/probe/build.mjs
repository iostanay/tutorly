import * as esbuild from 'esbuild';
await esbuild.build({
  entryPoints: ['entry.ts'], bundle: true, minify: true, format: 'iife', outfile: 'probe.min.js', logLevel: 'warning',
  plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /^@\/lib\/messages$/ }, () => ({ path: new URL('./messages-stub.ts', import.meta.url).pathname }));
    b.onResolve({ filter: /^@\// }, (a) => ({ path: new URL('../../extension/src/' + a.path.slice(2), import.meta.url).pathname + (a.path.endsWith('.ts') ? '' : '.ts') }));
  } }],
});
