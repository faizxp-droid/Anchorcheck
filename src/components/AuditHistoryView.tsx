import {
  AlertTriangle,
  CheckCircle2,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { VerificationReport } from '../types/bl';

interface AuditHistoryViewProps {
  history: VerificationReport[];
  onSelectReport: (report: VerificationReport) => void;
  onClearHistory: () => void;
  onGoToUpload: () => void;
}

export function AuditHistoryView({
  history,
  onSelectReport,
  onClearHistory,
  onGoToUpload,
}: AuditHistoryViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PASS' | 'FAIL' | 'WARN'>('ALL');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = history.filter((item) => {
    if (statusFilter !== 'ALL' && item.overallStatus !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const containers = item.carrierDocument.containers
      .map((c) => c.containerNumber)
      .join(' ')
      .toLowerCase();
    return (
      item.balDocument.documentNumber.toLowerCase().includes(q) ||
      item.carrierDocument.documentNumber.toLowerCase().includes(q) ||
      item.podName.toLowerCase().includes(q) ||
      containers.includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by BL number, container, or POD..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C81] focus:bg-white transition-colors"
          />
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(['ALL', 'PASS', 'FAIL', 'WARN'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === status
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {status === 'ALL'
                  ? 'All'
                  : status === 'PASS'
                    ? 'Passed'
                    : status === 'FAIL'
                      ? 'Failed'
                      : 'Review'}
              </button>
            ))}
          </div>

          {history.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-700 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear History</span>
            </button>
          )}

          {confirmClear && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-red-700 font-medium">Delete all saved audits?</span>
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
                className="h-8 px-3 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="h-8 px-3 text-xs font-medium text-slate-600 border border-slate-200 rounded-md cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {history.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">No audits recorded yet</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Verified Blue Anchor Line and Carrier BL pairs appear here so your operations team can
              reopen compliance details and copy discrepancy reports anytime.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={onGoToUpload}
                className="h-9 px-4 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors cursor-pointer"
              >
                Verify First BL Pair
              </button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm font-semibold text-slate-700">No audits match your filter</p>
            <p className="text-xs text-slate-500">Try adjusting the search text or verdict filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Verified</th>
                  <th className="py-3 px-4">BAL BL No.</th>
                  <th className="py-3 px-4">Carrier BL No.</th>
                  <th className="py-3 px-4">POD / Rule</th>
                  <th className="py-3 px-4">Container(s)</th>
                  <th className="py-3 px-4 text-right">Gross Weight</th>
                  <th className="py-3 px-4 text-right">Volume</th>
                  <th className="py-3 px-4">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => onSelectReport(item)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(item.verifiedAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#0F172A]">
                      {item.balDocument.documentNumber || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#0F172A]">
                      {item.carrierDocument.documentNumber || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <div>{item.podName}</div>
                      <div className="text-[11px] text-slate-500">
                        {item.podCountry === 'UAE'
                          ? 'UAE · KN Dubai'
                          : item.podCountry === 'SAUDI_ARABIA'
                            ? 'Saudi · Same Consignee'
                            : 'Other POD'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                      {(item.carrierDocument.containers.length > 0
                        ? item.carrierDocument.containers
                        : item.balDocument.containers
                      )
                        .map((c) => c.containerNumber)
                        .join(', ') || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {item.carrierDocument.grossWeightKg !== null
                        ? `${item.carrierDocument.grossWeightKg.toLocaleString('en-US', {
                            minimumFractionDigits: 3,
                            maximumFractionDigits: 3,
                          })} kg`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {item.carrierDocument.volumeCbm !== null
                        ? `${item.carrierDocument.volumeCbm.toLocaleString('en-US', {
                            minimumFractionDigits: 3,
                            maximumFractionDigits: 3,
                          })} CBM`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {item.overallStatus === 'PASS' ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Cleared</span>
                        </span>
                      ) : item.overallStatus === 'FAIL' ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-red-700">
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Discrepancy</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Review</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
