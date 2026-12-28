import JSZip from 'jszip';

export interface ZipExtractionProgress {
  zipName: string;
  extracted: number;
  total: number;
}

export interface ZipExtractionResult {
  pdfFiles: File[];
  skippedNonPdf: number;
}

function getBaseName(entryPath: string): string {
  const normalized = entryPath.replace(/\\/g, '/');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || normalized;
}

function isIgnoredMacMetadata(entryPath: string, baseName: string): boolean {
  const normalized = entryPath.replace(/\\/g, '/');
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) {
    return true;
  }
  if (baseName.startsWith('._') || baseName === '.DS_Store' || baseName === 'Thumbs.db') {
    return true;
  }
  return false;
}

export function isZipFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.zip') ||
    file.type === 'application/zip' ||
    file.type === 'application/x-zip-compressed' ||
    file.type === 'multipart/x-zip'
  );
}

/**
 * Extracts all PDF files from a ZIP archive in chunked async batches so
 * large archives (e.g. 1,600+ PDFs) do not freeze the browser UI.
 */
export async function extractPdfsFromZip(
  zipFile: File,
  onProgress?: (progress: ZipExtractionProgress) => void
): Promise<ZipExtractionResult> {
  const zip = await JSZip.loadAsync(zipFile);

  const pdfEntries: Array<{ entry: JSZip.JSZipObject; baseName: string }> = [];
  let skippedNonPdf = 0;

  zip.forEach((relativePath, entry) => {
    if (entry.dir) return;
    const baseName = getBaseName(relativePath);
    if (!baseName || isIgnoredMacMetadata(relativePath, baseName)) return;

    if (baseName.toLowerCase().endsWith('.pdf')) {
      pdfEntries.push({ entry, baseName });
    } else {
      skippedNonPdf++;
    }
  });

  const total = pdfEntries.length;
  if (total === 0) {
    return { pdfFiles: [], skippedNonPdf };
  }

  onProgress?.({ zipName: zipFile.name, extracted: 0, total });

  const pdfFiles: File[] = new Array(total);
  const CHUNK_SIZE = 24;

  for (let i = 0; i < total; i += CHUNK_SIZE) {
    const slice = pdfEntries.slice(i, i + CHUNK_SIZE);
    const blobs = await Promise.all(slice.map((item) => item.entry.async('blob')));

    for (let j = 0; j < slice.length; j++) {
      const idx = i + j;
      pdfFiles[idx] = new File([blobs[j]], slice[j].baseName, {
        type: 'application/pdf',
        lastModified: slice[j].entry.date ? slice[j].entry.date.getTime() : Date.now(),
      });
    }

    onProgress?.({
      zipName: zipFile.name,
      extracted: Math.min(i + slice.length, total),
      total,
    });
  }

  return { pdfFiles, skippedNonPdf };
}
