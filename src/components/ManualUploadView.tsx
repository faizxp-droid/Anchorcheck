import {
  ChevronLeft,
  ChevronRight,
  FileArchive,
  FileText,
  FolderOpen,
  Loader2,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  extractPrimaryTrackingNumber,
  matchFilesByTrackingNumber,
} from '../lib/trackingMatch';
import {
  extractPdfsFromZip,
  isZipFile,
  type ZipExtractionProgress,
} from '../lib/zipExtract';

interface ManualUploadViewProps {
  onVerifyBatch: (files: File[]) => Promise<void>;
  onVerifySample: () => Promise<void>;
  isVerifying: boolean;
}

const PAGE_SIZE = 50;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// Recursively read files from dropped folders via FileSystemEntry API
interface MinimalEntry {
  isFile: boolean;
  isDirectory: boolean;
  file?: (cb: (f: File) => void, err?: () => void) => void;
  createReader?: () => { readEntries: (cb: (entries: MinimalEntry[]) => void, err?: () => void) => void };
}

async function readEntryFiles(entry: MinimalEntry): Promise<File[]> {
  if (entry.isFile && entry.file) {
    return new Promise((resolve) => {
      entry.file!(
        (f) => resolve([f]),
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const allEntries: MinimalEntry[] = [];
    await new Promise<void>((resolve) => {
      const readBatch = () => {
        reader.readEntries(
          (batch) => {
            if (batch.length === 0) {
              resolve();
            } else {
              allEntries.push(...batch);
              readBatch();
            }
          },
          () => resolve()
        );
      };
      readBatch();
    });
    const nested = await Promise.all(allEntries.map((child) => readEntryFiles(child)));
    return nested.flat();
  }
  return [];
}

export function ManualUploadView({
  onVerifyBatch,
  onVerifySample,
  isVerifying,
}: ManualUploadViewProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isReadingDrop, setIsReadingDrop] = useState(false);
  const [zipProgress, setZipProgress] = useState<ZipExtractionProgress | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'PAIRED' | 'UNMATCHED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, []);

  const matchPreview = useMemo(() => {
    const items = files.map((file, index) => ({ filename: file.name, file, index }));
    const { pairs, unmatched } = matchFilesByTrackingNumber(items);
    const pairedIndices = new Set<number>();
    for (const p of pairs) {
      pairedIndices.add(p.fileA.index);
      pairedIndices.add(p.fileB.index);
    }
    const trackingByIndex = files.map((f) => extractPrimaryTrackingNumber(f.name));
    return {
      pairCount: pairs.length,
      unmatchedCount: unmatched.length,
      pairedIndices,
      trackingByIndex,
    };
  }, [files]);

  const filteredIndexedFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const result: Array<{ file: File; idx: number; tracking: string | null; isPaired: boolean }> =
      [];
    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      const tracking = matchPreview.trackingByIndex[idx];
      const isPaired = matchPreview.pairedIndices.has(idx);

      if (queueFilter === 'PAIRED' && !isPaired) continue;
      if (queueFilter === 'UNMATCHED' && isPaired) continue;
      if (
        q &&
        !file.name.toLowerCase().includes(q) &&
        !(tracking && tracking.toLowerCase().includes(q))
      ) {
        continue;
      }

      result.push({ file, idx, tracking, isPaired });
    }
    return result;
  }, [files, matchPreview, queueFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredIndexedFiles.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleFiles = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredIndexedFiles.slice(start, start + PAGE_SIZE);
  }, [filteredIndexedFiles, safePage]);

  const addPdfFiles = async (incoming: FileList | File[]) => {
    setLocalError(null);
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const validPdfs: File[] = [];
    const zipFiles: File[] = [];
    let skippedNonPdf = 0;

    for (const file of list) {
      if (isZipFile(file)) {
        zipFiles.push(file);
        continue;
      }
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        skippedNonPdf++;
        continue;
      }
      validPdfs.push(file);
    }

    const zipErrors: string[] = [];

    if (zipFiles.length > 0) {
      for (const zipFile of zipFiles) {
        try {
          setZipProgress({ zipName: zipFile.name, extracted: 0, total: 0 });
          const extracted = await extractPdfsFromZip(zipFile, (progress) => {
            setZipProgress(progress);
          });
          if (extracted.pdfFiles.length === 0) {
            zipErrors.push(`No PDF files were found inside ${zipFile.name}.`);
          } else {
            validPdfs.push(...extracted.pdfFiles);
          }
          skippedNonPdf += extracted.skippedNonPdf;
        } catch {
          zipErrors.push(
            `Could not unpack ${zipFile.name}. Ensure it is a valid, unencrypted .zip archive.`
          );
        }
      }
      setZipProgress(null);
    }

    const notices: string[] = [...zipErrors];
    if (skippedNonPdf > 0) {
      notices.push(
        `${skippedNonPdf.toLocaleString('en-US')} non-PDF file${skippedNonPdf === 1 ? ' was' : 's were'} skipped. Only .pdf Bills of Lading are queued.`
      );
    }
    if (notices.length > 0) {
      setLocalError(notices.join(' '));
    }

    if (validPdfs.length === 0) return;

    setFiles((prev) => {
      const existingKeys = new Set(prev.map((f) => `${f.name}::${f.size}`));
      const deduped: File[] = [];
      for (const f of validPdfs) {
        const key = `${f.name}::${f.size}`;
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          deduped.push(f);
        }
      }
      return [...prev, ...deduped];
    });
    setPage(1);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);

    const items = e.dataTransfer.items;
    if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === 'function') {
      const entries: MinimalEntry[] = [];
      for (let i = 0; i < items.length; i++) {
        const entry = items[i].webkitGetAsEntry() as unknown as MinimalEntry | null;
        if (entry) entries.push(entry);
      }
      if (entries.some((entry) => entry.isDirectory)) {
        setIsReadingDrop(true);
        try {
          const nested = await Promise.all(entries.map((entry) => readEntryFiles(entry)));
          await addPdfFiles(nested.flat());
        } finally {
          setIsReadingDrop(false);
        }
        return;
      }
    }

    if (e.dataTransfer.files?.length) {
      await addPdfFiles(e.dataTransfer.files);
    }
  };

  const removeFileAt = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setLocalError(null);
  };

  const handleSubmit = async () => {
    if (files.length < 2) {
      setLocalError(
        'Add at least 2 PDF files sharing the same 7-digit tracking number in their filenames.'
      );
      return;
    }
    setLocalError(null);
    await onVerifyBatch(files);
  };

  const totalBytes = useMemo(() => files.reduce((sum, f) => sum + f.size, 0), [files]);

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Attached Real Sample Pair Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <h2 className="text-sm font-semibold text-[#0F172A]">
            Test with Attached Sample BL Pair (MSC &amp; Blue Anchor Line)
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            Run a live extraction and compliance audit on the two real PDFs attached to this
            workspace: Blue Anchor Line SWB{' '}
            <span className="font-mono tabular-nums text-slate-800">1077974916</span> and MSC
            Carrier SWB{' '}
            <span className="font-mono tabular-nums text-slate-800">MEDUALA86858</span> (Container{' '}
            <span className="font-mono tabular-nums text-slate-800">TXGU8593739</span> · POD: Jebel
            Ali, UAE).
          </p>
        </div>

        <button
          type="button"
          onClick={onVerifySample}
          disabled={isVerifying}
          className="h-10 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          {isVerifying ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Auditing...</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Verify Attached Sample Pair</span>
            </>
          )}
        </button>
      </div>

      {/* Bulk Multi-Document Upload Panel */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#0F172A]">
              Bulk PDF / ZIP Upload &amp; Tracking Number Matching
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
              Upload a <strong className="text-slate-700">.zip archive</strong>, drop a folder, or
              select thousands of Blue Anchor Line &amp; Carrier BL PDFs (e.g. 1,600+ files at
              once). Files are unpacked locally, paired by their shared{' '}
              <strong className="text-slate-700">7-digit tracking number</strong> in the filename,
              and audited in rolling chunks with exportable Cleared and Failed tracking number
              lists.
            </p>
          </div>
          {files.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => zipInputRef.current?.click()}
                disabled={isVerifying || Boolean(zipProgress)}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C81] border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add ZIP</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isVerifying || Boolean(zipProgress)}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C81] border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add PDFs</span>
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                disabled={isVerifying || Boolean(zipProgress)}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C81] border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Folder</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFiles([]);
                  setSearchQuery('');
                  setQueueFilter('ALL');
                  setPage(1);
                  setLocalError(null);
                }}
                disabled={isVerifying || Boolean(zipProgress)}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-700 border border-slate-200 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>
          )}
        </div>

        {localError && (
          <div
            role="alert"
            className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md"
          >
            {localError}
          </div>
        )}

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`border border-dashed rounded-lg transition-colors ${
            isDragging
              ? 'border-[#0F4C81] bg-[#0F4C81]/[0.05]'
              : 'border-slate-300 bg-slate-50/50'
          }`}
        >
          {isReadingDrop || zipProgress ? (
            <div className="py-12 px-6 flex flex-col items-center justify-center text-center space-y-2.5">
              <Loader2 className="w-5 h-5 animate-spin text-[#0F4C81]" aria-hidden="true" />
              <p className="text-xs font-semibold text-[#0F172A]">
                {zipProgress
                  ? zipProgress.total > 0
                    ? `Unpacking ${zipProgress.zipName} (${zipProgress.extracted.toLocaleString('en-US')} / ${zipProgress.total.toLocaleString('en-US')} PDFs)...`
                    : `Reading ZIP archive ${zipProgress.zipName}...`
                  : 'Scanning dropped folder for PDF Bills of Lading...'}
              </p>
              {zipProgress && zipProgress.total > 0 && (
                <progress
                  value={zipProgress.extracted}
                  max={zipProgress.total}
                  aria-label="ZIP extraction progress"
                  className="w-64 h-1.5 block rounded-full overflow-hidden appearance-none bg-slate-200 [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:bg-[#0F4C81] [&::-webkit-progress-value]:rounded-full [&::-moz-progress-bar]:bg-[#0F4C81]"
                />
              )}
            </div>
          ) : files.length === 0 ? (
            <div className="py-12 px-6 flex flex-col items-center justify-center text-center space-y-4">
              <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500">
                <Upload className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#0F172A]">
                  Drop a .zip archive, folder, or PDF files here
                </p>
                <p className="text-xs text-slate-500">
                  Supports large batches (1,600+ PDFs) matched automatically by 7-digit filename
                  tracking number
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => zipInputRef.current?.click()}
                  className="h-9 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors cursor-pointer"
                >
                  <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Upload ZIP Archive</span>
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="h-9 px-4 inline-flex items-center gap-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Select Folder</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-4 inline-flex items-center gap-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Select PDFs</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 bg-white rounded-lg overflow-hidden">
              {/* Queue Summary & Filter Bar */}
              <div className="px-4 py-3 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="font-semibold text-[#0F172A] font-mono tabular-nums">
                    {files.length.toLocaleString('en-US')} PDFs
                  </span>
                  <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                    {matchPreview.pairCount.toLocaleString('en-US')} Matched Pairs
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      matchPreview.unmatchedCount > 0
                        ? 'text-amber-700 font-semibold'
                        : 'text-slate-500'
                    }`}
                  >
                    {matchPreview.unmatchedCount.toLocaleString('en-US')} Unmatched
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {formatFileSize(totalBytes)}
                  </span>
                </div>

                {files.length > 10 && (
                  <div className="flex flex-wrap items-center gap-2">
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
                          setPage(1);
                        }}
                        placeholder="Search file or tracking #..."
                        className="h-8 pl-8 pr-2.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C81] w-48"
                      />
                    </div>
                    <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md">
                      {(['ALL', 'PAIRED', 'UNMATCHED'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            setQueueFilter(mode);
                            setPage(1);
                          }}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                            queueFilter === mode
                              ? 'bg-white text-[#0F172A] shadow-xs'
                              : 'text-slate-600 hover:text-[#0F172A]'
                          }`}
                        >
                          {mode === 'ALL' ? 'All' : mode === 'PAIRED' ? 'Paired' : 'Unmatched'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Paginated File List (smooth even at 1,600+ PDFs) */}
              <div className="divide-y divide-slate-200 max-h-[360px] overflow-y-auto">
                {visibleFiles.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No queued files match your current filter.
                  </div>
                ) : (
                  visibleFiles.map(({ file, idx, tracking, isPaired }) => (
                    <div
                      key={`${file.name}-${file.size}-${idx}`}
                      className="px-4 py-2 flex items-center justify-between gap-4 hover:bg-slate-50/70"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xs font-mono tabular-nums text-slate-400 w-9 shrink-0">
                          {idx + 1}
                        </span>
                        <FileText className="w-4 h-4 text-[#0F4C81] shrink-0" aria-hidden="true" />
                        <span className="text-xs font-medium text-[#0F172A] truncate">
                          {file.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <span
                          className={`text-xs font-mono tabular-nums ${
                            isPaired
                              ? 'font-semibold text-emerald-700'
                              : tracking
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }`}
                        >
                          {tracking
                            ? isPaired
                              ? `#${tracking} · Paired`
                              : `#${tracking} · Unmatched`
                            : 'No 7-digit #'}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500 w-16 text-right">
                          {formatFileSize(file.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeFileAt(idx)}
                          disabled={isVerifying}
                          aria-label={`Remove ${file.name}`}
                          className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer disabled:opacity-40"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Pagination Footer */}
              {totalPages > 1 && (
                <div className="px-4 py-2.5 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
                  <span className="font-mono tabular-nums">
                    Showing {((safePage - 1) * PAGE_SIZE + 1).toLocaleString('en-US')}–
                    {Math.min(safePage * PAGE_SIZE, filteredIndexedFiles.length).toLocaleString(
                      'en-US'
                    )}{' '}
                    of {filteredIndexedFiles.length.toLocaleString('en-US')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={safePage <= 1}
                      className="h-7 px-2.5 inline-flex items-center gap-1 bg-white border border-slate-200 rounded text-xs font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Prev</span>
                    </button>
                    <span className="font-mono tabular-nums px-2">
                      Page {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={safePage >= totalPages}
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

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="application/pdf,.pdf,application/zip,.zip"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void addPdfFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
          <input
            ref={zipInputRef}
            type="file"
            multiple
            accept="application/zip,application/x-zip-compressed,.zip"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void addPdfFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void addPdfFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
        </div>

        <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <span className="text-xs text-slate-500">
            {files.length < 2
              ? `Upload a .zip archive, folder, or at least 2 PDF files (${files.length} added).`
              : `${matchPreview.pairCount.toLocaleString('en-US')} matched ${matchPreview.pairCount === 1 ? 'pair' : 'pairs'} detected by filename tracking number${matchPreview.unmatchedCount > 0 ? ` · ${matchPreview.unmatchedCount.toLocaleString('en-US')} unmatched` : ''}.`}
          </span>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isVerifying || Boolean(zipProgress) || files.length < 2}
            className="h-10 px-5 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isVerifying ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>
                  Auditing {matchPreview.pairCount.toLocaleString('en-US')} Matched Pairs...
                </span>
              </>
            ) : (
              <span>
                Match &amp; Audit{' '}
                {matchPreview.pairCount > 0
                  ? `${matchPreview.pairCount.toLocaleString('en-US')} Pairs`
                  : 'Batch'}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
