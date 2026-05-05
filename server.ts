import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { google } from 'googleapis';
import multer from 'multer';
import dotenv from 'dotenv';
import { Readable } from 'stream';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Log all requests and environment
  app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} - ENV: ${process.env.NODE_ENV}`);
    next();
  });

  // Health Check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // Google Sheets & Drive Setup
  const SCOPES = [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive.file'
  ];

  const GAS_URL = process.env.GAS_URL || "https://script.google.com/macros/s/AKfycbxX7neSHURA19qT23PAZdJq_uesgduzODeikKBf1KVxmdvPyGDZPWEZ_HBSUoWVNbw/exec";

  const upload = multer({ storage: multer.memoryStorage() });

  // API Routes
  app.post('/api/login', async (req, res) => {
    try {
      const { nisn, tgl_lahir } = req.body;
      const response = await fetch(GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          action: 'login', 
          nisn: nisn?.toString().trim(), 
          tgl_lahir: tgl_lahir?.toString().trim() 
        }),
        redirect: 'follow'
      });
      
      const text = await response.text();
      try {
        const data = JSON.parse(text);
        res.json(data);
      } catch (e) {
        console.error('GAS Response was not JSON:', text);
        res.status(500).json({ 
          success: false, 
          message: 'GAS mengembalikan format non-JSON (HTML). Pastikan Deployment Apps Script sudah diatur ke "Anyone" dan URL sudah benar.' 
        });
      }
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'GAS Connection Error: ' + error.message });
    }
  });

  app.post('/api/save-all', upload.single('photo'), async (req: any, res: any) => {
    try {
      const file = req.file;
      let base64 = null;
      let mimetype = null;

      if (file) {
        base64 = file.buffer.toString('base64');
        mimetype = file.mimetype;
      }

      const response = await fetch(GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          action: 'saveAll', 
          ...req.body,
          mimetype,
          base64
        }),
        redirect: 'follow'
      });

      const text = await response.text();
      try {
        const data = JSON.parse(text);
        res.json(data);
      } catch (e) {
        console.error('GAS SaveAll Error:', text);
        res.status(500).json({ success: false, message: 'Gagal memproses respon server.' });
      }
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Koneksi ke server gagal: ' + error.message });
    }
  });

  // Catch-all for failed API routes
  app.all('/api/*', (req, res) => {
    console.log(`404 API Route: ${req.method} ${req.url}`);
    res.status(404).json({ 
      success: false, 
      message: `API Route not found: ${req.method} ${req.url}` 
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production' && process.env.VITE_DEV !== 'false') {
    console.log('Starting in DEVELOPMENT mode with Vite middleware');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    console.log('Starting in PRODUCTION mode serving static files');
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      // In production, serve index.html for all non-API routes
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  if (process.env.NODE_ENV !== 'production' || process.env.VERCEL !== '1') {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  }

  return app;
}

export const app = startServer().catch(err => {
  console.error('Failed to start server:', err);
  // Do not exit in serverless environment
  if (process.env.VERCEL !== '1') process.exit(1);
});

// Vercel Entry Point
export default async (req: any, res: any) => {
  const server = await app;
  if (!server) return res.status(500).send('Server failed to start');
  return server(req, res);
};
