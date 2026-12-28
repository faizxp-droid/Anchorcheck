export type BlDocumentRole = 'BLUE_ANCHOR_LINE' | 'CARRIER';

export type ReleaseType =
  | 'SEA_WAYBILL'
  | 'TELEX_RELEASE'
  | 'ORIGINAL_BL'
  | 'DRAFT'
  | 'UNKNOWN';

export type PodCountry = 'UAE' | 'SAUDI_ARABIA' | 'OTHER';

export type CheckStatus = 'PASS' | 'FAIL' | 'WARN' | 'INFO';

export interface ContainerRecord {
  containerNumber: string;
  sizeType: string;
  sealNumbers: string[];
}

export interface ExtractedBlDocument {
  role: BlDocumentRole;
  fileName: string;
  documentNumber: string;
  issuerName: string;
  releaseType: ReleaseType;
  releaseEvidence: string;
  shipper: string;
  consignee: string;
  notifyParty: string;
  deliveryAgent: string;
  vesselVoyage: string;
  portOfLoading: string;
  portOfTransshipment: string;
  portOfDischarge: string;
  podCountry: PodCountry;
  placeOfDelivery: string;
  containers: ContainerRecord[];
  grossWeightRaw: string;
  grossWeightKg: number | null;
  netWeightRaw: string;
  netWeightKg: number | null;
  volumeRaw: string;
  volumeCbm: number | null;
  packageCount: number | null;
  packageUnit: string;
  palletCount: number | null;
  commodityDescription: string;
  hsCodes: string[];
  orderRefs: string[];
  loadRefs: string[];
  freightTerms: string;
  issuePlaceDate: string;
}

export interface ComplianceCheckItem {
  id:
    | 'package_count'
    | 'cargo_details'
    | 'gross_weight'
    | 'volume'
    | 'containers'
    | 'consignee_pod_rule'
    | 'carrier_release_type';
  title: string;
  ruleSummary: string;
  status: CheckStatus;
  balValue: string;
  carrierValue: string;
  explanation: string;
  details: string[];
}

export interface VerificationReport {
  id: string;
  verifiedAt: string;
  source: 'upload' | 'sample' | 'kn_api';
  overallStatus: 'PASS' | 'FAIL' | 'WARN';
  summaryHeadline: string;
  podCountry: PodCountry;
  podName: string;
  balDocument: ExtractedBlDocument;
  carrierDocument: ExtractedBlDocument;
  checks: ComplianceCheckItem[];
  discrepancyEmailDraft: string;
  fileUrls?: {
    balUrl?: string;
    carrierUrl?: string;
  };
}

export interface KnShipmentRelations {
  requestedShipment: string;
  subShipments?: string[];
  allChildShipments?: string[];
  masterShipments?: string[];
  coverShipment?: string | null;
}

export interface KnShipmentDocument {
  id: string;
  archiveTime: string;
  metadata: Record<string, unknown>;
  retentionPeriod: string;
  documentExtension: string;
  documentSizeInBytes: string;
  normalizedType: string | null;
  documentBusinessUnit: string | null;
  shipmentRelations: KnShipmentRelations;
}

export interface KnDocumentsResponse {
  self?: string;
  first?: string;
  prev?: string | null;
  next?: string | null;
  prevCursor: string | null;
  nextCursor: string | null;
  query?: Record<string, unknown>;
  documents: KnShipmentDocument[];
}

export interface BatchMatchedPair {
  trackingNumber: string;
  report: VerificationReport;
}

export interface UnmatchedBlDocument {
  fileName: string;
  trackingNumber: string | null;
  reason: string;
}

export interface FailedBatchExtraction {
  fileName: string;
  error: string;
}

export interface BatchVerificationResult {
  batchId: string;
  verifiedAt: string;
  totalFiles: number;
  matchedPairs: BatchMatchedPair[];
  unmatchedDocuments: UnmatchedBlDocument[];
  failedExtractions: FailedBatchExtraction[];
}
