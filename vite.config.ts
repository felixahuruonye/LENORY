import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export default defineConfig({
  root: 'client',
  build: {
    outDir: '../dist/public',
    manifest: true,
    emptyOutDir: true,
    // Keep rarely-used document and chart engines out of the first app chunk.
    // Route pages are loaded with React.lazy in App.tsx; these named vendor
    // chunks make their heavy dependencies independently cacheable as well.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("/node_modules/")) return;
          if (id.includes("/pdfjs-dist/")) return "vendor-pdf";
          if (id.includes("/exceljs/") || id.includes("/jszip/")) return "vendor-spreadsheets";
          if (id.includes("/docx/") || id.includes("/pptxgenjs/") || id.includes("/jspdf/") || id.includes("/pdfkit/")) return "vendor-documents";
          if (id.includes("/recharts/") || id.includes("/d3-")) return "vendor-charts";
          if (id.includes("/katex/") || id.includes("/rehype-katex/")) return "vendor-math";
        },
      },
    },
  },
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './client/src'),
      '@shared': path.resolve(__dirname, './shared'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3000',
        ws: true,
      },
    },
  },
});
