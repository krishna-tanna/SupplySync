/**
 * External Evidence & Reference Helper Service (Firebase Spark Plan).
 *
 * Firebase Cloud Storage is NOT used or required in this project.
 * Instead of uploading binary files, invoices, handover evidence, and dispute
 * evidence are stored in Cloud Firestore as structured references containing:
 *   - reference metadata (invoice number, timestamps, actor IDs)
 *   - optional evidence description
 *   - optional user-supplied external URL (http/https only; never fabricated)
 */

import type { EvidenceReference } from '../../types/firestore';

export const FIREBASE_STORAGE_ENABLED = false as const;

/**
 * Validates and trims an optional user-supplied external URL.
 * Returns `null` when empty. Throws a clear Error if a non-empty string
 * is not a valid `http://` or `https://` URL.
 */
export function normalizeOptionalExternalUrl(
  rawUrl?: string | null
): string | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;
  if (!/^https?:\/\/\S+$/i.test(trimmed)) {
    throw new Error(
      'External URL must start with http:// or https:// (or leave it blank).'
    );
  }
  if (trimmed.length > 2048) {
    throw new Error('External URL must be 2048 characters or fewer.');
  }
  return trimmed;
}

/**
 * Builds a Firestore-storable `EvidenceReference` without uploading any file.
 * Explicitly sets `isUploadedFile: false` so UI and audits distinguish external
 * links and text descriptions from hosted file uploads.
 */
export function buildExternalEvidenceReference(params: {
  type: EvidenceReference['type'];
  capturedBy: string;
  externalUrl?: string | null;
  description?: string | null;
  invoiceNumber?: string;
  capturedAt?: string;
}): EvidenceReference {
  const normalizedUrl = normalizeOptionalExternalUrl(params.externalUrl);
  const desc = (params.description ?? '').trim() || null;

  return {
    type: params.type,
    externalUrl: normalizedUrl,
    description: desc,
    isUploadedFile: false,
    capturedAt: params.capturedAt ?? new Date().toISOString(),
    capturedBy: params.capturedBy,
    invoiceNumber: params.invoiceNumber,
  };
}
