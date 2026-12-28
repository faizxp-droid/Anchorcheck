import {
  AlertCircle,
  Anchor,
  BookCheck,
  Database,
  History,
  Menu,
  Upload,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { AuditHistoryView } from './components/AuditHistoryView';
import { BatchResultsView, type BatchProgressState } from './components/BatchResultsView';
import { ComplianceRulesView } from './components/ComplianceRulesView';
import { KnShipmentLookupView } from './components/KnShipmentLookupView';
import { ManualUploadView } from './components/ManualUploadView';
import { VerificationReportView } from './components/VerificationReportView';
import {
  base64ToBlobUrl,
  clearAuditHistory,
  fileToBase64,
  loadAuditHistory,
  saveAuditReport,
  saveAuditReportsBatch,
} from './lib/storage';
import { matchFilesByTrackingNumber, type MatchedFilenamePair } from './lib/trackingMatch';
import type { BatchVerificationResult, VerificationReport } from './types/bl';

type WorkspaceSection = 'upload' | 'kn' | 'history' | 'rules';

export default function App() {
  const [section, setSection] = useState<WorkspaceSection>('upload');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [history, setHistory] = useState<VerificationReport[]>(() => loadAuditHistory());
  const [activeReport, setActiveReport] = useState<VerificationReport | null>(null);
  const [activeBatch, setActiveBatch] = useState<BatchVerificationResult | null>(null);
  const [batchProgress, setBatchProgress] = useState<BatchProgressState | null>(null);
  const batchFilesRef = useRef<Map<string, { file: File; blobUrl?: string }>>(new Map());
  const failedBatchPairsRef = useRef<Array<MatchedFilenamePair<{ filename: string; file: File }>>>(
    []
  );
  const [retryableFailedCount, setRetryableFailedCount] = useState(0);
  const batchAbortRef = useRef<AbortController | null>(null);
  const batchRunIdRef = useRef(0);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const recordAndOpenReport = (report: VerificationReport) => {
    const nextHistory = saveAuditReport(report);
    setHistory(nextHistory);
    setActiveReport(report);
  };

  const handleVerifyUpload = async (fileA: File, fileB: File) => {
    setIsVerifying(true);
    setVerifyError(null);
    try {
      const [base64A, base64B] = await Promise.all([fileToBase64(fileA), fileToBase64(fileB)]);
      const urlA = URL.createObjectURL(fileA);
      const urlB = URL.createObjectURL(fileB);

      const res = await fetch('/api/verify/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileA: { filename: fileA.name, base64: base64A },
          fileB: { filename: fileB.name, base64: base64B },
        }),
      });

      const data = (await res.json()) as { report?: VerificationReport; error?: string };
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'Failed to verify uploaded PDFs.');
      }

      const balIsA = data.report.balDocument.fileName === fileA.name;
      const enrichedReport: VerificationReport = {
        ...data.report,
        fileUrls: {
          balUrl: balIsA ? urlA : urlB,
          carrierUrl: balIsA ? urlB : urlA,
        },
      };

      recordAndOpenReport(enrichedReport);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Upload verification failed.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCancelBatch = () => {
    batchAbortRef.current?.abort();
    setBatchProgress((prev) => (prev ? { ...prev, cancelled: true } : null));
    setIsVerifying(false);
  };

  const getLazyBatchBlobUrl = (fileName: string): string | undefined => {
    const entry = batchFilesRef.current.get(fileName);
    if (!entry) return undefined;
    if (!entry.blobUrl) {
      entry.blobUrl = URL.createObjectURL(entry.file);
    }
    return entry.blobUrl;
  };

  const handleSelectBatchReport = (report: VerificationReport) => {
    const balUrl = report.fileUrls?.balUrl || getLazyBatchBlobUrl(report.balDocument.fileName);
    const carrierUrl =
      report.fileUrls?.carrierUrl || getLazyBatchBlobUrl(report.carrierDocument.fileName);
    setActiveReport({
      ...report,
      fileUrls: {
        balUrl,
        carrierUrl,
      },
    });
  };

  const auditPairWithRetry = async (
    pair: MatchedFilenamePair<{ filename: string; file: File }>,
    signal: AbortSignal
  ): Promise<VerificationReport> => {
    const [base64A, base64B] = await Promise.all([
      fileToBase64(pair.fileA.file),
      fileToBase64(pair.fileB.file),
    ]);

    const maxAttempts = 3;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (signal.aborted) {
        throw new Error('Cancelled');
      }

      try {
        const res = await fetch('/api/verify/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            fileA: { filename: pair.fileA.filename, base64: base64A },
            fileB: { filename: pair.fileB.filename, base64: base64B },
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          report?: VerificationReport;
          error?: string;
        };

        if (res.ok && data.report) {
          return data.report;
        }

        const retryableStatus = res.status === 429 || res.status >= 500;
        lastError = new Error(data.error || `Audit failed (HTTP ${res.status}).`);
        if (!retryableStatus || attempt === maxAttempts - 1) {
          throw lastError;
        }
      } catch (err) {
        if (signal.aborted) throw err;
        lastError = err instanceof Error ? err : new Error('Network error auditing pair.');
        if (attempt === maxAttempts - 1) {
          throw lastError;
        }
      }

      const backoffMs = attempt === 0 ? 1500 : 4000;
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }

    throw lastError || new Error('Failed to audit matched document pair.');
  };

  const runBatchPairQueue = async (
    batchId: string,
    pairsToRun: Array<MatchedFilenamePair<{ filename: string; file: File }>>,
    runId: number,
    abortController: AbortController
  ) => {
    setIsVerifying(true);
    setBatchProgress({ completed: 0, total: pairsToRun.length, cancelled: false });

    let cursor = 0;
    let completed = 0;
    const CONCURRENCY = 6;
    const newlySucceeded: VerificationReport[] = [];
    const nextFailedPairs: Array<MatchedFilenamePair<{ filename: string; file: File }>> = [];

    const worker = async () => {
      while (cursor < pairsToRun.length && !abortController.signal.aborted) {
        const pair = pairsToRun[cursor++];
        try {
          const report = await auditPairWithRetry(pair, abortController.signal);
          if (batchRunIdRef.current !== runId) return;

          newlySucceeded.push(report);

          setActiveBatch((prev) => {
            if (!prev || prev.batchId !== batchId) return prev;
            return {
              ...prev,
              verifiedAt: new Date().toISOString(),
              matchedPairs: [...prev.matchedPairs, { trackingNumber: pair.trackingNumber, report }],
            };
          });
        } catch (err) {
          if (abortController.signal.aborted || batchRunIdRef.current !== runId) return;
          nextFailedPairs.push(pair);
          const message =
            err instanceof Error ? err.message : 'Unable to audit matched document pair.';
          setActiveBatch((prev) => {
            if (!prev || prev.batchId !== batchId) return prev;
            return {
              ...prev,
              failedExtractions: [
                ...prev.failedExtractions,
                {
                  fileName: `${pair.fileA.filename} + ${pair.fileB.filename} (Tracking #${pair.trackingNumber})`,
                  error: message,
                },
              ],
            };
          });
        } finally {
          if (!abortController.signal.aborted && batchRunIdRef.current === runId) {
            completed++;
            setBatchProgress({
              completed,
              total: pairsToRun.length,
              cancelled: false,
            });
          }
        }
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, pairsToRun.length) }, () => worker())
      );
    } finally {
      if (batchRunIdRef.current === runId) {
        failedBatchPairsRef.current = nextFailedPairs;
        setRetryableFailedCount(nextFailedPairs.length);
        if (newlySucceeded.length > 0) {
          const updatedHistory = saveAuditReportsBatch(newlySucceeded);
          setHistory(updatedHistory);
        }
        setIsVerifying(false);
        if (!abortController.signal.aborted) {
          setBatchProgress(null);
        }
      }
    }
  };

  const handleVerifyBatch = async (files: File[]) => {
    // Cancel any previous in-flight batch and revoke old blob URLs
    batchAbortRef.current?.abort();
    for (const entry of batchFilesRef.current.values()) {
      if (entry.blobUrl) URL.revokeObjectURL(entry.blobUrl);
    }

    const runId = ++batchRunIdRef.current;
    const abortController = new AbortController();
    batchAbortRef.current = abortController;
    failedBatchPairsRef.current = [];
    setRetryableFailedCount(0);

    setVerifyError(null);

    const nextMap = new Map<string, { file: File; blobUrl?: string }>();
    for (const file of files) {
      nextMap.set(file.name, { file });
    }
    batchFilesRef.current = nextMap;

    const { pairs, unmatched } = matchFilesByTrackingNumber(
      files.map((file) => ({ filename: file.name, file }))
    );

    const initialBatch: BatchVerificationResult = {
      batchId: crypto.randomUUID(),
      verifiedAt: new Date().toISOString(),
      totalFiles: files.length,
      matchedPairs: [],
      unmatchedDocuments: unmatched.map((u) => ({
        fileName: u.file.filename,
        trackingNumber: u.trackingNumber,
        reason: u.reason,
      })),
      failedExtractions: [],
    };

    setActiveBatch(initialBatch);
    setActiveReport(null);

    if (pairs.length === 0) {
      setBatchProgress(null);
      setIsVerifying(false);
      return;
    }

    await runBatchPairQueue(initialBatch.batchId, pairs, runId, abortController);
  };

  const handleRetryFailedPairs = async () => {
    if (!activeBatch || failedBatchPairsRef.current.length === 0) return;
    const pairsToRetry = [...failedBatchPairsRef.current];
    failedBatchPairsRef.current = [];
    setRetryableFailedCount(0);

    batchAbortRef.current?.abort();
    const runId = ++batchRunIdRef.current;
    const abortController = new AbortController();
    batchAbortRef.current = abortController;

    setActiveBatch((prev) => (prev ? { ...prev, failedExtractions: [] } : prev));
    await runBatchPairQueue(activeBatch.batchId, pairsToRetry, runId, abortController);
  };

  const handleForceCompareUnmatched = async (fileNameA: string, fileNameB: string) => {
    const entryA = batchFilesRef.current.get(fileNameA);
    const entryB = batchFilesRef.current.get(fileNameB);
    if (!entryA || !entryB) {
      setVerifyError('Original files are no longer in memory. Please re-upload them.');
      return;
    }
    await handleVerifyUpload(entryA.file, entryB.file);
  };

  const handleVerifySample = async () => {
    setIsVerifying(true);
    setVerifyError(null);
    try {
      const res = await fetch('/api/verify/sample', { method: 'POST' });
      const data = (await res.json()) as { report?: VerificationReport; error?: string };
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'Failed to verify attached sample PDFs.');
      }
      recordAndOpenReport(data.report);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Sample verification failed.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleVerifyKnPair = async (
    docA: { id: string; filename: string },
    docB: { id: string; filename: string }
  ) => {
    setIsVerifying(true);
    setVerifyError(null);
    try {
      const res = await fetch('/api/kn/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docA, docB }),
      });

      const data = (await res.json()) as {
        report?: VerificationReport;
        pdfPreviews?: { balBase64?: string; carrierBase64?: string };
        error?: string;
      };

      if (!res.ok || !data.report) {
        throw new Error(data.error || 'Failed to verify documents from KN API.');
      }

      const enrichedReport: VerificationReport = {
        ...data.report,
        fileUrls: {
          balUrl: data.pdfPreviews?.balBase64
            ? base64ToBlobUrl(data.pdfPreviews.balBase64)
            : undefined,
          carrierUrl: data.pdfPreviews?.carrierBase64
            ? base64ToBlobUrl(data.pdfPreviews.carrierBase64)
            : undefined,
        },
      };

      recordAndOpenReport(enrichedReport);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'KN document verification failed.');
    } finally {
      setIsVerifying(false);
    }
  };

  const navItems: Array<{
    id: WorkspaceSection;
    label: string;
    icon: typeof Upload;
    meta?: string;
  }> = [
    { id: 'upload', label: 'Upload & Sample', icon: Upload },
    { id: 'kn', label: 'KN Shipments', icon: Database },
    {
      id: 'history',
      label: 'Audit History',
      icon: History,
      meta: history.length > 0 ? String(history.length) : undefined,
    },
    { id: 'rules', label: 'Compliance Rules', icon: BookCheck },
  ];

  const sectionLabel = activeReport
    ? `Audit Report · ${activeReport.carrierDocument.documentNumber || activeReport.balDocument.documentNumber || 'BL Pair'}`
    : activeBatch
      ? `Batch Audit · ${activeBatch.matchedPairs.length} Matched Pair${activeBatch.matchedPairs.length === 1 ? '' : 's'}`
      : navItems.find((n) => n.id === section)?.label || 'Workspace';

  const navigateTo = (target: WorkspaceSection) => {
    batchAbortRef.current?.abort();
    setBatchProgress(null);
    setIsVerifying(false);
    setActiveReport(null);
    setActiveBatch(null);
    setVerifyError(null);
    setSection(target);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 min-h-screen sticky top-0 h-screen">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
          <Anchor className="w-5 h-5 text-[#0F4C81] shrink-0" aria-hidden="true" />
          <span className="text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap">
            AnchorCheck
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = !activeReport && section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full h-10 px-3 rounded-md flex items-center justify-between text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0F4C81]/[0.08] text-[#0F4C81]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#0F172A]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.meta && (
                  <span className="text-xs font-mono tabular-nums text-slate-500">{item.meta}</span>
                )}
              </button>
            );
          })}
        </nav>

      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[80vw] bg-white h-full flex flex-col border-r border-slate-200">
            <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Anchor className="w-5 h-5 text-[#0F4C81]" aria-hidden="true" />
                <span className="text-base font-bold text-[#0F172A]">AnchorCheck</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = !activeReport && section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full h-11 px-3 rounded-md flex items-center justify-between text-sm font-medium cursor-pointer ${
                      active
                        ? 'bg-[#0F4C81]/[0.08] text-[#0F4C81]'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.meta && (
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {item.meta}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Contextual Workspace Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">AnchorCheck</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-[#0F172A] truncate">{sectionLabel}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeReport ? (
              <button
                type="button"
                onClick={() => navigateTo('upload')}
                className="h-9 px-4 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Verify Another Pair
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigateTo(section === 'upload' ? 'kn' : 'upload')}
                className="h-9 px-4 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {section === 'upload' ? 'KN Shipments' : 'Upload PDFs / ZIP'}
              </button>
            )}
          </div>
        </header>

        {/* Main Content Canvas */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1320px] w-full mx-auto space-y-6">

          {verifyError && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-2.5 text-sm text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{verifyError}</span>
              </div>
              <button
                type="button"
                onClick={() => setVerifyError(null)}
                className="text-xs font-semibold text-red-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeReport ? (
            <VerificationReportView
              report={activeReport}
              backLabel={activeBatch ? 'Back to Batch Results' : 'Back to Workspace'}
              onBack={() => setActiveReport(null)}
            />
          ) : activeBatch ? (
            <BatchResultsView
              batch={activeBatch}
              batchProgress={batchProgress}
              retryableFailedCount={retryableFailedCount}
              onCancelBatch={handleCancelBatch}
              onRetryFailedPairs={handleRetryFailedPairs}
              onSelectReport={handleSelectBatchReport}
              onForceCompareUnmatched={handleForceCompareUnmatched}
              onUploadMore={() => {
                batchAbortRef.current?.abort();
                setBatchProgress(null);
                setIsVerifying(false);
                setActiveBatch(null);
                setSection('upload');
              }}
              isVerifying={isVerifying}
            />
          ) : section === 'kn' ? (
            <KnShipmentLookupView
              onVerifyKnPair={handleVerifyKnPair}
              isVerifying={isVerifying}
            />
          ) : section === 'upload' ? (
            <ManualUploadView
              onVerifyBatch={handleVerifyBatch}
              onVerifySample={handleVerifySample}
              isVerifying={isVerifying}
            />
          ) : section === 'history' ? (
            <AuditHistoryView
              history={history}
              onSelectReport={(report) => setActiveReport(report)}
              onClearHistory={() => {
                clearAuditHistory();
                setHistory([]);
              }}
              onGoToUpload={() => navigateTo('upload')}
            />
          ) : (
            <ComplianceRulesView />
          )}
        </main>
      </div>
    </div>
  );
}
