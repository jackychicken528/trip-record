import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const STORE_NAMES = ['Trip', 'TripSettings', 'TripGroup'];

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function sendEmpty(res, status = 204) {
  res.statusCode = status;
  res.end();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function normalizeStore(data) {
  const normalized = { ...data };
  STORE_NAMES.forEach((storeName) => {
    if (!Array.isArray(normalized[storeName])) normalized[storeName] = [];
  });
  return normalized;
}

function safeSegment(value, fallback = 'file') {
  const cleaned = String(value || fallback).replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned || fallback;
}

function getMimeType(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.kml') return 'application/vnd.google-earth.kml+xml';
  if (ext === '.geojson' || ext === '.json') return 'application/geo+json';
  if (ext === '.xml') return 'application/xml';
  return 'application/octet-stream';
}

export function tripRecordStoragePlugin() {
  const dataDir = process.env.TRIP_RECORD_DATA_DIR
    ? path.resolve(process.env.TRIP_RECORD_DATA_DIR)
    : path.resolve(process.cwd(), '.server-data');
  const dataFile = path.join(dataDir, 'trip-record.json');
  const uploadDir = path.join(dataDir, 'uploads');

  async function ensureStorage() {
    await fs.mkdir(uploadDir, { recursive: true });
  }

  async function readData() {
    await ensureStorage();
    try {
      const text = await fs.readFile(dataFile, 'utf8');
      return normalizeStore(JSON.parse(text));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return normalizeStore({});
    }
  }

  async function writeData(data) {
    await ensureStorage();
    const tmpFile = `${dataFile}.tmp`;
    await fs.writeFile(tmpFile, JSON.stringify(normalizeStore(data), null, 2));
    await fs.rename(tmpFile, dataFile);
  }

  async function handleApi(req, res, next) {
    const requestUrl = new URL(req.url, 'http://localhost');
    if (!requestUrl.pathname.startsWith('/api/trip-record')) {
      next();
      return;
    }

    try {
      const parts = requestUrl.pathname
        .replace(/^\/api\/trip-record\/?/, '')
        .split('/')
        .filter(Boolean)
        .map(decodeURIComponent);

      if (parts[0] === 'health') {
        sendJson(res, 200, { ok: true, dataDir });
        return;
      }

      if (parts[0] === 'files' && parts[1]) {
        const fileName = safeSegment(parts[1]);
        const filePath = path.join(uploadDir, fileName);
        if (!filePath.startsWith(uploadDir)) {
          sendJson(res, 400, { error: 'Invalid file path' });
          return;
        }
        try {
          const file = await fs.readFile(filePath);
          res.statusCode = 200;
          res.setHeader('Content-Type', getMimeType(fileName));
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.end(file);
        } catch (error) {
          if (error.code === 'ENOENT') {
            sendJson(res, 404, { error: 'File not found' });
            return;
          }
          throw error;
        }
        return;
      }

      if (parts[0] === 'uploads' && req.method === 'POST') {
        const body = await readBody(req);
        const originalName = safeSegment(requestUrl.searchParams.get('fileName'));
        const fileName = `${crypto.randomUUID()}-${originalName}`;
        await ensureStorage();
        await fs.writeFile(path.join(uploadDir, fileName), body);
        sendJson(res, 201, {
          file_url: `/api/trip-record/files/${encodeURIComponent(fileName)}`,
          file_name: originalName,
          file_type: req.headers['content-type'] || 'application/octet-stream',
        });
        return;
      }

      const storeName = parts[0];
      if (!STORE_NAMES.includes(storeName)) {
        sendJson(res, 404, { error: 'Unknown store' });
        return;
      }

      const id = parts[1];
      const data = await readData();
      const records = data[storeName];

      if (req.method === 'GET' && !id) {
        sendJson(res, 200, records);
        return;
      }

      if (req.method === 'GET' && id) {
        const record = records.find((item) => item.id === id);
        if (!record) {
          sendJson(res, 404, { error: 'Record not found' });
          return;
        }
        sendJson(res, 200, record);
        return;
      }

      if (req.method === 'POST' && !id) {
        const now = new Date().toISOString();
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        const record = {
          ...body,
          id: body.id || crypto.randomUUID(),
          created_date: body.created_date || now,
          updated_date: now,
          created_by: body.created_by || 'server@trip-record',
        };
        records.push(record);
        await writeData(data);
        sendJson(res, 201, record);
        return;
      }

      if (req.method === 'PATCH' && id) {
        const index = records.findIndex((item) => item.id === id);
        if (index === -1) {
          sendJson(res, 404, { error: 'Record not found' });
          return;
        }
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        const existing = records[index];
        const record = {
          ...existing,
          ...body,
          id,
          created_date: existing.created_date,
          created_by: existing.created_by || 'server@trip-record',
          updated_date: new Date().toISOString(),
        };
        records[index] = record;
        await writeData(data);
        sendJson(res, 200, record);
        return;
      }

      if (req.method === 'DELETE' && id) {
        data[storeName] = records.filter((item) => item.id !== id);
        await writeData(data);
        sendEmpty(res);
        return;
      }

      sendJson(res, 405, { error: 'Method not allowed' });
    } catch (error) {
      sendJson(res, 500, { error: error.message || 'Server storage error' });
    }
  }

  return {
    name: 'trip-record-server-storage',
    configureServer(server) {
      server.middlewares.use(handleApi);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleApi);
    },
  };
}
