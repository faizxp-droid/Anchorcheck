import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { verifyBlBatch, verifyBlPair } from './server/blVerifier.ts';

const DEFAULT_KN_DOC_API_BASE =
  'https://internal.api.kuehne-nagel.com/document-management/discovery/document-retrieval/v1';

function resolveKnDocApiBase(): string {
  const custom = process.env.KN_DOC_API_BASE_URL?.trim();
  if (!custom) return DEFAULT_KN_DOC_API_BASE;
  try {
    const parsed = new URL(custom);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      (host === 'kuehne-nagel.com' || host.endsWith('.kuehne-nagel.com'))
    ) {
      return custom.replace(/\/+$/, '');
    }
  } catch {
    // Fall back to default allowlisted KN endpoint
  }
  return DEFAULT_KN_DOC_API_BASE;
}

const KN_DOC_API_BASE = resolveKnDocApiBase();

function extractCursorFromLink(link: unknown): string | null {
  if (typeof link !== 'string' || !link.trim()) return null;
  try {
    const parsed = new URL(link);
    return parsed.searchParams.get('cursor');
  } catch {
    return null;
  }
}

function buildKnHeaders(accept: string): Record<string, string> {
  const token = process.env.KN_DAS_API_KEY?.trim();
  if (!token) {
    const err = new Error(
      'KN_DAS_API_KEY is not configured. Add KN_DAS_API_KEY to your local .env file (or Settings > Secrets) and restart the server.'
    ) as Error & { status?: number; code?: string };
    err.status = 503;
    err.code = 'MISSING_KN_API_KEY';
    throw err;
  }
  return {
    Accept: accept,
    'X-KN-Correlation-ID': crypto.randomUUID(),
    'X-KN-Request-ID': crypto.randomUUID(),
    'X-KN-DAS-Authorization-Token': token,
  };
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      const err = new Error(
        'Timed out connecting to internal.api.kuehne-nagel.com. Please check network connectivity and retry.'
      ) as Error & { status?: number; code?: string };
      err.status = 504;
      err.code = 'KN_NETWORK_UNREACHABLE';
      throw err;
    }
    const causeCode =
      typeof error === 'object' &&
      error !== null &&
      'cause' in error &&
      typeof (error as { cause?: { code?: unknown } }).cause?.code === 'string'
        ? (error as { cause: { code: string } }).cause.code
        : '';
    if (
      causeCode.includes('CERT') ||
      causeCode.includes('TLS') ||
      causeCode.includes('SELF_SIGNED') ||
      causeCode.includes('UNABLE_TO_VERIFY')
    ) {
      const err = new Error(
        `TLS certificate verification failed (${causeCode}) connecting to internal.api.kuehne-nagel.com. Set NODE_EXTRA_CA_CERTS to your corporate root CA .pem file and restart the local server.`
      ) as Error & { status?: number; code?: string };
      err.status = 502;
      err.code = 'KN_TLS_ERROR';
      throw err;
    }
    const err = new Error(
      'Unable to reach internal.api.kuehne-nagel.com from this server. Check your network/VPN connectivity and retry.'
    ) as Error & { status?: number; code?: string };
    err.status = 502;
    err.code = 'KN_NETWORK_UNREACHABLE';
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchKnDocumentPdfBase64(docId: string): Promise<string> {
  const headers = buildKnHeaders('application/pdf, application/octet-stream, application/json');
  const candidateUrls = [
    `${KN_DOC_API_BASE}/documents/${encodeURIComponent(docId)}`,
    `${KN_DOC_API_BASE}/documents/${encodeURIComponent(docId)}/content`,
  ];

  let lastStatus = 0;
  for (const url of candidateUrls) {
    const res = await fetchWithTimeout(url, { method: 'GET', headers });
    lastStatus = res.status;
    if (res.ok) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json')) {
        const json = (await res.json()) as { content?: string; data?: string; base64?: string };
        const rawBase64 = json.content || json.data || json.base64;
        if (typeof rawBase64 === 'string' && rawBase64.length > 0) {
          return rawBase64;
        }
      } else {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 0) {
          return buf.toString('base64');
        }
      }
    }
    if (res.status === 401 || res.status === 403) {
      const err = new Error(
        `Kuehne + Nagel API rejected the request (${res.status}). Check that KN_DAS_API_KEY in Settings > Secrets is valid and active.`
      ) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
  }

  const err = new Error(
    `Could not download PDF binary for document ${docId} (last status ${lastStatus || 'unknown'}). Provide the document download endpoint path if different from /documents/{id}.`
  ) as Error & { status?: number };
  err.status = lastStatus >= 400 ? lastStatus : 502;
  throw err;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Verify two directly uploaded PDF files (sent as base64)
  app.post('/api/verify/upload', async (req, res) => {
    try {
      const { fileA, fileB } = req.body as {
        fileA?: { filename: string; base64: string };
        fileB?: { filename: string; base64: string };
      };

      if (!fileA?.base64 || !fileB?.base64) {
        res.status(400).json({ error: 'Both a Blue Anchor Line PDF and a Carrier BL PDF are required.' });
        return;
      }

      const report = await verifyBlPair({
        docA: { filename: fileA.filename || 'Document_A.pdf', base64: fileA.base64 },
        docB: { filename: fileB.filename || 'Document_B.pdf', base64: fileB.base64 },
        source: 'upload',
      });

      res.json({ report });
    } catch (error: unknown) {
      console.error('Error verifying uploaded BL pair:', error);
      const message = error instanceof Error ? error.message : 'Verification failed.';
      res.status(500).json({ error: message });
    }
  });

  // Match and verify a batch of multiple uploaded PDFs by 7-digit tracking number in filename
  app.post('/api/verify/batch', async (req, res) => {
    try {
      const { files } = req.body as {
        files?: Array<{ filename?: string; base64?: string }>;
      };

      if (!Array.isArray(files) || files.length < 2) {
        res.status(400).json({
          error: 'Upload at least 2 PDF files to match and compare by filename tracking number.',
        });
        return;
      }

      const validFiles = files
        .filter(
          (f): f is { filename: string; base64: string } =>
            typeof f?.filename === 'string' &&
            f.filename.trim().length > 0 &&
            typeof f?.base64 === 'string' &&
            f.base64.length > 0
        )
        .map((f) => ({ filename: f.filename.trim(), base64: f.base64 }));

      if (validFiles.length < 2) {
        res.status(400).json({
          error: 'At least 2 valid PDF files are required for batch matching.',
        });
        return;
      }

      const batch = await verifyBlBatch({ files: validFiles });
      res.json({ batch });
    } catch (error: unknown) {
      console.error('Error verifying BL batch:', error);
      const message = error instanceof Error ? error.message : 'Batch verification failed.';
      res.status(500).json({ error: message });
    }
  });

  // Verify the two real BL PDFs attached by the user in workspace public/assets/aistudio
  app.post('/api/verify/sample', async (_req, res) => {
    try {
      const carrierRel = '/assets/aistudio/X10_1077974916_0_17cd4067.pdf';
      const balRel = '/assets/aistudio/B12_1077974916_0_58f76010.pdf';

      const carrierPath = path.join(__dirname, 'public', carrierRel);
      const balPath = path.join(__dirname, 'public', balRel);

      if (!fs.existsSync(carrierPath) || !fs.existsSync(balPath)) {
        res.status(404).json({ error: 'Attached sample PDF files were not found on the server.' });
        return;
      }

      const carrierBase64 = fs.readFileSync(carrierPath).toString('base64');
      const balBase64 = fs.readFileSync(balPath).toString('base64');

      const report = await verifyBlPair({
        docA: { filename: 'B12_1077974916_BlueAnchorLine_SWB.pdf', base64: balBase64 },
        docB: { filename: 'X10_1077974916_MSC_Carrier_SWB.pdf', base64: carrierBase64 },
        source: 'sample',
        fileUrls: {
          docAUrl: balRel,
          docBUrl: carrierRel,
        },
      });

      res.json({ report });
    } catch (error: unknown) {
      console.error('Error verifying attached sample BL pair:', error);
      const message = error instanceof Error ? error.message : 'Sample verification failed.';
      res.status(500).json({ error: message });
    }
  });

  // Kuehne + Nagel Document Retrieval API v1 — list shipment documents by tracking number
  app.get('/api/kn/documents', async (req, res) => {
    try {
      const trackingNumber =
        typeof req.query.trackingNumber === 'string' ? req.query.trackingNumber.trim() : '';

      if (!trackingNumber || !/^[A-Za-z0-9._-]{1,64}$/.test(trackingNumber)) {
        res.status(400).json({
          error: 'Please enter a valid shipment tracking number (letters, digits, hyphens, underscores).',
        });
        return;
      }

      const params = new URLSearchParams();
      params.set('trackingNumber', trackingNumber);

      if (typeof req.query.cursor === 'string' && req.query.cursor.trim()) {
        const cursor = req.query.cursor.trim();
        if (cursor.length > 1024) {
          res.status(400).json({ error: 'Invalid pagination cursor.' });
          return;
        }
        params.set('cursor', cursor);
      }

      if (typeof req.query.docCodes === 'string' && req.query.docCodes.trim()) {
        const docCodes = req.query.docCodes.trim();
        if (!/^[A-Za-z0-9|_,-]{1,128}$/.test(docCodes)) {
          res.status(400).json({
            error: 'Document codes may only contain letters, digits, and "|" separators (e.g. 380|913).',
          });
          return;
        }
        params.set('docCodes', docCodes);
      }

      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 300;
      const limit = Number.isFinite(rawLimit)
        ? Math.min(300, Math.max(1, Math.floor(rawLimit)))
        : 300;
      params.set('limit', String(limit));

      const boolFlags = [
        'includeAllChildBookings',
        'includeCoverBooking',
        'includeMasterBookings',
        'includeSubBookings',
      ] as const;

      for (const flag of boolFlags) {
        params.set(flag, req.query[flag] === 'true' ? 'true' : 'false');
      }

      const headers = buildKnHeaders('application/json, application/problem+json');
      const upstreamUrl = `${KN_DOC_API_BASE}/documents/shipments?${params.toString()}`;

      const upstreamRes = await fetchWithTimeout(upstreamUrl, {
        method: 'GET',
        headers,
      });

      const contentType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
      if (!upstreamRes.ok) {
        let detail = `Kuehne + Nagel API returned HTTP ${upstreamRes.status}.`;
        if (contentType.includes('json')) {
          try {
            const problem = (await upstreamRes.json()) as {
              title?: string;
              detail?: string;
              message?: string;
            };
            detail = problem.detail || problem.title || problem.message || detail;
          } catch {
            // Keep default detail
          }
        }
        res.status(upstreamRes.status).json({ error: detail });
        return;
      }

      const payload = (await upstreamRes.json()) as {
        self?: string;
        first?: string;
        prev?: string | null;
        next?: string | null;
        query?: Record<string, unknown>;
        documents?: unknown[];
      };

      res.json({
        self: payload.self,
        first: payload.first,
        prev: payload.prev ?? null,
        next: payload.next ?? null,
        prevCursor: extractCursorFromLink(payload.prev),
        nextCursor: extractCursorFromLink(payload.next),
        query: payload.query,
        documents: Array.isArray(payload.documents) ? payload.documents : [],
      });
    } catch (error: unknown) {
      const err = error as Error & { status?: number; code?: string };
      res.status(err.status || 500).json({
        code: err.code,
        error: err.message || 'Failed to query Kuehne + Nagel Document Retrieval API.',
      });
    }
  });

  // Download two selected documents from KN Document Retrieval API and verify as BAL + Carrier BL pair
  app.post('/api/kn/verify', async (req, res) => {
    try {
      const { docA, docB } = req.body as {
        docA?: { id: string; filename?: string };
        docB?: { id: string; filename?: string };
      };

      const validId = (id: unknown): id is string =>
        typeof id === 'string' &&
        /^[A-Za-z0-9._:-]{1,200}$/.test(id) &&
        !id.includes('..');

      if (!validId(docA?.id) || !validId(docB?.id)) {
        res.status(400).json({ error: 'Please select two valid document IDs to verify.' });
        return;
      }

      const [base64A, base64B] = await Promise.all([
        fetchKnDocumentPdfBase64(docA.id),
        fetchKnDocumentPdfBase64(docB.id),
      ]);

      const filenameA = docA.filename || `${docA.id}.pdf`;
      const filenameB = docB.filename || `${docB.id}.pdf`;

      const report = await verifyBlPair({
        docA: { filename: filenameA, base64: base64A },
        docB: { filename: filenameB, base64: base64B },
        source: 'kn_api',
      });

      res.json({
        report,
        pdfPreviews: {
          balBase64: report.balDocument.fileName === filenameA ? base64A : base64B,
          carrierBase64: report.carrierDocument.fileName === filenameA ? base64A : base64B,
        },
      });
    } catch (error: unknown) {
      const err = error as Error & { status?: number; code?: string };
      res.status(err.status || 500).json({
        code: err.code,
        error: err.message || 'Failed to retrieve and verify documents from KN API.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AnchorCheck server running at http://localhost:${PORT}`);
    console.log(
      `Configuration: GEMINI_API_KEY=${process.env.GEMINI_API_KEY ? 'configured' : 'missing'} | KN_DAS_API_KEY=${process.env.KN_DAS_API_KEY ? 'configured' : 'missing'}`
    );
  });
}

startServer();
