/**
 * AI Recommendations Service (`aiRecommendations` collection + optional FastAPI client).
 *
 * Reads explainable AI recommendations saved in Firestore by the Python FastAPI
 * backend (or demo seed) and allows authorized users to accept/reject them.
 * Sends the caller's Firebase ID token to FastAPI so backend endpoints stay
 * properly authenticated and authorized.
 */

import {
  collection,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  doc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { AIRecommendationDoc, RecommendationStatus } from '../../types/firestore';
import { COLLECTIONS, toIsoString } from './collections';
import {
  getFirebaseAuth,
  getFirebaseDb,
  loadPersistedAIApiBaseUrl,
} from './config';
import { recordAuditLog } from './auditService';

export async function getAIRecommendationsForBusiness(
  businessId: string
): Promise<AIRecommendationDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.AI_RECOMMENDATIONS),
    where('businessId', '==', businessId),
    orderBy('createdAt', 'desc')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as AIRecommendationDoc);
}

export async function updateAIRecommendationStatusInFirestore(params: {
  actorUserId: string;
  actorBusinessId: string;
  recommendationId: string;
  status: RecommendationStatus;
}): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, COLLECTIONS.AI_RECOMMENDATIONS, params.recommendationId), {
    recommendationStatus: params.status,
    updatedAt: serverTimestamp(),
  });
  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorBusinessId: params.actorBusinessId,
    action: `ai_recommendation.${params.status}`,
    relatedCollection: COLLECTIONS.AI_RECOMMENDATIONS,
    relatedDocumentId: params.recommendationId,
    newValues: { recommendationStatus: params.status },
  }).catch(() => {});
}

export function subscribeToBusinessAIRecommendations(
  businessId: string,
  onData: (items: AIRecommendationDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  // Query without composite orderBy so real-time sync works even before indexes deploy;
  // sort newest-first on the client.
  const q = query(
    collection(db, COLLECTIONS.AI_RECOMMENDATIONS),
    where('businessId', '==', businessId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as AIRecommendationDoc)
        .sort((a, b) => Date.parse(toIsoString(b.createdAt)) - Date.parse(toIsoString(a.createdAt)));
      onData(items);
    },
    (err) => onError?.(err)
  );
}

/**
 * Calls the Python FastAPI AI backend with the signed-in user's Firebase ID token.
 * Safe to invoke once the FastAPI server is running (see `ai_backend/README.md`).
 */
export async function triggerAIAgentAnalysis<T = unknown>(
  agentEndpoint:
    | 'demand-forecasting'
    | 'disruption-risk'
    | 'route-allocation'
    | 'procurement-execution',
  businessId: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error('Authentication required to run AI analysis.');
  const idToken = await user.getIdToken();
  const baseUrl = await loadPersistedAIApiBaseUrl();

  const res = await fetch(`${baseUrl}/api/v1/agents/${agentEndpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ businessId, ...payload }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`AI backend error (${res.status}): ${errText}`);
  }
  return (await res.json()) as T;
}
