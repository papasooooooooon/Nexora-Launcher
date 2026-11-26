// Сборка интерфейса: JSX -> один JS-файл. Запуск: node build.mjs [--watch]
import { build, context } from 'esbuild';

const opts = {
  entryPoints: ['renderer/src/main.jsx'],
  bundle: true,
  outfile: 'renderer/dist/app.js',
  format: 'iife',
  target: 'chrome120',
  jsx: 'automatic',
  minify: !process.argv.includes('--watch'),
  sourcemap: false,
  nodePaths: process.env.NODE_PATH ? process.env.NODE_PATH.split(':') : [],
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.svg': 'dataurl' },
  logLevel: 'info',
};

if (process.argv.includes('--watch')) {
  const ctx = await context(opts);
  await ctx.watch();
  console.log('watching…');
} else {
  await build(opts);
}
