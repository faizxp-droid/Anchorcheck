import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Info,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { CheckStatus, VerificationReport } from '../types/bl';

interface VerificationReportViewProps {
  report: VerificationReport;
  onBack: () => void;
  backLabel?: string;
}

type ReportTab = 'audit' | 'fields' | 'pdfs' | 'email';

function StatusLabel({ status }: { status: CheckStatus }) {
  if (status === 'PASS') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Passed</span>
      </span>
    );
  }
  if (status === 'FAIL') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
        <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Failed</span>
      </span>
    );
  }
  if (status === 'WARN') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Review</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-800 whitespace-nowrap">
      <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>Info</span>
    </span>
  );
}

function formatPodRuleLabel(country: VerificationReport['podCountry']): string {
  if (country === 'UAE') return 'UAE POD Rule · Carrier Consignee must be KN Dubai';
  if (country === 'SAUDI_ARABIA')
    return 'Saudi Arabia POD Rule · Same Consignee on BAL & Carrier SWB';
  return 'Standard POD · Outside UAE / Saudi Arabia';
}

export function VerificationReportView({
  report,
  onBack,
  backLabel = 'Back to Workspace',
}: VerificationReportViewProps) {
  const [activeTab, setActiveTab] = useState<ReportTab>('audit');
  const [copied, setCopied] = useState(false);

  const { balDocument: bal, carrierDocument: carrier } = report;

  const passedCount = report.checks.filter((c) => c.status === 'PASS').length;
  const failedCount = report.checks.filter((c) => c.status === 'FAIL').length;
  const warnCount = report.checks.filter((c) => c.status === 'WARN').length;

  const handleCopyDraft = async () => {
    try {
      await navigator.clipboard.writeText(report.discrepancyEmailDraft);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const hasPdfPreviews = Boolean(report.fileUrls?.balUrl || report.fileUrls?.carrierUrl);

  const comparisonRows: Array<{ label: string; balVal: string; carrierVal: string; mono?: boolean }> =
    [
      {
        label: 'Document Number',
        balVal: bal.documentNumber || '—',
        carrierVal: carrier.documentNumber || '—',
        mono: true,
      },
      {
        label: 'Source File',
        balVal: bal.fileName,
        carrierVal: carrier.fileName,
        mono: true,
      },
      {
        label: 'Issuer / Line',
        balVal: bal.issuerName || 'Blue Anchor Line',
        carrierVal: carrier.issuerName || '—',
      },
      {
        label: 'Release Type',
        balVal: `${bal.releaseType.replace(/_/g, ' ')}${bal.releaseEvidence ? ` — ${bal.releaseEvidence}` : ''}`,
        carrierVal: `${carrier.releaseType.replace(/_/g, ' ')}${carrier.releaseEvidence ? ` — ${carrier.releaseEvidence}` : ''}`,
      },
      {
        label: 'Shipper',
        balVal: bal.shipper || '—',
        carrierVal: carrier.shipper || '—',
      },
      {
        label: 'Consignee',
        balVal: bal.consignee || '—',
        carrierVal: carrier.consignee || '—',
      },
      {
        label: 'Notify Party',
        balVal: bal.notifyParty || '—',
        carrierVal: carrier.notifyParty || '—',
      },
      {
        label: 'Delivery Agent',
        balVal: bal.deliveryAgent || '—',
        carrierVal: carrier.deliveryAgent || '—',
      },
      {
        label: 'Vessel / Voyage',
        balVal: bal.vesselVoyage || '—',
        carrierVal: carrier.vesselVoyage || '—',
        mono: true,
      },
      {
        label: 'Port of Loading (POL)',
        balVal: bal.portOfLoading || '—',
        carrierVal: carrier.portOfLoading || '—',
      },
      {
        label: 'Port of Transshipment',
        balVal: bal.portOfTransshipment || 'None stated',
        carrierVal: carrier.portOfTransshipment || 'None stated',
      },
      {
        label: 'Port of Discharge (POD)',
        balVal: bal.portOfDischarge || '—',
        carrierVal: carrier.portOfDischarge || '—',
      },
      {
        label: 'Gross Weight',
        balVal:
          bal.grossWeightKg !== null
            ? `${bal.grossWeightKg.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg (raw: ${bal.grossWeightRaw})`
            : bal.grossWeightRaw || '—',
        carrierVal:
          carrier.grossWeightKg !== null
            ? `${carrier.grossWeightKg.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg (raw: ${carrier.grossWeightRaw})`
            : carrier.grossWeightRaw || '—',
        mono: true,
      },
      {
        label: 'Net Weight',
        balVal:
          bal.netWeightKg !== null
            ? `${bal.netWeightKg.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} kg`
            : bal.netWeightRaw || '—',
        carrierVal:
          carrier.netWeightKg !== null
            ? `${carrier.netWeightKg.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} kg`
            : carrier.netWeightRaw || '—',
        mono: true,
      },
      {
        label: 'Volume / Measurement',
        balVal:
          bal.volumeCbm !== null
            ? `${bal.volumeCbm.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} CBM (raw: ${bal.volumeRaw})`
            : bal.volumeRaw || '—',
        carrierVal:
          carrier.volumeCbm !== null
            ? `${carrier.volumeCbm.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} CBM (raw: ${carrier.volumeRaw})`
            : carrier.volumeRaw || '—',
        mono: true,
      },
      {
        label: 'Containers & Seals',
        balVal:
          bal.containers.length > 0
            ? bal.containers
                .map(
                  (c) =>
                    `${c.containerNumber}${c.sizeType ? ` (${c.sizeType})` : ''} — Seals: ${c.sealNumbers.join(', ') || 'None'}`
                )
                .join('\n')
            : '—',
        carrierVal:
          carrier.containers.length > 0
            ? carrier.containers
                .map(
                  (c) =>
                    `${c.containerNumber}${c.sizeType ? ` (${c.sizeType})` : ''} — Seals: ${c.sealNumbers.join(', ') || 'None'}`
                )
                .join('\n')
            : '—',
        mono: true,
      },
      {
        label: 'Package Count',
        balVal:
          bal.packageCount !== null
            ? `${bal.packageCount.toLocaleString('en-US')}${bal.packageUnit ? ` ${bal.packageUnit}` : ''}`
            : '—',
        carrierVal:
          carrier.packageCount !== null
            ? `${carrier.packageCount.toLocaleString('en-US')}${carrier.packageUnit ? ` ${carrier.packageUnit}` : ''}`
            : '—',
        mono: true,
      },
      {
        label: 'Freight Terms & Issue Date',
        balVal: [bal.freightTerms, bal.issuePlaceDate].filter(Boolean).join(' · ') || '—',
        carrierVal: [carrier.freightTerms, carrier.issuePlaceDate].filter(Boolean).join(' · ') || '—',
      },
    ];

  return (
    <div className="space-y-6">
      {/* Top Navigation & Verdict Banner */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{backLabel}</span>
          </button>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              {new Date(report.verifiedAt).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Source:{' '}
              {report.source === 'kn_api'
                ? 'KN Document Retrieval API'
                : report.source === 'sample'
                  ? 'Attached Sample Pair'
                  : 'PDF / ZIP Upload'}
            </span>
          </div>
        </div>

        {/* Verdict Summary Row */}
        <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              {report.overallStatus === 'PASS' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" aria-hidden="true" />
              ) : report.overallStatus === 'FAIL' ? (
                <XCircle className="w-5 h-5 text-red-700 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" aria-hidden="true" />
              )}
              <h2 className="text-lg font-bold text-[#0F172A] tracking-tight">
                {report.summaryHeadline}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>
                POD: <strong className="font-semibold text-[#0F172A]">{report.podName}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300">
                /
              </span>
              <span>{formatPodRuleLabel(report.podCountry)}</span>
            </div>
          </div>

          {/* Numeric Audit Tally */}
          <div className="flex items-center gap-8 border-t lg:border-t-0 lg:border-l border-slate-200 pt-4 lg:pt-0 lg:pl-8 shrink-0">
            <div>
              <div className="text-xs text-slate-500">Passed</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                {passedCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Failed</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  failedCount > 0 ? 'text-red-700' : 'text-slate-400'
                }`}
              >
                {failedCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Review</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  warnCount > 0 ? 'text-amber-700' : 'text-slate-400'
                }`}
              >
                {warnCount}
              </div>
            </div>
          </div>
        </div>

        {/* Shipment Reference Strip */}
        <div className="px-6 py-3.5 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-500">Blue Anchor Line BL</div>
            <div className="font-mono tabular-nums font-semibold text-[#0F172A] mt-0.5 truncate">
              {bal.documentNumber || 'N/A'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Carrier BL ({carrier.issuerName || 'Carrier'})</div>
            <div className="font-mono tabular-nums font-semibold text-[#0F172A] mt-0.5 truncate">
              {carrier.documentNumber || 'N/A'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Vessel &amp; Voyage</div>
            <div className="font-mono tabular-nums font-semibold text-[#0F172A] mt-0.5 truncate">
              {carrier.vesselVoyage || bal.vesselVoyage || 'N/A'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Container(s)</div>
            <div className="font-mono tabular-nums font-semibold text-[#0F172A] mt-0.5 truncate">
              {(carrier.containers.length > 0 ? carrier.containers : bal.containers)
                .map((c) => c.containerNumber)
                .join(', ') || 'N/A'}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Report Tabs */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'audit'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            6-Point Compliance Audit
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('fields')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'fields'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Side-by-Side Fields
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pdfs')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'pdfs'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Source PDFs
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('email')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'email'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Email Summary
          </button>
        </div>

        <button
          type="button"
          onClick={handleCopyDraft}
          className="h-9 px-3.5 inline-flex items-center gap-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              <span>Copied Summary</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy Audit Report</span>
            </>
          )}
        </button>
      </div>

      {/* Tab 1: 6-Point Compliance Audit Table */}
      {activeTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5 w-48">Compliance Rule</th>
                  <th className="py-3 px-5">Blue Anchor Line BL</th>
                  <th className="py-3 px-5">Carrier BL</th>
                  <th className="py-3 px-5 w-28">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {report.checks.map((check) => {
                  const isNumericCheck =
                    check.id === 'gross_weight' ||
                    check.id === 'volume' ||
                    check.id === 'containers';

                  return (
                    <tr
                      key={check.id}
                      className={
                        check.status === 'FAIL'
                          ? 'bg-red-50/40'
                          : check.status === 'WARN'
                            ? 'bg-amber-50/35'
                            : 'bg-white'
                      }
                    >
                      <td className="py-4 px-5 align-top">
                        <div className="font-semibold text-[#0F172A] text-sm">{check.title}</div>
                        <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                          {check.ruleSummary}
                        </p>
                      </td>
                      <td className="py-4 px-5 align-top">
                        <div
                          className={`text-xs text-[#0F172A] whitespace-pre-line leading-relaxed ${
                            isNumericCheck ? 'font-mono tabular-nums' : ''
                          }`}
                        >
                          {check.balValue}
                        </div>
                      </td>
                      <td className="py-4 px-5 align-top">
                        <div
                          className={`text-xs text-[#0F172A] whitespace-pre-line leading-relaxed ${
                            isNumericCheck ? 'font-mono tabular-nums' : ''
                          }`}
                        >
                          {check.carrierValue}
                        </div>
                      </td>
                      <td className="py-4 px-5 align-top">
                        <StatusLabel status={check.status} />
                        <p className="text-xs text-slate-600 mt-2 leading-relaxed max-w-xs">
                          {check.explanation}
                        </p>
                        {check.details.length > 0 && (
                          <ul className="mt-2 space-y-1 text-xs text-slate-500">
                            {check.details.map((d, i) => (
                              <li key={i} className="leading-relaxed">
                                • {d}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Full Side-by-Side Fields */}
      {activeTab === 'fields' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5 w-52">Field</th>
                  <th className="py-3 px-5">Blue Anchor Line BL</th>
                  <th className="py-3 px-5">Carrier BL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {comparisonRows.map((row) => (
                  <tr key={row.label} className="hover:bg-slate-50/70">
                    <td className="py-3 px-5 font-semibold text-slate-700 align-top">
                      {row.label}
                    </td>
                    <td
                      className={`py-3 px-5 text-[#0F172A] whitespace-pre-line align-top leading-relaxed ${
                        row.mono ? 'font-mono tabular-nums' : ''
                      }`}
                    >
                      {row.balVal}
                    </td>
                    <td
                      className={`py-3 px-5 text-[#0F172A] whitespace-pre-line align-top leading-relaxed ${
                        row.mono ? 'font-mono tabular-nums' : ''
                      }`}
                    >
                      {row.carrierVal}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Source PDF Previews */}
      {activeTab === 'pdfs' && (
        <div className="space-y-4">
          {!hasPdfPreviews ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                Source PDF preview is only available for the current session or sample pair
              </p>
              <p className="text-xs text-slate-500">
                Re-verify the email or upload the PDF files again to inspect them side by side.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F172A] truncate">
                    Blue Anchor Line BL — {bal.fileName}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                    {bal.documentNumber}
                  </span>
                </div>
                {report.fileUrls?.balUrl ? (
                  <iframe
                    src={report.fileUrls.balUrl}
                    title={`Blue Anchor Line BL ${bal.documentNumber}`}
                    className="w-full h-[680px] bg-slate-100"
                  />
                ) : (
                  <div className="h-64 flex items-center justify-center text-xs text-slate-500">
                    PDF preview unavailable
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F172A] truncate">
                    Carrier BL — {carrier.fileName}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                    {carrier.documentNumber}
                  </span>
                </div>
                {report.fileUrls?.carrierUrl ? (
                  <iframe
                    src={report.fileUrls.carrierUrl}
                    title={`Carrier BL ${carrier.documentNumber}`}
                    className="w-full h-[680px] bg-slate-100"
                  />
                ) : (
                  <div className="h-64 flex items-center justify-center text-xs text-slate-500">
                    PDF preview unavailable
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Discrepancy / Clearance Email Summary */}
      {activeTab === 'email' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Ready-to-Send Audit Summary
              </h3>
              <p className="text-xs text-slate-500">
                Copy this plain-text summary into your reply to origin office or carrier desk.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyDraft}
              className="h-9 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy to Clipboard</span>
                </>
              )}
            </button>
          </div>
          <pre className="p-6 text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed bg-slate-50/40 overflow-x-auto">
            {report.discrepancyEmailDraft}
          </pre>
        </div>
      )}
    </div>
  );
}
