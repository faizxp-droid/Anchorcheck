import type { VerificationReport } from '../types/bl';

const STORAGE_KEY = 'anchorcheck_audit_history_v1';
const MAX_HISTORY_ITEMS = 50;

export function loadAuditHistory(): VerificationReport[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VerificationReport[]) : [];
  } catch {
    return [];
  }
}

export function saveAuditReport(report: VerificationReport): VerificationReport[] {
  const existing = loadAuditHistory();
  // Strip transient blob: URLs before persisting to localStorage
  const storableReport: VerificationReport = {
    ...report,
    fileUrls: report.fileUrls
      ? {
          balUrl: report.fileUrls.balUrl?.startsWith('blob:')
            ? undefined
            : report.fileUrls.balUrl,
          carrierUrl: report.fileUrls.carrierUrl?.startsWith('blob:')
            ? undefined
            : report.fileUrls.carrierUrl,
        }
      : undefined,
  };
  const updated = [storableReport, ...existing.filter((r) => r.id !== report.id)].slice(
    0,
    MAX_HISTORY_ITEMS
  );
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors gracefully
  }
  return updated;
}

export function saveAuditReportsBatch(reports: VerificationReport[]): VerificationReport[] {
  if (reports.length === 0) return loadAuditHistory();
  const existing = loadAuditHistory();
  const storable = reports.slice(-MAX_HISTORY_ITEMS).map((report) => ({
    ...report,
    fileUrls: report.fileUrls
      ? {
          balUrl: report.fileUrls.balUrl?.startsWith('blob:')
            ? undefined
            : report.fileUrls.balUrl,
          carrierUrl: report.fileUrls.carrierUrl?.startsWith('blob:')
            ? undefined
            : report.fileUrls.carrierUrl,
        }
      : undefined,
  }));
  const incomingIds = new Set(storable.map((r) => r.id));
  const updated = [
    ...storable.reverse(),
    ...existing.filter((r) => !incomingIds.has(r.id)),
  ].slice(0, MAX_HISTORY_ITEMS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors gracefully
  }
  return updated;
}

export function clearAuditHistory(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function base64ToBlobUrl(base64: string, mimeType = 'application/pdf'): string {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}
