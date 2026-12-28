import {
  AlertCircle,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Loader2,
  Search,
  Square,
} from 'lucide-react';
import { Fragment, useState } from 'react';
import type { KnDocumentsResponse, KnShipmentDocument } from '../types/bl';

interface KnShipmentLookupViewProps {
  onVerifyKnPair: (
    docA: { id: string; filename: string },
    docB: { id: string; filename: string }
  ) => Promise<void>;
  isVerifying: boolean;
}

function formatBytes(raw: string): string {
  const bytes = Number(raw);
  if (!Number.isFinite(bytes) || bytes <= 0) return raw || '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatIsoDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function deriveFilename(doc: KnShipmentDocument): string {
  const metaName =
    typeof doc.metadata?.fileName === 'string'
      ? doc.metadata.fileName
      : typeof doc.metadata?.filename === 'string'
        ? doc.metadata.filename
        : null;
  if (metaName) return metaName;
  const typePrefix = doc.normalizedType || 'DOC';
  const ext = (doc.documentExtension || 'pdf').replace(/^\./, '');
  return `${typePrefix}_${doc.id}.${ext}`;
}

export function KnShipmentLookupView({
  onVerifyKnPair,
  isVerifying,
}: KnShipmentLookupViewProps) {
  const [trackingNumber, setTrackingNumber] = useState('');
  const [docCodes, setDocCodes] = useState('');
  const [limit, setLimit] = useState('300');
  const [includeAllChildBookings, setIncludeAllChildBookings] = useState(false);
  const [includeCoverBooking, setIncludeCoverBooking] = useState(false);
  const [includeMasterBookings, setIncludeMasterBookings] = useState(false);
  const [includeSubBookings, setIncludeSubBookings] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [result, setResult] = useState<KnDocumentsResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);

  const fetchDocuments = async (cursor?: string | null) => {
    const trimmed = trackingNumber.trim();
    if (!trimmed) {
      setError('Enter a shipment tracking number to retrieve documents.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setErrorCode(null);

    try {
      const params = new URLSearchParams();
      params.set('trackingNumber', trimmed);
      if (docCodes.trim()) params.set('docCodes', docCodes.trim());
      if (limit) params.set('limit', limit);
      if (includeAllChildBookings) params.set('includeAllChildBookings', 'true');
      if (includeCoverBooking) params.set('includeCoverBooking', 'true');
      if (includeMasterBookings) params.set('includeMasterBookings', 'true');
      if (includeSubBookings) params.set('includeSubBookings', 'true');
      if (cursor) params.set('cursor', cursor);

      const res = await fetch(`/api/kn/documents?${params.toString()}`);
      const data = (await res.json()) as KnDocumentsResponse & { error?: string; code?: string };

      if (!res.ok) {
        if (data.code) setErrorCode(data.code);
        throw new Error(data.error || `Request failed (${res.status}).`);
      }

      setResult(data);
      const pdfDocs = (data.documents || []).filter(
        (d) => (d.documentExtension || '').toLowerCase() === 'pdf'
      );
      setSelectedIds(pdfDocs.slice(0, 2).map((d) => d.id));
      setExpandedDocId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to retrieve shipment documents.');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleSelect = (docId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(docId)) return prev.filter((id) => id !== docId);
      if (prev.length >= 2) return [prev[1], docId];
      return [...prev, docId];
    });
  };

  const handleRunVerify = async () => {
    if (!result || selectedIds.length !== 2) return;
    const docA = result.documents.find((d) => d.id === selectedIds[0]);
    const docB = result.documents.find((d) => d.id === selectedIds[1]);
    if (!docA || !docB) return;

    await onVerifyKnPair(
      { id: docA.id, filename: deriveFilename(docA) },
      { id: docB.id, filename: deriveFilename(docB) }
    );
  };

  const firstRelations = result?.documents?.[0]?.shipmentRelations;

  return (
    <div className="space-y-6">
      {/* Query Builder Card */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          fetchDocuments(null);
        }}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">
              Kuehne + Nagel Document Retrieval
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Retrieve archived Blue Anchor Line and Carrier documents by shipment tracking number
              via KN Document Retrieval v1.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTrackingNumber('1077974916')}
            className="text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            Fill sample #1077974916
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5 space-y-1.5">
            <label
              htmlFor="kn-tracking-number"
              className="block text-xs font-semibold text-slate-700"
            >
              Tracking Number <span className="text-red-700">*</span>
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="kn-tracking-number"
                type="text"
                required
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="e.g. 100987654 or 1077974916"
                className="w-full h-10 pl-9 pr-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C81] focus:bg-white transition-colors"
              />
            </div>
          </div>

          <div className="md:col-span-4 space-y-1.5">
            <label htmlFor="kn-doc-codes" className="block text-xs font-semibold text-slate-700">
              Document Codes (optional)
            </label>
            <input
              id="kn-doc-codes"
              type="text"
              value={docCodes}
              onChange={(e) => setDocCodes(e.target.value)}
              placeholder="e.g. 380|913 (blank = all)"
              className="w-full h-10 px-3 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C81] focus:bg-white transition-colors"
            />
          </div>

          <div className="md:col-span-3 space-y-1.5">
            <label htmlFor="kn-limit" className="block text-xs font-semibold text-slate-700">
              Page Limit (1–300)
            </label>
            <select
              id="kn-limit"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C81] focus:bg-white transition-colors"
            >
              <option value="50">50 documents</option>
              <option value="100">100 documents</option>
              <option value="300">300 documents (max)</option>
            </select>
          </div>
        </div>

        {/* Booking Scope Toggles */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 pt-1 border-t border-slate-100">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeMasterBookings}
              onChange={(e) => setIncludeMasterBookings(e.target.checked)}
              className="rounded border-slate-300 text-[#0F4C81] focus:ring-[#0F4C81]"
            />
            <span>Include master bookings</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeCoverBooking}
              onChange={(e) => setIncludeCoverBooking(e.target.checked)}
              className="rounded border-slate-300 text-[#0F4C81] focus:ring-[#0F4C81]"
            />
            <span>Include cover booking</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSubBookings}
              onChange={(e) => setIncludeSubBookings(e.target.checked)}
              className="rounded border-slate-300 text-[#0F4C81] focus:ring-[#0F4C81]"
            />
            <span>Include sub bookings</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeAllChildBookings}
              onChange={(e) => setIncludeAllChildBookings(e.target.checked)}
              className="rounded border-slate-300 text-[#0F4C81] focus:ring-[#0F4C81]"
            />
            <span>Include all child bookings</span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-200">
          <span className="text-xs text-slate-500">
            Requests include fresh UUID4 correlation &amp; request headers and server-side DAS token.
          </span>
          <button
            type="submit"
            disabled={isLoading || !trackingNumber.trim()}
            className="h-10 px-5 inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Retrieving Documents...</span>
              </>
            ) : (
              <span>Retrieve Documents</span>
            )}
          </button>
        </div>
      </form>

      {/* Error / Setup Guidance Banner */}
      {error && (
        <div
          role="alert"
          className={`border rounded-lg p-5 space-y-2 ${
            errorCode === 'MISSING_KN_API_KEY' || errorCode === 'KN_NETWORK_UNREACHABLE'
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold">{error}</p>
              {errorCode === 'MISSING_KN_API_KEY' && (
                <p className="text-xs leading-relaxed opacity-90">
                  Open <strong>Settings &gt; Secrets</strong> in AI Studio, add a secret named{' '}
                  <code className="font-mono font-semibold">KN_DAS_API_KEY</code> with your DAS
                  token, and retry the search.
                </p>
              )}
              {errorCode === 'KN_NETWORK_UNREACHABLE' && (
                <p className="text-xs leading-relaxed opacity-90">
                  Could not connect to <code className="font-mono">internal.api.kuehne-nagel.com</code>.
                  Check your network/VPN connectivity or firewall rules and try again.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Results Table */}
      {result && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-3 text-sm font-semibold text-[#0F172A]">
                <span>Shipment Documents</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-mono tabular-nums text-xs text-slate-500 font-normal">
                  {result.documents.length} item{result.documents.length === 1 ? '' : 's'} returned
                </span>
              </div>
              {firstRelations && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                  <span>Requested: {firstRelations.requestedShipment}</span>
                  {firstRelations.coverShipment && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Cover: {firstRelations.coverShipment}</span>
                    </>
                  )}
                  {firstRelations.masterShipments && firstRelations.masterShipments.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Masters: {firstRelations.masterShipments.join(', ')}</span>
                    </>
                  )}
                  {firstRelations.subShipments && firstRelations.subShipments.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Subs: {firstRelations.subShipments.join(', ')}</span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs font-mono tabular-nums text-slate-600">
                {selectedIds.length} / 2 selected
              </span>
              <button
                type="button"
                onClick={handleRunVerify}
                disabled={isVerifying || selectedIds.length !== 2}
                className="h-9 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isVerifying ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Downloading &amp; Auditing...</span>
                  </>
                ) : (
                  <span>Run BL Compliance Audit</span>
                )}
              </button>
            </div>
          </div>

          {result.documents.length === 0 ? (
            <div className="p-10 text-center space-y-1">
              <p className="text-sm font-semibold text-slate-700">
                No documents archived for this shipment
              </p>
              <p className="text-xs text-slate-500">
                Try enabling master, cover, or child bookings, or clearing the document code filter.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 w-10">Pick</th>
                    <th className="py-3 px-4">Document ID</th>
                    <th className="py-3 px-4">Type / Unit</th>
                    <th className="py-3 px-4">Format &amp; Size</th>
                    <th className="py-3 px-4">Archived</th>
                    <th className="py-3 px-4">Retention</th>
                    <th className="py-3 px-4 text-right">Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {result.documents.map((doc) => {
                    const checked = selectedIds.includes(doc.id);
                    const expanded = expandedDocId === doc.id;
                    const metaEntries = Object.entries(doc.metadata || {});
                    return (
                      <Fragment key={doc.id}>
                        <tr
                          className={checked ? 'bg-[#0F4C81]/[0.05]' : 'hover:bg-slate-50'}
                        >
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => toggleSelect(doc.id)}
                              aria-label={`Select document ${doc.id}`}
                              className="text-slate-400 hover:text-[#0F4C81] cursor-pointer"
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-[#0F4C81]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums font-medium text-[#0F172A]">
                            {doc.id}
                          </td>
                          <td className="py-3 px-4 text-slate-700">
                            <span className="font-semibold text-[#0F172A]">
                              {doc.normalizedType || 'Unspecified'}
                            </span>
                            {doc.documentBusinessUnit && (
                              <>
                                <span aria-hidden="true" className="mx-1.5 text-slate-300">
                                  ·
                                </span>
                                <span className="font-mono text-slate-500">
                                  {doc.documentBusinessUnit}
                                </span>
                              </>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                            {(doc.documentExtension || 'pdf').toUpperCase()} ·{' '}
                            {formatBytes(doc.documentSizeInBytes)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {formatIsoDate(doc.archiveTime)}
                          </td>
                          <td className="py-3 px-4 text-slate-600">{doc.retentionPeriod || '—'}</td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setExpandedDocId(expanded ? null : doc.id)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap cursor-pointer"
                            >
                              <span>{metaEntries.length} fields</span>
                              {expanded ? (
                                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={7} className="px-6 py-4">
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                                {metaEntries.length === 0 ? (
                                  <span className="text-slate-500">No metadata fields returned.</span>
                                ) : (
                                  metaEntries.map(([key, value]) => (
                                    <div key={key} className="min-w-0">
                                      <div className="text-slate-500 font-medium">{key}</div>
                                      <div className="font-mono text-[#0F172A] break-all">
                                        {typeof value === 'string'
                                          ? value
                                          : JSON.stringify(value)}
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Cursor Pagination */}
          {(result.prevCursor || result.nextCursor) && (
            <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={!result.prevCursor || isLoading}
                onClick={() => fetchDocuments(result.prevCursor)}
                className="h-8 px-3 inline-flex items-center gap-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={!result.nextCursor || isLoading}
                onClick={() => fetchDocuments(result.nextCursor)}
                className="h-8 px-3 inline-flex items-center gap-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
