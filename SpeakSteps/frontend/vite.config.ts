import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

/** Every file in dist/ as a root-relative URL. */
function listBuiltFiles(dir: string, prefix = ''): string[] {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap((entry) =>
    entry.isDirectory()
      ? listBuiltFiles(path.join(dir, entry.name), `${prefix}/${entry.name}`)
      : [`${prefix}/${entry.name}`],
  );
}

/** Writes dist/sw.js with the list of built files to save for offline use. */
function writeServiceWorker(distDir: string): void {
  const urls = listBuiltFiles(distDir)
    .filter((url) => url !== '/sw.js' && !url.endsWith('.map'))
    .sort();
  const template = fs.readFileSync(path.resolve(__dirname, 'service-worker.js'), 'utf8');
  // Changes whenever any built file or the worker itself changes, so browsers pick up new builds.
  const hash = crypto.createHash('sha256').update(template);
  for (const url of urls) hash.update(url).update(fs.readFileSync(path.join(distDir, url)));
  fs.writeFileSync(
    path.join(distDir, 'sw.js'),
    template
      .replace('__BUILD_VERSION__', hash.digest('hex').slice(0, 12))
      .replace('self.__PRECACHE_URLS__', JSON.stringify(urls)),
  );
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." still resolve in production builds.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // After the copy above, so those images are saved offline too.
          if (fs.existsSync(distDir)) writeServiceWorker(distDir);
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3000',
          changeOrigin: true,
        },
      },
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
