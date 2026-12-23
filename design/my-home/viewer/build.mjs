import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = (file) => fileURLToPath(new URL(file, import.meta.url));
const { outputFiles } = await build({
  entryPoints: [here('./scene.js')],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2020',
  minify: true,
  legalComments: 'inline',
});
const template = await readFile(here('./viewer.html'), 'utf8');
await writeFile(
  here('../../../assets/my-home/viewer.homeview'),
  template.replace('/* VIEWER */', () => outputFiles[0].text.replace(/<\/script/gi, '<\\/script')),
);
