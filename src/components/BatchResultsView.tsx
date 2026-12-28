import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Square,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  downloadClearedTrackingList,
  downloadFailedTrackingList,
  downloadFullBatchReport,
} from '../lib/batchExport';
import type { BatchVerificationResult, VerificationReport } from '../types/bl';

export interface BatchProgressState {
  completed: number;
  total: number;
  cancelled?: boolean;
}

interface BatchResultsViewProps {
  batch: BatchVerificationResult;
  batchProgress?: BatchProgressState | null;
  retryableFailedCount?: number;
  onCancelBatch?: () => void;
  onRetryFailedPairs?: () => Promise<void>;
  onSelectReport: (report: VerificationReport) => void;
  onForceCompareUnmatched?: (fileNameA: string, fileNameB: string) => Promise<void>;
  onUploadMore: () => void;
  isVerifying: boolean;
}

const ROWS_PER_PAGE = 50;

export function BatchResultsView({
  batch,
  batchProgress,
  retryableFailedCount = 0,
  onCancelBatch,
  onRetryFailedPairs,
  onSelectReport,
  onForceCompareUnmatched,
  onUploadMore,
  isVerifying,
}: BatchResultsViewProps) {
  const [verdictFilter, setVerdictFilter] = useState<'ALL' | 'PASS' | 'FAIL' | 'WARN'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [exportFormat, setExportFormat] = useState<'csv' | 'txt'>('csv');
  const [copiedTracking, setCopiedTracking] = useState(false);
  const [matchedPage, setMatchedPage] = useState(1);
  const [unmatchedPage, setUnmatchedPage] = useState(1);
  const [selectedUnmatched, setSelectedUnmatched] = useState<string[]>([]);

  const { clearedCount, failedCount, reviewCount, sortedPairs } = useMemo(() => {
    let cleared = 0;
    let failed = 0;
    let review = 0;
    for (const p of batch.matchedPairs) {
      if (p.report.overallStatus === 'PASS') cleared++;
      else if (p.report.overallStatus === 'FAIL') failed++;
      else review++;
    }
    const sorted = [...batch.matchedPairs].sort((a, b) =>
      a.trackingNumber.localeCompare(b.trackingNumber)
    );
    return { clearedCount: cleared, failedCount: failed, reviewCount: review, sortedPairs: sorted };
  }, [batch.matchedPairs]);

  const totalFailedExportCount = failedCount + batch.failedExtractions.length;

  const filteredPairs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedPairs.filter((p) => {
      if (verdictFilter !== 'ALL' && p.report.overallStatus !== verdictFilter) return false;
      if (!q) return true;
      return (
        p.trackingNumber.toLowerCase().includes(q) ||
        (p.report.balDocument.documentNumber || '').toLowerCase().includes(q) ||
        (p.report.carrierDocument.documentNumber || '').toLowerCase().includes(q) ||
        p.report.podName.toLowerCase().includes(q) ||
        p.report.balDocument.fileName.toLowerCase().includes(q) ||
        p.report.carrierDocument.fileName.toLowerCase().includes(q)
      );
    });
  }, [sortedPairs, verdictFilter, searchQuery]);

  const matchedTotalPages = Math.max(1, Math.ceil(filteredPairs.length / ROWS_PER_PAGE));
  const safeMatchedPage = Math.min(matchedPage, matchedTotalPages);
  const visibleMatchedPairs = useMemo(() => {
    const start = (safeMatchedPage - 1) * ROWS_PER_PAGE;
    return filteredPairs.slice(start, start + ROWS_PER_PAGE);
  }, [filteredPairs, safeMatchedPage]);

  const unmatchedTotalPages = Math.max(
    1,
    Math.ceil(batch.unmatchedDocuments.length / ROWS_PER_PAGE)
  );
  const safeUnmatchedPage = Math.min(unmatchedPage, unmatchedTotalPages);
  const visibleUnmatchedDocs = useMemo(() => {
    const start = (safeUnmatchedPage - 1) * ROWS_PER_PAGE;
    return batch.unmatchedDocuments.slice(start, start + ROWS_PER_PAGE);
  }, [batch.unmatchedDocuments, safeUnmatchedPage]);

  const toggleUnmatched = (fileName: string) => {
    setSelectedUnmatched((prev) => {
      if (prev.includes(fileName)) return prev.filter((f) => f !== fileName);
      if (prev.length >= 2) return [prev[1], fileName];
      return [...prev, fileName];
    });
  };

  const handleForceCompare = async () => {
    if (!onForceCompareUnmatched || selectedUnmatched.length !== 2) return;
    await onForceCompareUnmatched(selectedUnmatched[0], selectedUnmatched[1]);
  };

  const handleCopyFilteredTracking = async () => {
    const list = filteredPairs.map((p) => p.trackingNumber).join('\n');
    if (!list) return;
    try {
      await navigator.clipboard.writeText(list);
      setCopiedTracking(true);
      setTimeout(() => setCopiedTracking(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const isRunning = Boolean(
    batchProgress && batchProgress.total > 0 && batchProgress.completed < batchProgress.total && !batchProgress.cancelled
  );

  return (
    <div className="space-y-6">
      {/* Batch Summary Header */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={onUploadMore}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Upload Another Batch</span>
          </button>

          <div className="text-xs font-mono tabular-nums text-slate-500">
            {isRunning && batchProgress
              ? `Auditing ${batchProgress.completed.toLocaleString('en-US')} / ${batchProgress.total.toLocaleString('en-US')} pairs...`
              : batchProgress?.cancelled
                ? `Stopped after ${batchProgress.completed.toLocaleString('en-US')} / ${batchProgress.total.toLocaleString('en-US')} pairs`
                : `Batch completed ${new Date(batch.verifiedAt).toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`}
          </div>
        </div>

        {isRunning && batchProgress && (
          <div className="px-6 py-3.5 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 space-y-1.5 min-w-0">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-[#0F4C81]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  <span>
                    Auditing matched pairs in rolling chunks (
                    {batchProgress.completed.toLocaleString('en-US')} of{' '}
                    {batchProgress.total.toLocaleString('en-US')} completed)
                  </span>
                </span>
                <span className="font-mono tabular-nums text-slate-600">
                  {Math.round((batchProgress.completed / batchProgress.total) * 100)}%
                </span>
              </div>
              <progress
                value={batchProgress.completed}
                max={batchProgress.total}
                aria-label="Batch audit progress"
                className="w-full h-1.5 block rounded-full overflow-hidden appearance-none bg-slate-200 [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:bg-[#0F4C81] [&::-webkit-progress-value]:rounded-full [&::-moz-progress-bar]:bg-[#0F4C81]"
              />
            </div>
            {onCancelBatch && (
              <button
                type="button"
                onClick={onCancelBatch}
                className="h-8 px-3 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Stop Remaining
              </button>
            )}
          </div>
        )}

        <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#0F172A] tracking-tight">
              Tracking-Matched Batch Audit
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Processed{' '}
              <strong className="font-mono tabular-nums">
                {batch.totalFiles.toLocaleString('en-US')}
              </strong>{' '}
              uploaded PDFs, audited{' '}
              <strong className="font-mono tabular-nums">
                {batch.matchedPairs.length.toLocaleString('en-US')}
              </strong>{' '}
              Blue Anchor Line &amp; Carrier BL{' '}
              {batch.matchedPairs.length === 1 ? 'shipment' : 'shipments'} matched by shared
              filename tracking number.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-7 border-t lg:border-t-0 lg:border-l border-slate-200 pt-4 lg:pt-0 lg:pl-8 shrink-0">
            <div>
              <div className="text-xs text-slate-500">Audited Pairs</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A]">
                {batch.matchedPairs.length.toLocaleString('en-US')}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Cleared</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                {clearedCount.toLocaleString('en-US')}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Failed</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  totalFailedExportCount > 0 ? 'text-red-700' : 'text-slate-400'
                }`}
              >
                {totalFailedExportCount.toLocaleString('en-US')}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Review</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  reviewCount > 0 ? 'text-amber-700' : 'text-slate-400'
                }`}
              >
                {reviewCount.toLocaleString('en-US')}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Unmatched</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  batch.unmatchedDocuments.length > 0 ? 'text-amber-700' : 'text-slate-400'
                }`}
              >
                {batch.unmatchedDocuments.length.toLocaleString('en-US')}
              </div>
            </div>
          </div>
        </div>

        {/* Download Tracking Lists Action Bar */}
        <div className="px-6 py-3.5 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-700 mr-1">
              Download Tracking Lists:
            </span>
            <button
              type="button"
              onClick={() => downloadClearedTrackingList(batch, exportFormat)}
              disabled={clearedCount === 0}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Cleared ({clearedCount.toLocaleString('en-US')}) .{exportFormat}
              </span>
            </button>
            <button
              type="button"
              onClick={() => downloadFailedTrackingList(batch, exportFormat)}
              disabled={totalFailedExportCount === 0}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-red-800 bg-white border border-red-300 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Failed ({totalFailedExportCount.toLocaleString('en-US')}) .{exportFormat}
              </span>
            </button>
            <button
              type="button"
              onClick={() => downloadFullBatchReport(batch)}
              disabled={
                batch.matchedPairs.length === 0 &&
                batch.unmatchedDocuments.length === 0 &&
                batch.failedExtractions.length === 0
              }
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Full Audit .csv</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500">Format:</span>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md">
              <button
                type="button"
                onClick={() => setExportFormat('csv')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                  exportFormat === 'csv'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                CSV (Details)
              </button>
              <button
                type="button"
                onClick={() => setExportFormat('txt')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                  exportFormat === 'txt'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                TXT (#s Only)
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Matched Pairs Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-[#0F172A]">
            Matched Shipments ({filteredPairs.length.toLocaleString('en-US')})
          </h3>

          <div className="flex flex-wrap items-center gap-2.5">
            {batch.matchedPairs.length > 5 && (
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setMatchedPage(1);
                  }}
                  placeholder="Filter tracking #, BL, POD..."
                  className="h-8 pl-8 pr-2.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C81] w-52"
                />
              </div>
            )}

            {batch.matchedPairs.length > 0 && (
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(['ALL', 'PASS', 'FAIL', 'WARN'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => {
                      setVerdictFilter(status);
                      setMatchedPage(1);
                    }}
                    className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      verdictFilter === status
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {status === 'ALL'
                      ? 'All'
                      : status === 'PASS'
                        ? 'Cleared'
                        : status === 'FAIL'
                          ? 'Failed'
                          : 'Review'}
                  </button>
                ))}
              </div>
            )}

            {filteredPairs.length > 0 && (
              <button
                type="button"
                onClick={handleCopyFilteredTracking}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedTracking ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span>Copied {filteredPairs.length} #s</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy {verdictFilter === 'ALL' ? '' : `${verdictFilter === 'PASS' ? 'Cleared' : verdictFilter === 'FAIL' ? 'Failed' : 'Review'} `}Tracking #s</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {batch.matchedPairs.length === 0 ? (
          isRunning ? (
            <div className="p-10 text-center space-y-2">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#0F4C81]">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Auditing first batch of matched shipments...</span>
              </div>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Completed pairs will stream into this table automatically and can be downloaded at
                any time.
              </p>
            </div>
          ) : (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                No uploaded PDFs shared a matching 7-digit tracking number in their filenames
              </p>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Check the unmatched documents below. You can select any two unmatched files and
                click Force Compare Selected to audit them manually.
              </p>
            </div>
          )
        ) : filteredPairs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No matched shipments match your current search or verdict filter.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Tracking No.</th>
                    <th className="py-3 px-4">BAL BL</th>
                    <th className="py-3 px-4">Carrier BL</th>
                    <th className="py-3 px-4">POD / Parties</th>
                    <th className="py-3 px-4 text-right">Weight</th>
                    <th className="py-3 px-4 text-right">Volume</th>
                    <th className="py-3 px-4 text-right">Packages</th>
                    <th className="py-3 px-4">Verdict</th>
                    <th className="py-3 px-4 text-right">Audit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {visibleMatchedPairs.map(({ trackingNumber, report }) => {
                    const failItems = report.checks.filter((c) => c.status === 'FAIL');
                    return (
                      <tr
                        key={report.id}
                        onClick={() => onSelectReport(report)}
                        className={`cursor-pointer transition-colors ${
                          report.overallStatus === 'FAIL'
                            ? 'bg-red-50/35 hover:bg-red-50/70'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-[#0F4C81] whitespace-nowrap">
                          {trackingNumber}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-mono tabular-nums font-semibold text-[#0F172A]">
                            {report.balDocument.documentNumber || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                            {report.balDocument.fileName}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-mono tabular-nums font-semibold text-[#0F172A]">
                            {report.carrierDocument.documentNumber || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                            {report.carrierDocument.issuerName || report.carrierDocument.fileName}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="text-[#0F172A]">{report.podName}</div>
                          <div className="text-[11px] text-slate-500">
                            {report.podCountry === 'UAE'
                              ? 'UAE · KN Dubai'
                              : report.podCountry === 'SAUDI_ARABIA'
                                ? 'Saudi · Same Consignee'
                                : 'Other POD'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                          {report.carrierDocument.grossWeightKg !== null
                            ? `${report.carrierDocument.grossWeightKg.toLocaleString('en-US', {
                                maximumFractionDigits: 3,
                              })} kg`
                            : '—'}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                          {report.carrierDocument.volumeCbm !== null
                            ? `${report.carrierDocument.volumeCbm.toLocaleString('en-US', {
                                maximumFractionDigits: 3,
                              })} CBM`
                            : '—'}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                          {report.carrierDocument.packageCount !== null
                            ? report.carrierDocument.packageCount.toLocaleString('en-US')
                            : '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          {report.overallStatus === 'PASS' ? (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Cleared</span>
                            </span>
                          ) : report.overallStatus === 'FAIL' ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-red-700 whitespace-nowrap">
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>
                                  {failItems.length} Discrepanc{failItems.length === 1 ? 'y' : 'ies'}
                                </span>
                              </span>
                              <div className="text-[11px] text-red-700/90 truncate max-w-[200px]">
                                {failItems.map((f) => f.title).join(', ')}
                              </div>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 whitespace-nowrap">
                              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Review</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C81]">
                            <span>Inspect</span>
                            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {matchedTotalPages > 1 && (
              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
                <span className="font-mono tabular-nums">
                  Showing {((safeMatchedPage - 1) * ROWS_PER_PAGE + 1).toLocaleString('en-US')}–
                  {Math.min(safeMatchedPage * ROWS_PER_PAGE, filteredPairs.length).toLocaleString(
                    'en-US'
                  )}{' '}
                  of {filteredPairs.length.toLocaleString('en-US')}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMatchedPage((p) => Math.max(1, p - 1))}
                    disabled={safeMatchedPage <= 1}
                    className="h-7 px-2.5 inline-flex items-center gap-1 bg-white border border-slate-200 rounded text-xs font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Prev</span>
                  </button>
                  <span className="font-mono tabular-nums px-2">
                    Page {safeMatchedPage} / {matchedTotalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMatchedPage((p) => Math.min(matchedTotalPages, p + 1))}
                    disabled={safeMatchedPage >= matchedTotalPages}
                    className="h-7 px-2.5 inline-flex items-center gap-1 bg-white border border-slate-200 rounded text-xs font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Failed Extractions with Retry */}
      {batch.failedExtractions.length > 0 && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-lg p-5 space-y-3 text-xs text-red-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {batch.failedExtractions.length.toLocaleString('en-US')} pair
                {batch.failedExtractions.length === 1 ? '' : 's'} encountered an audit error
              </span>
            </div>
            {onRetryFailedPairs && retryableFailedCount > 0 && !isRunning && (
              <button
                type="button"
                onClick={onRetryFailedPairs}
                disabled={isVerifying}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-red-900 bg-white border border-red-300 hover:bg-red-100 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Retry {retryableFailedCount} Failed Pair{retryableFailedCount === 1 ? '' : 's'}</span>
              </button>
            )}
          </div>
          <ul className="space-y-1 pl-6 list-disc max-h-48 overflow-y-auto">
            {batch.failedExtractions.map((fail, idx) => (
              <li key={`${fail.fileName}-${idx}`}>
                <strong>{fail.fileName}:</strong> {fail.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Unmatched Documents Table */}
      {batch.unmatchedDocuments.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Unmatched Documents ({batch.unmatchedDocuments.length.toLocaleString('en-US')})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                These PDFs did not share a matching 7-digit tracking number with another uploaded
                file. Select any 2 to compare manually.
              </p>
            </div>

            {onForceCompareUnmatched && batch.unmatchedDocuments.length >= 2 && (
              <button
                type="button"
                onClick={handleForceCompare}
                disabled={isVerifying || selectedUnmatched.length !== 2}
                className="h-9 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isVerifying ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Comparing...</span>
                  </>
                ) : (
                  <span>Force Compare Selected ({selectedUnmatched.length}/2)</span>
                )}
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  {onForceCompareUnmatched && batch.unmatchedDocuments.length >= 2 && (
                    <th className="py-3 px-4 w-10">Pick</th>
                  )}
                  <th className="py-3 px-4">File Name</th>
                  <th className="py-3 px-4">Detected Tracking No.</th>
                  <th className="py-3 px-4">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {visibleUnmatchedDocs.map((doc) => {
                  const checked = selectedUnmatched.includes(doc.fileName);
                  return (
                    <tr
                      key={doc.fileName}
                      className={checked ? 'bg-[#0F4C81]/[0.05]' : 'hover:bg-slate-50'}
                    >
                      {onForceCompareUnmatched && batch.unmatchedDocuments.length >= 2 && (
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => toggleUnmatched(doc.fileName)}
                            aria-label={`Select ${doc.fileName}`}
                            className="text-slate-400 hover:text-[#0F4C81] cursor-pointer"
                          >
                            {checked ? (
                              <CheckSquare className="w-4 h-4 text-[#0F4C81]" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                      )}
                      <td className="py-3 px-4 font-medium text-[#0F172A]">{doc.fileName}</td>
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#0F172A]">
                        {doc.trackingNumber || 'None found'}
                      </td>
                      <td className="py-3 px-4 text-amber-800">{doc.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {unmatchedTotalPages > 1 && (
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
              <span className="font-mono tabular-nums">
                Showing {((safeUnmatchedPage - 1) * ROWS_PER_PAGE + 1).toLocaleString('en-US')}–
                {Math.min(
                  safeUnmatchedPage * ROWS_PER_PAGE,
                  batch.unmatchedDocuments.length
                ).toLocaleString('en-US')}{' '}
                of {batch.unmatchedDocuments.length.toLocaleString('en-US')}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setUnmatchedPage((p) => Math.max(1, p - 1))}
                  disabled={safeUnmatchedPage <= 1}
                  className="h-7 px-2.5 inline-flex items-center gap-1 bg-white border border-slate-200 rounded text-xs font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Prev</span>
                </button>
                <span className="font-mono tabular-nums px-2">
                  Page {safeUnmatchedPage} / {unmatchedTotalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setUnmatchedPage((p) => Math.min(unmatchedTotalPages, p + 1))}
                  disabled={safeUnmatchedPage >= unmatchedTotalPages}
                  className="h-7 px-2.5 inline-flex items-center gap-1 bg-white border border-slate-200 rounded text-xs font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
