import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import type {
  BatchMatchedPair,
  BatchVerificationResult,
  CheckStatus,
  ComplianceCheckItem,
  ContainerRecord,
  ExtractedBlDocument,
  FailedBatchExtraction,
  PodCountry,
  ReleaseType,
  UnmatchedBlDocument,
  VerificationReport,
} from '../src/types/bl.ts';
import { matchFilesByTrackingNumber } from '../src/lib/trackingMatch.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface GeminiExtractionPayload {
  balDocumentIndex: number;
  carrierDocumentIndex: number;
  balDocument: Omit<ExtractedBlDocument, 'role' | 'fileName'>;
  carrierDocument: Omit<ExtractedBlDocument, 'role' | 'fileName'>;
  semanticAssessment: {
    carrierConsigneeIsKnDubai: boolean;
    carrierConsigneeKnDubaiReason: string;
    consigneesAreSameEntity: boolean;
    consigneeComparisonReason: string;
    carrierIsSwbOrTelex: boolean;
    carrierReleaseReason: string;
  };
}

const containerSchema = {
  type: 'object',
  properties: {
    containerNumber: { type: 'string' },
    sizeType: { type: 'string' },
    sealNumbers: { type: 'array', items: { type: 'string' } },
  },
  required: ['containerNumber', 'sizeType', 'sealNumbers'],
};

const documentSchema = {
  type: 'object',
  properties: {
    documentNumber: { type: 'string' },
    issuerName: { type: 'string' },
    releaseType: {
      type: 'string',
      enum: ['SEA_WAYBILL', 'TELEX_RELEASE', 'ORIGINAL_BL', 'DRAFT', 'UNKNOWN'],
    },
    releaseEvidence: { type: 'string' },
    shipper: { type: 'string' },
    consignee: { type: 'string' },
    notifyParty: { type: 'string' },
    deliveryAgent: { type: 'string' },
    vesselVoyage: { type: 'string' },
    portOfLoading: { type: 'string' },
    portOfTransshipment: { type: 'string' },
    portOfDischarge: { type: 'string' },
    podCountry: { type: 'string', enum: ['UAE', 'SAUDI_ARABIA', 'OTHER'] },
    placeOfDelivery: { type: 'string' },
    containers: { type: 'array', items: containerSchema },
    grossWeightRaw: { type: 'string' },
    grossWeightKg: { type: 'number' },
    netWeightRaw: { type: 'string' },
    netWeightKg: { type: 'number' },
    volumeRaw: { type: 'string' },
    volumeCbm: { type: 'number' },
    packageCount: { type: 'number' },
    packageUnit: { type: 'string' },
    palletCount: { type: 'number' },
    commodityDescription: { type: 'string' },
    hsCodes: { type: 'array', items: { type: 'string' } },
    orderRefs: { type: 'array', items: { type: 'string' } },
    loadRefs: { type: 'array', items: { type: 'string' } },
    freightTerms: { type: 'string' },
    issuePlaceDate: { type: 'string' },
  },
  required: [
    'documentNumber',
    'issuerName',
    'releaseType',
    'releaseEvidence',
    'shipper',
    'consignee',
    'notifyParty',
    'deliveryAgent',
    'vesselVoyage',
    'portOfLoading',
    'portOfTransshipment',
    'portOfDischarge',
    'podCountry',
    'placeOfDelivery',
    'containers',
    'grossWeightRaw',
    'grossWeightKg',
    'netWeightRaw',
    'netWeightKg',
    'volumeRaw',
    'volumeCbm',
    'packageCount',
    'packageUnit',
    'palletCount',
    'commodityDescription',
    'hsCodes',
    'orderRefs',
    'loadRefs',
    'freightTerms',
    'issuePlaceDate',
  ],
};

const responseSchema = {
  type: 'object',
  properties: {
    balDocumentIndex: {
      type: 'integer',
      description: '0 if Document A is the Blue Anchor Line BL, 1 if Document B is the Blue Anchor Line BL.',
    },
    carrierDocumentIndex: {
      type: 'integer',
      description: '0 if Document A is the Carrier BL, 1 if Document B is the Carrier BL.',
    },
    balDocument: documentSchema,
    carrierDocument: documentSchema,
    semanticAssessment: {
      type: 'object',
      properties: {
        carrierConsigneeIsKnDubai: { type: 'boolean' },
        carrierConsigneeKnDubaiReason: { type: 'string' },
        consigneesAreSameEntity: { type: 'boolean' },
        consigneeComparisonReason: { type: 'string' },
        carrierIsSwbOrTelex: { type: 'boolean' },
        carrierReleaseReason: { type: 'string' },
      },
      required: [
        'carrierConsigneeIsKnDubai',
        'carrierConsigneeKnDubaiReason',
        'consigneesAreSameEntity',
        'consigneeComparisonReason',
        'carrierIsSwbOrTelex',
        'carrierReleaseReason',
      ],
    },
  },
  required: [
    'balDocumentIndex',
    'carrierDocumentIndex',
    'balDocument',
    'carrierDocument',
    'semanticAssessment',
  ],
};

