# AnchorCheck — Local Hosting Guide

Run AnchorCheck directly on your own computer so the backend can connect to the internal Kuehne + Nagel network/VPN (`internal.api.kuehne-nagel.com`) while verifying Blue Anchor Line and Carrier Bills of Lading.

## Prerequisites

- **Node.js 20+** (recommended: Node.js 22 LTS) — check with `node -v`
- Access to the Kuehne + Nagel internal network or VPN (for `KN Shipments` API lookups)
- A **Gemini API key** (for PDF extraction) and your **KN DAS API key**

## 1. Download or Clone the Project

- **Option A (GitHub):** Push this app to GitHub using the AI Studio GitHub button, then run:
  ```bash
  git clone <your-repo-url>
  cd <your-repo-folder>
  ```
- **Option B (ZIP):** Download the project files from AI Studio and unzip them to a local folder.

## 2. Configure Environment Variables

Copy `.env.example` to `.env` in the project root (`.env` is git-ignored so secrets stay local):

**macOS / Linux:**
```bash
cp .env.example .env
```

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

Open `.env` and fill in your real keys:
```env
GEMINI_API_KEY="your-gemini-api-key"
KN_DAS_API_KEY="your-kn-das-api-key"
APP_URL="http://localhost:3000"
PORT="3000"
```

## 3. Install Dependencies and Start Locally

```bash
npm install
npm run dev
```

Open **http://localhost:3000** in your browser.

- Upload individual PDFs, folders, or `.zip` archives on the default **Upload & Sample** screen to match and audit pairs by 7-digit tracking number.
- Open **KN Shipments** to query `internal.api.kuehne-nagel.com` directly by shipment tracking number.

## Corporate Network / TLS Certificate Notes

- **Corporate Root CA:** If Node.js reports a TLS certificate error when connecting to `internal.api.kuehne-nagel.com`, point `NODE_EXTRA_CA_CERTS` to your corporate root CA `.pem` file before starting:
  - **macOS / Linux:** `NODE_EXTRA_CA_CERTS=/path/to/kn-root-ca.pem npm run dev`
  - **Windows PowerShell:** `$env:NODE_EXTRA_CA_CERTS="C:\path\to\kn-root-ca.pem"; npm run dev`
- **Production Mode Locally:** To run a compiled production bundle locally instead of Vite dev middleware:
  ```bash
  npm run build
  NODE_ENV=production npx tsx server.ts
  ```
  (On Windows PowerShell: `$env:NODE_ENV="production"; npx tsx server.ts`)
