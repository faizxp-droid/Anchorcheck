import type { BatchMatchedPair, BatchVerificationResult, FailedBatchExtraction } from '../types/bl';

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula prefixes (=, +, -, @) while preserving numeric values
  const safe =
    typeof value === 'string' && /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildTimestampSuffix(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatContainersInline(pair: BatchMatchedPair): string {
  const containers =
    pair.report.carrierDocument.containers.length > 0
      ? pair.report.carrierDocument.containers
      : pair.report.balDocument.containers;
  return containers.map((c) => c.containerNumber).filter(Boolean).join(' | ');
}

function extractTrackingFromFailedItem(fail: FailedBatchExtraction): string {
  const match = fail.fileName.match(/Tracking #(\d{7,12})/);
  return match ? match[1] : '';
}

export function downloadClearedTrackingList(
  batch: BatchVerificationResult,
  format: 'csv' | 'txt'
): void {
  const cleared = batch.matchedPairs
    .filter((p) => p.report.overallStatus === 'PASS')
    .sort((a, b) => a.trackingNumber.localeCompare(b.trackingNumber));

  const stamp = buildTimestampSuffix();

  if (format === 'txt') {
    const content = cleared.map((p) => p.trackingNumber).join('\n');
    triggerFileDownload(content, `cleared-tracking-numbers-${stamp}.txt`, 'text/plain;charset=utf-8');
    return;
  }

  const headers = [
    'Tracking Number',
    'Verdict',
    'BAL BL No.',
    'Carrier BL No.',
    'Carrier',
    'POD',
    'POD Rule',
    'Containers',
    'Gross Weight (kg)',
    'Volume (CBM)',
    'Package Count',
    'Carrier BL Type',
    'BAL File',
    'Carrier File',
  ];

  const rows = cleared.map((p) => [
    p.trackingNumber,
    'CLEARED',
    p.report.balDocument.documentNumber,
    p.report.carrierDocument.documentNumber,
    p.report.carrierDocument.issuerName,
    p.report.podName,
    p.report.podCountry,
    formatContainersInline(p),
    p.report.carrierDocument.grossWeightKg ?? p.report.balDocument.grossWeightKg ?? '',
    p.report.carrierDocument.volumeCbm ?? p.report.balDocument.volumeCbm ?? '',
    p.report.carrierDocument.packageCount ?? p.report.balDocument.packageCount ?? '',
    p.report.carrierDocument.releaseType,
    p.report.balDocument.fileName,
    p.report.carrierDocument.fileName,
  ]);

  const csv = [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n');

  // Prefix UTF-8 BOM so Excel opens cleanly
  triggerFileDownload(`\uFEFF${csv}`, `cleared-tracking-numbers-${stamp}.csv`, 'text/csv;charset=utf-8');
}

export function downloadFailedTrackingList(
  batch: BatchVerificationResult,
  format: 'csv' | 'txt'
): void {
  const discrepancies = batch.matchedPairs
    .filter((p) => p.report.overallStatus === 'FAIL')
    .sort((a, b) => a.trackingNumber.localeCompare(b.trackingNumber));

  const stamp = buildTimestampSuffix();

  if (format === 'txt') {
    const ids = [
      ...discrepancies.map((p) => p.trackingNumber),
      ...batch.failedExtractions
        .map((f) => extractTrackingFromFailedItem(f))
        .filter(Boolean),
    ];
    const unique = Array.from(new Set(ids)).sort();
    triggerFileDownload(
      unique.join('\n'),
      `failed-tracking-numbers-${stamp}.txt`,
      'text/plain;charset=utf-8'
    );
    return;
  }

  const headers = [
    'Tracking Number',
    'Status',
    'Failed Checks',
    'Details',
    'BAL BL No.',
    'Carrier BL No.',
    'POD',
    'BAL File',
    'Carrier File',
  ];

  const discrepancyRows = discrepancies.map((p) => {
    const failedChecks = p.report.checks.filter((c) => c.status === 'FAIL');
    return [
      p.trackingNumber,
      'FAILED_DISCREPANCY',
      failedChecks.map((c) => c.title).join('; '),
      failedChecks.map((c) => `${c.title}: ${c.explanation}`).join(' | '),
      p.report.balDocument.documentNumber,
      p.report.carrierDocument.documentNumber,
      p.report.podName,
      p.report.balDocument.fileName,
      p.report.carrierDocument.fileName,
    ];
  });

  const errorRows = batch.failedExtractions.map((fail) => [
    extractTrackingFromFailedItem(fail),
    'AUDIT_ERROR',
    'Processing Error',
    fail.error,
    '',
    '',
    '',
    fail.fileName,
    '',
  ]);

  const csv = [headers, ...discrepancyRows, ...errorRows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n');

  triggerFileDownload(`\uFEFF${csv}`, `failed-tracking-numbers-${stamp}.csv`, 'text/csv;charset=utf-8');
}

export function downloadFullBatchReport(batch: BatchVerificationResult): void {
  const stamp = buildTimestampSuffix();
  const sorted = [...batch.matchedPairs].sort((a, b) =>
    a.trackingNumber.localeCompare(b.trackingNumber)
  );

  const headers = [
    'Tracking Number',
    'Verdict',
    'Failed / Review Checks',
    'BAL BL No.',
    'Carrier BL No.',
    'Carrier',
    'POD',
    'POD Rule',
    'Containers',
    'BAL Weight (kg)',
    'Carrier Weight (kg)',
    'BAL Volume (CBM)',
    'Carrier Volume (CBM)',
    'BAL Packages',
    'Carrier Packages',
    'Carrier BL Type',
    'BAL File',
    'Carrier File',
  ];

  const matchedRows = sorted.map((p) => {
    const issues = p.report.checks.filter((c) => c.status === 'FAIL' || c.status === 'WARN');
    return [
      p.trackingNumber,
      p.report.overallStatus === 'PASS'
        ? 'CLEARED'
        : p.report.overallStatus === 'FAIL'
          ? 'FAILED'
          : 'REVIEW',
      issues.map((c) => `${c.title} (${c.status}): ${c.explanation}`).join(' | '),
      p.report.balDocument.documentNumber,
      p.report.carrierDocument.documentNumber,
      p.report.carrierDocument.issuerName,
      p.report.podName,
      p.report.podCountry,
      formatContainersInline(p),
      p.report.balDocument.grossWeightKg ?? '',
      p.report.carrierDocument.grossWeightKg ?? '',
      p.report.balDocument.volumeCbm ?? '',
      p.report.carrierDocument.volumeCbm ?? '',
      p.report.balDocument.packageCount ?? '',
      p.report.carrierDocument.packageCount ?? '',
      p.report.carrierDocument.releaseType,
      p.report.balDocument.fileName,
      p.report.carrierDocument.fileName,
    ];
  });

  const errorRows = batch.failedExtractions.map((fail) => [
    extractTrackingFromFailedItem(fail),
    'AUDIT_ERROR',
    fail.error,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    fail.fileName,
    '',
  ]);

  const unmatchedRows = batch.unmatchedDocuments.map((u) => [
    u.trackingNumber || '',
    'UNMATCHED',
    u.reason,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    u.fileName,
    '',
  ]);

  const csv = [headers, ...matchedRows, ...errorRows, ...unmatchedRows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n');

  triggerFileDownload(`\uFEFF${csv}`, `batch-audit-full-${stamp}.csv`, 'text/csv;charset=utf-8');
}
