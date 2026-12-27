// Separa só os arquivos públicos da loja para a Cloudflare servir.
// Código, testes e ZIPs NÃO vão para a pasta pública.
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-cloudflare');
const files = [
  'index.html',
  'admin.html',
  'checkout.html',
  'colecao.html',
  'tema.css',
  'termos.js',
];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const file of files) {
  await copyFile(join(root, file), join(out, file));
}
console.log(`dist-cloudflare: ${files.length} arquivos públicos`);
