export interface FilenameMatchInput {
  filename: string;
}

export interface MatchedFilenamePair<T extends FilenameMatchInput> {
  trackingNumber: string;
  fileA: T;
  fileB: T;
}

export interface UnmatchedFilenameItem<T extends FilenameMatchInput> {
  file: T;
  trackingNumber: string | null;
  reason: string;
}

const YYYYMMDD_REGEX = /^20\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/;

/**
 * Extracts candidate tracking numbers from a PDF filename.
 * Priority 1: Exact 7-digit numeric tokens (e.g. "1234567" in "BAL_1234567_0.pdf").
 * Priority 2: Fallback 8-12 digit tracking numbers if no exact 7-digit token exists
 * (skipping obvious YYYYMMDD date tokens when another tracking candidate is present).
 */
export function extractTrackingCandidates(filename: string): string[] {
  const base = filename.replace(/\.[^.]+$/, '');
  const digitRuns = base.match(/\d+/g) || [];

  // Primary: exact 7-digit tracking numbers
  const exactSeven = Array.from(new Set(digitRuns.filter((run) => run.length === 7)));
  if (exactSeven.length > 0) {
    return exactSeven;
  }

  // Fallback: longer tracking numbers (8-12 digits), preferring non-date tokens
  const longer = Array.from(new Set(digitRuns.filter((run) => run.length >= 8 && run.length <= 12)));
  if (longer.length === 0) return [];

  const nonDates = longer.filter((run) => !(run.length === 8 && YYYYMMDD_REGEX.test(run)));
  return nonDates.length > 0 ? nonDates : longer;
}

export function extractPrimaryTrackingNumber(filename: string): string | null {
  const candidates = extractTrackingCandidates(filename);
  return candidates.length > 0 ? candidates[0] : null;
}

function guessRoleHint(filename: string): 'BAL' | 'CARRIER' | 'UNKNOWN' {
  const lower = filename.toLowerCase();
  if (/(^|[_\-\s.])(b12|bal|blue[\s_-]*anchor|hbl|house)([_\-\s.]|$)/.test(lower)) {
    return 'BAL';
  }
  if (
    /(^|[_\-\s.])(x10|mbl|carrier|swb|msc|maersk|cma|hapag|cosco|one|evergreen|zim|oocl|hmm|yangming)([_\-\s.]|$)/.test(
      lower
    )
  ) {
    return 'CARRIER';
  }
  return 'UNKNOWN';
}

/**
 * Pairs uploaded files that share the same tracking number in their filename.
 * Exact 7-digit tracking numbers take priority; falls back to 8-12 digit tracking numbers
 * only when a filename has no exact 7-digit token.
 */
export function matchFilesByTrackingNumber<T extends FilenameMatchInput>(files: T[]): {
  pairs: MatchedFilenamePair<T>[];
  unmatched: UnmatchedFilenameItem<T>[];
} {
  const groups = new Map<string, T[]>();
  const unmatched: UnmatchedFilenameItem<T>[] = [];

  for (const file of files) {
    const tracking = extractPrimaryTrackingNumber(file.filename);
    if (!tracking) {
      unmatched.push({
        file,
        trackingNumber: null,
        reason: 'No 7-digit tracking number found in filename.',
      });
      continue;
    }
    const existing = groups.get(tracking);
    if (existing) {
      existing.push(file);
    } else {
      groups.set(tracking, [file]);
    }
  }

  const pairs: MatchedFilenamePair<T>[] = [];

  for (const [trackingNumber, group] of groups.entries()) {
    if (group.length === 1) {
      unmatched.push({
        file: group[0],
        trackingNumber,
        reason: `No second document found with tracking number ${trackingNumber} in filename.`,
      });
      continue;
    }

    if (group.length === 2) {
      pairs.push({
        trackingNumber,
        fileA: group[0],
        fileB: group[1],
      });
      continue;
    }

    // More than 2 files share the same tracking number: prefer pairing a BAL-like file with a Carrier-like file
    const balIdx = group.findIndex((f) => guessRoleHint(f.filename) === 'BAL');
    const carrierIdx = group.findIndex(
      (f, idx) => idx !== balIdx && guessRoleHint(f.filename) === 'CARRIER'
    );

    const idxA = balIdx >= 0 ? balIdx : 0;
    const idxB = carrierIdx >= 0 ? carrierIdx : idxA === 0 ? 1 : 0;

    pairs.push({
      trackingNumber,
      fileA: group[idxA],
      fileB: group[idxB],
    });

    group.forEach((file, idx) => {
      if (idx !== idxA && idx !== idxB) {
        unmatched.push({
          file,
          trackingNumber,
          reason: `Additional file sharing tracking number ${trackingNumber} — two documents were already paired.`,
        });
      }
    });
  }

  return { pairs, unmatched };
}
