import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function staticCvPlugin() {
  const renderPath = path.resolve(process.cwd(), 'src/renderHtml.js');
  return {
    name: 'static-cv-html',
    async transformIndexHtml(html) {
      // Bust ESM cache in dev mode so edits to cvData.js / renderHtml.js reflect immediately
      const modUrl = `${pathToFileURL(renderPath).href}?t=${Date.now()}`;
      const { renderAppHtml } = await import(modUrl);
      return html.replace('<!--APP_HTML-->', renderAppHtml());
    },
    closeBundle() {
      const sitemapPath = path.resolve(process.cwd(), 'dist/sitemap.xml');
      if (fs.existsSync(sitemapPath)) {
        const today = new Date().toISOString().slice(0, 10);
        const xml = fs.readFileSync(sitemapPath, 'utf8');
        const updated = xml.replace(/<lastmod>[^<]*<\/lastmod>/, `<lastmod>${today}</lastmod>`);
        fs.writeFileSync(sitemapPath, updated, 'utf8');
      }
    },
    configureServer(server) {
      server.watcher.on('change', (file) => {
        if (file.endsWith('cvData.js') || file.endsWith('renderHtml.js')) {
          server.ws.send({ type: 'full-reload' });
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [
    tailwindcss(),
    staticCvPlugin(),
  ],
});