const SYSTEM_INSTRUCTION = `You are a senior ocean freight documentation compliance auditor specializing in Kuehne + Nagel / Blue Anchor Line (NVOCC House BL) vs. Ocean Carrier Master BL verification.

Carefully inspect BOTH attached PDF documents (Document A = index 0, Document B = index 1):
1. Identify which document is the Blue Anchor Line BL (Transpac Container System Pte. Ltd. d/b/a Blue Anchor Line / Kuehne + Nagel NVOCC) and which is the Ocean Carrier BL (e.g., MSC, Maersk, Hapag-Lloyd, CMA CGM, COSCO, ONE, Evergreen, Yang Ming, ZIM, etc.).
2. Extract all fields accurately from Page 1 (and any rider pages if present). Ignore generic terms & conditions boilerplate on back pages except when checking whether the document is a Sea Waybill vs. Original Bill of Lading.
3. NUMERIC NORMALIZATION (CRITICAL):
   - European documents frequently use a comma as the decimal separator (e.g., "5221,170" means 5221.170 kg, and "54,568" means 54.568 cbm).
   - International/US documents use a comma as thousands separator and dot as decimal (e.g., "5,221.170 kgs." means 5221.170 kg, and "54.568 cu. m." means 54.568 cbm).
   - Preserve the exact printed text in grossWeightRaw / volumeRaw / netWeightRaw, and convert grossWeightKg, netWeightKg, and volumeCbm to accurate decimal numbers in kg and CBM respectively. Use -1 if truly absent on the document.
4. PORT OF DISCHARGE (POD) vs. PORT OF TRANSSHIPMENT (CRITICAL):
   - Do NOT confuse "Port of Transshipment" (e.g. King Abdullah City) with "Port of Discharge" (e.g. Jebel Ali).
   - Determine podCountry strictly from Port of Discharge (POD):
     - "UAE" for Jebel Ali, Dubai, Abu Dhabi, Khalifa Port, Mina Zayed, Sharjah, Port Rashid, Khor Fakkan, Fujairah, Ajman, or any port in United Arab Emirates.
     - "SAUDI_ARABIA" for Jeddah, Dammam, King Abdulaziz Port, King Abdullah Port / City (only if it is the POD, NOT transshipment), Jubail, Yanbu, Riyadh Dry Port, Jizan, or any port in Saudi Arabia / KSA.
     - "OTHER" for all other countries.
5. BL TYPE / RELEASE TYPE ON CARRIER BL:
   - "SEA_WAYBILL": Document explicitly states Sea Waybill / Waybill / Non-Negotiable Waybill / Express Release / "not a document of title" / delivery without surrender of original.
   - "TELEX_RELEASE": Document explicitly states Telex Release, Surrendered, Surrender BL, Express B/L Release.
   - "ORIGINAL_BL": Document is an Original Bill of Lading (e.g. Negotiable Bill of Lading, "ORIGINAL", "3/3 Originals", "No. of Original B(s)/L: 3", "surrender of an original Bill of Lading duly endorsed").
   - "DRAFT": Clearly watermarked or labeled Draft / Non-final proof.
   - Quote the exact printed phrases in releaseEvidence.
6. PARTIES / CONSIGNEE CHECKS:
   - carrierConsigneeIsKnDubai: true if the Carrier BL Consignee is Kuehne + Nagel in Dubai / UAE (e.g. "Kuehne + Nagel L.L.C., Dubai Logistics City, DWC, Dubai, UAE" or "KN Dubai").
   - consigneesAreSameEntity: true if the BAL BL Consignee and Carrier BL Consignee name the same company/entity (ignoring minor punctuation, line breaks, or L.L.C./LLC formatting differences).
7. PACKAGE COUNT EXTRACTION (CRITICAL):
   - Extract packageCount as the total cargo package / piece / case / carton / bag / drum / unit count (e.g., "2987 CASE(S)" -> packageCount: 2987, packageUnit: "CASE(S)").
   - If the "Number of Packages" column lists container count (e.g., "1 40' HC") while the cargo block states "CONTAINER SAID TO CONTAIN 2987 CASE(S)", ALWAYS extract the inner cargo package count (2987) so BAL BL and Carrier BL compare on the same basis.
   - Use -1 for packageCount or palletCount if not stated.
   - Focus strictly on parties, container & seal numbers, gross weight, volume, package count, and BL release type (cargo descriptions, HS codes, and order/load references are NOT audited).`;

