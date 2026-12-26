import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

function localSavePlugin() {
  return {
    name: 'local-save',
    configureServer(server) {
      server.middlewares.use('/__save', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; res.end('Method not allowed'); return; }
        try {
          const url = new URL(req.url, 'http://localhost');
          const name = (url.searchParams.get('name') || 'video.webm').replace(/[^a-zA-Z0-9._-]/g, '_');
          const outDir = path.resolve(process.cwd(), 'output', 'shorts');
          fs.mkdirSync(outDir, { recursive: true });
          const filePath = path.join(outDir, name);
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            fs.writeFileSync(filePath, Buffer.concat(chunks));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, path: filePath, name }));
          });
          req.on('error', (e) => { res.statusCode = 500; res.end(String(e)); });
        } catch (e) { res.statusCode = 500; res.end(String(e?.message || e)); }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localSavePlugin()],
  base: './',
  build: {
    target: 'esnext',
    rollupOptions: {
      input: {
        app: path.resolve(process.cwd(), 'index.html'),
        newPage: path.resolve(process.cwd(), 'satisfyloop', 'index.html'),
      },
    },
  },
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] }
});
