/**
 * Notifications Service (`notifications` collection).
 *
 * Features:
 * - Deterministic dedup IDs prevent duplicate notifications on retries.
 * - Fan-out to all active members of a receiving business.
 * - Fetch by user, by business, unread-only.
 * - Mark single or all read.
 * - Real-time listener (`subscribeToUserNotifications`).
 */

import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { BusinessMembershipDoc, NotificationDoc } from '../../types/firestore';
import {
  COLLECTIONS,
  notificationDedupDocId,
  stripUndefined,
  toIsoString,
} from './collections';
import { getFirebaseDb } from './config';

export interface CreateNotificationInput {
  recipientUserId: string;
  recipientBusinessId: string;
  senderUserId?: string | null;
  senderBusinessId?: string | null;
  notificationType: string;
  title: string;
  message: string;
  relatedCollection: string;
  relatedDocumentId: string;
  severity?: 'info' | 'success' | 'warning' | 'error';
  /** Optional idempotency key to prevent duplicates when an operation retries. */
  dedupKey?: string;
}

export async function createNotification(
  input: CreateNotificationInput
): Promise<NotificationDoc> {
  const db = getFirebaseDb();
  const ref = input.dedupKey
    ? doc(
        db,
        COLLECTIONS.NOTIFICATIONS,
        notificationDedupDocId(input.recipientUserId, input.dedupKey)
      )
    : doc(collection(db, COLLECTIONS.NOTIFICATIONS));

  const payload: NotificationDoc = {
    notificationId: ref.id,
    recipientUserId: input.recipientUserId,
    recipientBusinessId: input.recipientBusinessId,
    senderUserId: input.senderUserId ?? null,
    senderBusinessId: input.senderBusinessId ?? null,
    notificationType: input.notificationType,
    title: input.title,
    message: input.message,
    relatedCollection: input.relatedCollection,
    relatedDocumentId: input.relatedDocumentId,
    isRead: false,
    severity: input.severity ?? 'info',
    dedupKey: input.dedupKey ?? null,
    createdAt: serverTimestamp() as unknown as NotificationDoc['createdAt'],
  };

  // merge: true ensures retrying with the same dedupKey does not duplicate or throw
  await setDoc(ref, stripUndefined(payload), { merge: true });
  return payload;
}

/**
 * Notify all active members of `recipientBusinessId`.
 * Looks up `businessMemberships` so requests reach every authorized user of the receiver.
 */
export async function notifyBusinessMembers(
  recipientBusinessId: string,
  base: Omit<CreateNotificationInput, 'recipientUserId' | 'recipientBusinessId'>
): Promise<number> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.BUSINESS_MEMBERSHIPS),
    where('businessId', '==', recipientBusinessId),
    where('membershipStatus', '==', 'active')
  );
  const snap = await getDocs(q);
  const recipients = snap.docs
    .map((d) => (d.data() as BusinessMembershipDoc).userId)
    .filter(Boolean);

  if (recipients.length === 0) {
    // Fallback check: notify business owner if membership query returned empty
    const bizSnap = await getDocs(
      query(
        collection(db, COLLECTIONS.BUSINESSES),
        where('businessId', '==', recipientBusinessId),
        limit(1)
      )
    );
    if (!bizSnap.empty) {
      const ownerUserId = bizSnap.docs[0].data()?.ownerUserId;
      if (ownerUserId) recipients.push(String(ownerUserId));
    }
  }

  await Promise.all(
    Array.from(new Set(recipients)).map((userId) =>
      createNotification({
        ...base,
        recipientUserId: userId,
        recipientBusinessId,
        dedupKey: base.dedupKey ? `${base.dedupKey}_${userId}` : undefined,
      })
    )
  );
  return recipients.length;
}

export async function getNotificationsByUser(
  userId: string,
  maxItems = 50
): Promise<NotificationDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.NOTIFICATIONS),
    where('recipientUserId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as NotificationDoc);
}

export async function getNotificationsByBusiness(
  businessId: string,
  maxItems = 50
): Promise<NotificationDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.NOTIFICATIONS),
    where('recipientBusinessId', '==', businessId),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as NotificationDoc);
}

export async function getUnreadNotifications(
  userId: string,
  maxItems = 50
): Promise<NotificationDoc[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.NOTIFICATIONS),
    where('recipientUserId', '==', userId),
    where('isRead', '==', false),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as NotificationDoc);
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, COLLECTIONS.NOTIFICATIONS, notificationId), {
    isRead: true,
  });
}

export async function markAllNotificationsAsRead(userId: string): Promise<number> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, COLLECTIONS.NOTIFICATIONS),
    where('recipientUserId', '==', userId),
    where('isRead', '==', false)
  );
  const snap = await getDocs(q);
  if (snap.empty) return 0;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => {
    batch.update(d.ref, { isRead: true });
  });
  await batch.commit();
  return snap.size;
}

export function subscribeToUserNotifications(
  userId: string,
  onData: (items: NotificationDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const db = getFirebaseDb();
  // Query without composite orderBy so real-time sync works even before indexes deploy;
  // sort newest-first on the client.
  const q = query(
    collection(db, COLLECTIONS.NOTIFICATIONS),
    where('recipientUserId', '==', userId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as NotificationDoc)
        .sort((a, b) => Date.parse(toIsoString(b.createdAt)) - Date.parse(toIsoString(a.createdAt)))
        .slice(0, 50);
      onData(items);
    },
    (err) => onError?.(err)
  );
}