const UAE_PORT_KEYWORDS = [
  'jebel ali',
  'dubai',
  'abu dhabi',
  'khalifa',
  'mina zayed',
  'sharjah',
  'khor fakkan',
  'port rashid',
  'fujairah',
  'ajman',
  'umm al quwain',
  'united arab emirates',
  'u.a.e',
  'uae',
  'aejea',
  'aedxb',
  'aeauh',
];

const SAUDI_PORT_KEYWORDS = [
  'jeddah',
  'dammam',
  'king abdulaziz',
  'king abdullah',
  'jubail',
  'yanbu',
  'riyadh',
  'jizan',
  'gizan',
  'ras tanura',
  'saudi arabia',
  'saudi',
  'ksa',
  'sajed',
  'sadmm',
  'sakac',
];

function detectPodCountry(pod: string, fallback: PodCountry): PodCountry {
  const lower = (pod || '').toLowerCase();
  if (UAE_PORT_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'UAE';
  }
  if (SAUDI_PORT_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'SAUDI_ARABIA';
  }
  return fallback || 'OTHER';
}

function normalizeNullableNumber(val: unknown): number | null {
  if (typeof val !== 'number' || Number.isNaN(val) || val < 0) return null;
  return val;
}

function normalizeContainerId(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normalizeSealTokens(seals: string[]): string[] {
  const tokens: string[] = [];
  for (const s of seals || []) {
    const parts = s
      .toUpperCase()
      .split(/[\s,;/]+/)
      .map((p) => p.replace(/[^A-Z0-9-]/g, '').trim())
      .filter((p) => p.length > 0 && p !== 'SEAL' && p !== 'NUMBER' && p !== 'NO');
    tokens.push(...parts);
  }
  return Array.from(new Set(tokens)).sort();
}

function checkKnDubaiHeuristic(consignee: string): boolean {
  const lower = (consignee || '').toLowerCase();
  const hasKn =
    lower.includes('kuehne') ||
    lower.includes('nagel') ||
    /\bkn\b/.test(lower) ||
    lower.includes('k+n');
  const hasDubaiOrUae =
    lower.includes('dubai') ||
    lower.includes('dwc') ||
    lower.includes('jebel ali') ||
    lower.includes('united arab emirates') ||
    lower.includes('uae');
  return hasKn && hasDubaiOrUae;
}

function normalizeEntityName(text: string): string {
  const firstLine = (text || '').split(/\r?\n/)[0] || '';
  return firstLine
    .toLowerCase()
    .replace(/\b(l\.?l\.?c\.?|ltd\.?|limited|inc\.?|s\.?a\.?|co\.?|company|corp\.?|est\.?)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function formatNumber(val: number | null, unit: string, decimals = 3): string {
  if (val === null) return 'Not found';
  return `${val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ${unit}`;
}

function formatContainers(containers: ContainerRecord[]): string {
  if (!containers || containers.length === 0) return 'None extracted';
  return containers
    .map((c) => {
      const seals = normalizeSealTokens(c.sealNumbers);
      const sealPart = seals.length > 0 ? ` · Seals: ${seals.join(', ')}` : '';
      return `${c.containerNumber}${c.sizeType ? ` (${c.sizeType})` : ''}${sealPart}`;
    })
    .join(' | ');
}

function formatReleaseLabel(type: ReleaseType): string {
  switch (type) {
    case 'SEA_WAYBILL':
      return 'Sea Waybill (SWB)';
    case 'TELEX_RELEASE':
      return 'Telex Release / Surrendered';
    case 'ORIGINAL_BL':
      return 'Original Bill of Lading (OBL)';
    case 'DRAFT':
      return 'Draft Document';
    default:
      return 'Unconfirmed Release Type';
  }
}

function buildComplianceChecks(
  bal: ExtractedBlDocument,
  carrier: ExtractedBlDocument,
  semantic: GeminiExtractionPayload['semanticAssessment']
): {
  checks: ComplianceCheckItem[];
  podCountry: PodCountry;
  podName: string;
  overallStatus: 'PASS' | 'FAIL' | 'WARN';
  summaryHeadline: string;
} {
  const checks: ComplianceCheckItem[] = [];

  // 1. Parties — POD-Based Consignee Rule
  const balPodCountry = detectPodCountry(bal.portOfDischarge, bal.podCountry);
  const carrierPodCountry = detectPodCountry(carrier.portOfDischarge, carrier.podCountry);
  const podCountry: PodCountry =
    carrierPodCountry !== 'OTHER' ? carrierPodCountry : balPodCountry;
  const podName = carrier.portOfDischarge || bal.portOfDischarge || 'Unknown POD';

  const consigneeDetails: string[] = [];
  if (bal.portOfTransshipment) {
    consigneeDetails.push(
      `Transshipment port (${bal.portOfTransshipment}) excluded from POD routing rule; evaluated strictly on Port of Discharge: ${podName}.`
    );
  }
  if (
    balPodCountry !== 'OTHER' &&
    carrierPodCountry !== 'OTHER' &&
    balPodCountry !== carrierPodCountry
  ) {
    consigneeDetails.push(
      `Warning: POD country differs between BAL (${bal.portOfDischarge}) and Carrier (${carrier.portOfDischarge}).`
    );
  }

  let consigneeStatus: CheckStatus = 'INFO';
  let consigneeRuleSummary = '';
  let consigneeExplanation = '';

  if (podCountry === 'UAE') {
    consigneeRuleSummary =
      'UAE POD rule: Carrier BL Consignee must be Kuehne + Nagel Dubai (KN Dubai).';
    const isKnDubai =
      semantic.carrierConsigneeIsKnDubai || checkKnDubaiHeuristic(carrier.consignee);
    if (isKnDubai) {
      consigneeStatus = 'PASS';
      consigneeExplanation = `POD is in UAE (${podName}), and Carrier BL Consignee is verified as Kuehne + Nagel Dubai.`;
    } else {
      consigneeStatus = 'FAIL';
      consigneeExplanation = `POD is in UAE (${podName}), but Carrier BL Consignee is NOT Kuehne + Nagel Dubai. Must be amended to KN Dubai.`;
    }
    if (semantic.carrierConsigneeKnDubaiReason) {
      consigneeDetails.push(semantic.carrierConsigneeKnDubaiReason);
    }
  } else if (podCountry === 'SAUDI_ARABIA') {
    consigneeRuleSummary =
      'Saudi Arabia POD rule: Consignee on Carrier SWB must be identical to Consignee on BAL BL.';
    const normBal = normalizeEntityName(bal.consignee);
    const normCarrier = normalizeEntityName(carrier.consignee);
    const exactNormMatch = normBal.length > 3 && normBal === normCarrier;
    const isSame = semantic.consigneesAreSameEntity || exactNormMatch;

    if (isSame) {
      consigneeStatus = 'PASS';
      consigneeExplanation = `POD is in Saudi Arabia (${podName}), and Consignee matches across both the BAL BL and Carrier SWB.`;
    } else {
      consigneeStatus = 'FAIL';
      consigneeExplanation = `POD is in Saudi Arabia (${podName}), but Carrier Consignee does NOT match the Blue Anchor Line BL Consignee.`;
    }
    if (semantic.consigneeComparisonReason) {
      consigneeDetails.push(semantic.consigneeComparisonReason);
    }
  } else {
    consigneeRuleSummary =
      'UAE (KN Dubai) and Saudi Arabia (same consignee) rules apply when POD is in UAE or Saudi Arabia.';
    consigneeStatus = 'INFO';
    consigneeExplanation = `POD (${podName}) is outside UAE and Saudi Arabia. Review consignee parties manually if special destination rules apply.`;
  }

  checks.push({
    id: 'consignee_pod_rule',
    title:
      podCountry === 'UAE'
        ? 'Parties / Consignee (UAE POD)'
        : podCountry === 'SAUDI_ARABIA'
          ? 'Parties / Consignee (Saudi POD)'
          : 'Parties / Consignee (POD Rule)',
    ruleSummary: consigneeRuleSummary,
    status: consigneeStatus,
    balValue: bal.consignee || 'Not found',
    carrierValue: carrier.consignee || 'Not found',
    explanation: consigneeExplanation,
    details: consigneeDetails,
  });

  // 2. Container & Seal Numbers Check
  const balContainerIds = Array.from(
    new Set((bal.containers || []).map((c) => normalizeContainerId(c.containerNumber)).filter(Boolean))
  ).sort();
  const carrierContainerIds = Array.from(
    new Set(
      (carrier.containers || []).map((c) => normalizeContainerId(c.containerNumber)).filter(Boolean)
    )
  ).sort();

  const containerDetails: string[] = [];
  let containerStatus: CheckStatus = 'PASS';
  let containerExplanation = '';

  if (balContainerIds.length === 0 || carrierContainerIds.length === 0) {
    containerStatus = 'WARN';
    containerExplanation = 'Container numbers were missing from one or both documents.';
  } else {
    const exactMatch =
      balContainerIds.length === carrierContainerIds.length &&
      balContainerIds.every((id, i) => id === carrierContainerIds[i]);

    if (!exactMatch) {
      containerStatus = 'FAIL';
      const onlyBal = balContainerIds.filter((id) => !carrierContainerIds.includes(id));
      const onlyCarrier = carrierContainerIds.filter((id) => !balContainerIds.includes(id));
      containerExplanation = 'Container numbers do not match between the two Bills of Lading.';
      if (onlyBal.length > 0) containerDetails.push(`Only on BAL BL: ${onlyBal.join(', ')}`);
      if (onlyCarrier.length > 0)
        containerDetails.push(`Only on Carrier BL: ${onlyCarrier.join(', ')}`);
    } else {
      let sealMismatchFound = false;
      for (const id of balContainerIds) {
        const bRec = bal.containers.find((c) => normalizeContainerId(c.containerNumber) === id);
        const cRec = carrier.containers.find((c) => normalizeContainerId(c.containerNumber) === id);
        const bSeals = normalizeSealTokens(bRec?.sealNumbers || []);
        const cSeals = normalizeSealTokens(cRec?.sealNumbers || []);
        if (bSeals.length > 0 && cSeals.length > 0) {
          const sealsMatch =
            bSeals.length === cSeals.length && bSeals.every((s, idx) => s === cSeals[idx]);
          if (sealsMatch) {
            containerDetails.push(`Container ${id}: seal numbers match (${bSeals.join(', ')}).`);
          } else {
            sealMismatchFound = true;
            containerDetails.push(
              `Container ${id}: seal mismatch — BAL [${bSeals.join(', ')}] vs Carrier [${cSeals.join(', ')}].`
            );
          }
        }
      }

      if (sealMismatchFound) {
        containerStatus = 'FAIL';
        containerExplanation = `Container number(s) match (${balContainerIds.join(', ')}), but seal numbers do not match.`;
      } else {
        containerExplanation = `All ${balContainerIds.length} container and seal number(s) match (${balContainerIds.join(', ')}).`;
      }
    }
  }

  checks.push({
    id: 'containers',
    title: 'Container & Seal Numbers',
    ruleSummary: 'Container numbers and seal numbers must match across both documents (regardless of seal order).',
    status: containerStatus,
    balValue: formatContainers(bal.containers),
    carrierValue: formatContainers(carrier.containers),
    explanation: containerExplanation,
    details: containerDetails,
  });

  // 3. Gross Weight Check
  let weightStatus: CheckStatus = 'WARN';
  let weightExplanation = '';
  const weightDetails: string[] = [];

  if (bal.grossWeightKg !== null && carrier.grossWeightKg !== null) {
    const delta = Math.abs(bal.grossWeightKg - carrier.grossWeightKg);
    if (delta <= 0.01) {
      weightStatus = 'PASS';
      weightExplanation = `Exact gross weight match at ${formatNumber(bal.grossWeightKg, 'kg')}.`;
      if (bal.grossWeightRaw !== carrier.grossWeightRaw) {
        weightDetails.push(
          `Number format normalized: BAL printed "${bal.grossWeightRaw}" and Carrier printed "${carrier.grossWeightRaw}" — both equal ${bal.grossWeightKg} kg.`
        );
      }
    } else {
      weightStatus = 'FAIL';
      weightExplanation = `Gross weight mismatch by ${delta.toFixed(3)} kg.`;
      weightDetails.push(
        `BAL gross weight is ${bal.grossWeightKg} kg ("${bal.grossWeightRaw}") vs Carrier ${carrier.grossWeightKg} kg ("${carrier.grossWeightRaw}").`
      );
    }
  } else {
    weightStatus = 'WARN';
    weightExplanation = 'Gross weight could not be extracted from one or both documents.';
  }

  checks.push({
    id: 'gross_weight',
    title: 'Gross Weight',
    ruleSummary: 'Total gross weight (kg) must match between BAL BL and Carrier BL.',
    status: weightStatus,
    balValue:
      bal.grossWeightKg !== null
        ? `${formatNumber(bal.grossWeightKg, 'kg')} (${bal.grossWeightRaw})`
        : bal.grossWeightRaw || 'Not found',
    carrierValue:
      carrier.grossWeightKg !== null
        ? `${formatNumber(carrier.grossWeightKg, 'kg')} (${carrier.grossWeightRaw})`
        : carrier.grossWeightRaw || 'Not found',
    explanation: weightExplanation,
    details: weightDetails,
  });

  // 4. Volume / Measurement Check
  let volStatus: CheckStatus = 'WARN';
  let volExplanation = '';
  const volDetails: string[] = [];

  if (bal.volumeCbm !== null && carrier.volumeCbm !== null) {
    const delta = Math.abs(bal.volumeCbm - carrier.volumeCbm);
    if (delta <= 0.005) {
      volStatus = 'PASS';
      volExplanation = `Exact measurement match at ${formatNumber(bal.volumeCbm, 'CBM')}.`;
      if (bal.volumeRaw !== carrier.volumeRaw) {
        volDetails.push(
          `Decimal separator normalized: BAL printed "${bal.volumeRaw}" and Carrier printed "${carrier.volumeRaw}" — both equal ${bal.volumeCbm} CBM.`
        );
      }
    } else {
      volStatus = 'FAIL';
      volExplanation = `Volume mismatch by ${delta.toFixed(3)} CBM.`;
      volDetails.push(
        `BAL volume is ${bal.volumeCbm} CBM ("${bal.volumeRaw}") vs Carrier ${carrier.volumeCbm} CBM ("${carrier.volumeRaw}").`
      );
    }
  } else {
    volStatus = 'WARN';
    volExplanation = 'Volume / measurement could not be extracted from one or both documents.';
  }

  checks.push({
    id: 'volume',
    title: 'Volume / Measurement',
    ruleSummary: 'Total cargo measurement (CBM / cu. m.) must match across both documents.',
    status: volStatus,
    balValue:
      bal.volumeCbm !== null
        ? `${formatNumber(bal.volumeCbm, 'CBM')} (${bal.volumeRaw})`
        : bal.volumeRaw || 'Not found',
    carrierValue:
      carrier.volumeCbm !== null
        ? `${formatNumber(carrier.volumeCbm, 'CBM')} (${carrier.volumeRaw})`
        : carrier.volumeRaw || 'Not found',
    explanation: volExplanation,
    details: volDetails,
  });

  // 5. Package Count Check (Cargo descriptions & references intentionally NOT compared)
  let pkgStatus: CheckStatus = 'WARN';
  let pkgExplanation = '';
  const pkgDetails: string[] = [];

  if (bal.packageCount !== null && carrier.packageCount !== null) {
    if (bal.packageCount === carrier.packageCount) {
      pkgStatus = 'PASS';
      pkgExplanation = `Exact package count match at ${bal.packageCount.toLocaleString('en-US')} ${bal.packageUnit || carrier.packageUnit || 'packages'}.`;
    } else {
      pkgStatus = 'FAIL';
      pkgExplanation = `Package count mismatch: BAL shows ${bal.packageCount.toLocaleString('en-US')} vs Carrier ${carrier.packageCount.toLocaleString('en-US')}.`;
      pkgDetails.push(
        `BAL BL states ${bal.packageCount.toLocaleString('en-US')} ${bal.packageUnit || 'packages'}, while Carrier BL states ${carrier.packageCount.toLocaleString('en-US')} ${carrier.packageUnit || 'packages'}.`
      );
    }
  } else {
    pkgStatus = 'WARN';
    pkgExplanation = 'Package count could not be extracted from one or both documents.';
  }

  checks.push({
    id: 'package_count',
    title: 'Package Count',
    ruleSummary:
      'Total cargo package count must match across both documents (cargo descriptions and references are excluded).',
    status: pkgStatus,
    balValue:
      bal.packageCount !== null
        ? `${bal.packageCount.toLocaleString('en-US')}${bal.packageUnit ? ` ${bal.packageUnit}` : ''}`
        : 'Not found',
    carrierValue:
      carrier.packageCount !== null
        ? `${carrier.packageCount.toLocaleString('en-US')}${carrier.packageUnit ? ` ${carrier.packageUnit}` : ''}`
        : 'Not found',
    explanation: pkgExplanation,
    details: pkgDetails,
  });

  // 6. BL Type (Carrier BL must be SWB or Telex Release — NOT Original)
  let releaseStatus: CheckStatus = 'WARN';
  let releaseExplanation = '';
  const releaseDetails: string[] = [];

  if (carrier.releaseType === 'SEA_WAYBILL' || carrier.releaseType === 'TELEX_RELEASE') {
    releaseStatus = 'PASS';
    releaseExplanation = `Carrier document is confirmed as ${formatReleaseLabel(carrier.releaseType)} (non-original).`;
  } else if (carrier.releaseType === 'ORIGINAL_BL') {
    releaseStatus = 'FAIL';
    releaseExplanation =
      'Carrier document is an Original Bill of Lading (OBL). Policy requires a Sea Waybill (SWB) or Telex Release.';
  } else {
    releaseStatus = 'WARN';
    releaseExplanation =
      'Carrier document BL type could not be confirmed as Sea Waybill or Telex Release. Manual check required.';
  }

  if (carrier.releaseEvidence) {
    releaseDetails.push(`Printed evidence on Carrier BL: "${carrier.releaseEvidence}"`);
  }
  if (semantic.carrierReleaseReason) {
    releaseDetails.push(semantic.carrierReleaseReason);
  }

  checks.push({
    id: 'carrier_release_type',
    title: 'BL Type (SWB / Telex Release)',
    ruleSummary: 'Carrier BL must be a Sea Waybill (SWB) or Telex Release — never an Original BL.',
    status: releaseStatus,
    balValue: `${formatReleaseLabel(bal.releaseType)}${bal.documentNumber ? ` · #${bal.documentNumber}` : ''}`,
    carrierValue: `${formatReleaseLabel(carrier.releaseType)}${carrier.documentNumber ? ` · #${carrier.documentNumber}` : ''}`,
    explanation: releaseExplanation,
    details: releaseDetails,
  });

  const hasFail = checks.some((c) => c.status === 'FAIL');
  const hasWarn = checks.some((c) => c.status === 'WARN');
  const overallStatus: 'PASS' | 'FAIL' | 'WARN' = hasFail ? 'FAIL' : hasWarn ? 'WARN' : 'PASS';

  const failCount = checks.filter((c) => c.status === 'FAIL').length;
  const warnCount = checks.filter((c) => c.status === 'WARN').length;

  let summaryHeadline = 'All compliance checks passed — cleared for release';
  if (hasFail) {
    summaryHeadline = `${failCount} compliance ${failCount === 1 ? 'discrepancy' : 'discrepancies'} require amendment before release`;
  } else if (hasWarn) {
    summaryHeadline = `No critical failures, but ${warnCount} ${warnCount === 1 ? 'item requires' : 'items require'} manual review`;
  }

  return { checks, podCountry, podName, overallStatus, summaryHeadline };
}

function buildDiscrepancyEmailDraft(
  bal: ExtractedBlDocument,
  carrier: ExtractedBlDocument,
  checks: ComplianceCheckItem[],
  overallStatus: 'PASS' | 'FAIL' | 'WARN',
  podName: string
): string {
  const containerList = (carrier.containers || bal.containers || [])
    .map((c) => c.containerNumber)
    .filter(Boolean)
    .join(', ');

  const lines: string[] = [
    `Subject: BL Audit ${overallStatus === 'PASS' ? 'CLEARED' : 'DISCREPANCY'} — BAL #${bal.documentNumber || 'N/A'} / Carrier #${carrier.documentNumber || 'N/A'} (${podName})`,
    '',
    'Hello Team,',
    '',
    overallStatus === 'PASS'
      ? 'We have completed the verification between the Blue Anchor Line BL and the Carrier BL. All mandatory checks passed:'
      : 'We have audited the Blue Anchor Line BL against the Carrier BL and identified items requiring attention:',
    '',
    `• Blue Anchor Line BL: ${bal.documentNumber || 'N/A'} (${bal.fileName})`,
    `• Carrier BL: ${carrier.documentNumber || 'N/A'} — ${carrier.issuerName || 'Carrier'} (${carrier.fileName})`,
    `• Vessel / Voyage: ${carrier.vesselVoyage || bal.vesselVoyage || 'N/A'}`,
    `• Port of Discharge (POD): ${podName}`,
    `• Container(s): ${containerList || 'N/A'}`,
    '',
    'Audit Results:',
  ];

  for (const check of checks) {
    lines.push(`[${check.status}] ${check.title}: ${check.explanation}`);
    if (check.status === 'FAIL' || check.status === 'WARN') {
      lines.push(`   - BAL BL: ${check.balValue}`);
      lines.push(`   - Carrier BL: ${check.carrierValue}`);
    }
  }

  lines.push('');
  lines.push(
    overallStatus === 'PASS'
      ? 'Shipment documentation is approved to proceed.'
      : 'Please arrange the necessary BL amendment(s) and resend the revised document pair for re-verification.'
  );
  lines.push('');
  lines.push('Best regards,');
  lines.push('Ocean Freight Documentation Audit');

  return lines.join('\n');
}

export async function verifyBlPair(params: {
  docA: { filename: string; base64: string };
  docB: { filename: string; base64: string };
  source: 'upload' | 'sample' | 'kn_api';
  fileUrls?: { docAUrl?: string; docBUrl?: string };
}): Promise<VerificationReport> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check Settings > Secrets in AI Studio.'
    );
  }

  const promptText = `Analyze these two attached ocean shipping PDF documents:
- Document A (index 0): filename "${params.docA.filename}"
- Document B (index 1): filename "${params.docB.filename}"

Identify which is the Blue Anchor Line BL and which is the Carrier BL, extract every required field accurately from both documents, normalize European comma decimals vs dot decimals into standard kg and CBM numbers, distinguish Port of Discharge from Port of Transshipment, and return the structured JSON strictly matching the schema.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: SYSTEM_INSTRUCTION,
    input: [
      {
        type: 'document',
        mime_type: 'application/pdf',
        data: params.docA.base64,
      },
      {
        type: 'document',
        mime_type: 'application/pdf',
        data: params.docB.base64,
      },
      {
        type: 'text',
        text: promptText,
      },
    ],
    generation_config: {
      thinking_level: 'high',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: responseSchema,
    },
    store: false,
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('The document verification model returned an empty response. Please retry.');
  }

  let parsed: GeminiExtractionPayload;
  try {
    parsed = JSON.parse(rawText) as GeminiExtractionPayload;
  } catch {
    throw new Error('Failed to parse structured extraction output from verification model.');
  }

  const balIsA = parsed.balDocumentIndex === 0;
  const balFileName = balIsA ? params.docA.filename : params.docB.filename;
  const carrierFileName = balIsA ? params.docB.filename : params.docA.filename;

  const balDocument: ExtractedBlDocument = {
    ...parsed.balDocument,
    role: 'BLUE_ANCHOR_LINE',
    fileName: balFileName,
    grossWeightKg: normalizeNullableNumber(parsed.balDocument.grossWeightKg),
    netWeightKg: normalizeNullableNumber(parsed.balDocument.netWeightKg),
    volumeCbm: normalizeNullableNumber(parsed.balDocument.volumeCbm),
    packageCount: normalizeNullableNumber(parsed.balDocument.packageCount),
    palletCount: normalizeNullableNumber(parsed.balDocument.palletCount),
    podCountry: detectPodCountry(
      parsed.balDocument.portOfDischarge,
      parsed.balDocument.podCountry
    ),
  };

  const carrierDocument: ExtractedBlDocument = {
    ...parsed.carrierDocument,
    role: 'CARRIER',
    fileName: carrierFileName,
    grossWeightKg: normalizeNullableNumber(parsed.carrierDocument.grossWeightKg),
    netWeightKg: normalizeNullableNumber(parsed.carrierDocument.netWeightKg),
    volumeCbm: normalizeNullableNumber(parsed.carrierDocument.volumeCbm),
    packageCount: normalizeNullableNumber(parsed.carrierDocument.packageCount),
    palletCount: normalizeNullableNumber(parsed.carrierDocument.palletCount),
    podCountry: detectPodCountry(
      parsed.carrierDocument.portOfDischarge,
      parsed.carrierDocument.podCountry
    ),
  };

  const { checks, podCountry, podName, overallStatus, summaryHeadline } = buildComplianceChecks(
    balDocument,
    carrierDocument,
    parsed.semanticAssessment
  );

  const discrepancyEmailDraft = buildDiscrepancyEmailDraft(
    balDocument,
    carrierDocument,
    checks,
    overallStatus,
    podName
  );

  const fileUrls = params.fileUrls
    ? {
        balUrl: balIsA ? params.fileUrls.docAUrl : params.fileUrls.docBUrl,
        carrierUrl: balIsA ? params.fileUrls.docBUrl : params.fileUrls.docAUrl,
      }
    : undefined;

  return {
    id: crypto.randomUUID(),
    verifiedAt: new Date().toISOString(),
    source: params.source,
    overallStatus,
    summaryHeadline,
    podCountry,
    podName,
    balDocument,
    carrierDocument,
    checks,
    discrepancyEmailDraft,
    fileUrls,
  };
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

export async function verifyBlBatch(params: {
  files: Array<{ filename: string; base64: string }>;
}): Promise<BatchVerificationResult> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check Settings > Secrets in AI Studio.'
    );
  }

  // Stage 1: Match files deterministically by shared 7-digit tracking number in filename
  const { pairs, unmatched } = matchFilesByTrackingNumber(params.files);

  const failedExtractions: FailedBatchExtraction[] = [];
  const matchedPairs: BatchMatchedPair[] = [];

  // Stage 2: Audit every matched pair side-by-side (max 4 concurrent Gemini calls)
  await runWithConcurrency(pairs, 4, async ({ trackingNumber, fileA, fileB }) => {
    try {
      const report = await verifyBlPair({
        docA: fileA,
        docB: fileB,
        source: 'upload',
      });
      matchedPairs.push({ trackingNumber, report });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Unable to audit matched document pair.';
      failedExtractions.push({
        fileName: `${fileA.filename} + ${fileB.filename} (Tracking #${trackingNumber})`,
        error: message,
      });
    }
  });

  // Sort matched pairs deterministically by tracking number
  matchedPairs.sort((a, b) => a.trackingNumber.localeCompare(b.trackingNumber));

  const unmatchedDocuments: UnmatchedBlDocument[] = unmatched.map((item) => ({
    fileName: item.file.filename,
    trackingNumber: item.trackingNumber,
    reason: item.reason,
  }));

  return {
    batchId: crypto.randomUUID(),
    verifiedAt: new Date().toISOString(),
    totalFiles: params.files.length,
    matchedPairs,
    unmatchedDocuments,
    failedExtractions,
  };
}
