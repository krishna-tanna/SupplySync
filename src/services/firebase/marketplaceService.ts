/**
 * Marketplace Query & Discovery Service.
 * Composes queries across `products`, `businesses`, `transporters`, and `warehouses`.
 */

import { collection, getDocs, query, where } from 'firebase/firestore';
import type { ProductDoc } from '../../types/firestore';
import { COLLECTIONS } from './collections';
import { getFirebaseDb } from './config';
import { getBusinessById } from './businessService';

export interface MarketplaceFilter {
  searchText?: string;
  category?: string;
  city?: string;
  maxPrice?: number;
  maxDispatchDays?: number;
  minAvailableQty?: number;
}

export async function searchMarketplaceProducts(
  filter: MarketplaceFilter = {}
): Promise<ProductDoc[]> {
  const db = getFirebaseDb();
  const constraints = [where('listingStatus', '==', 'active')];
  if (filter.category) {
    constraints.push(where('category', '==', filter.category));
  }
  const q = query(collection(db, COLLECTIONS.PRODUCTS), ...constraints);
  const snap = await getDocs(q);
  let items = snap.docs.map((d) => d.data() as ProductDoc);

  if (filter.searchText?.trim()) {
    const term = filter.searchText.trim().toLowerCase();
    items = items.filter(
      (p) =>
        p.productName.toLowerCase().includes(term) ||
        (p.description ?? '').toLowerCase().includes(term) ||
        (p.businessName ?? '').toLowerCase().includes(term) ||
        (p.category ?? '').toLowerCase().includes(term)
    );
  }
  if (filter.city?.trim()) {
    const cityNorm = filter.city.trim().toLowerCase();
    items = items.filter((p) => (p.locationCity ?? '').toLowerCase().includes(cityNorm));
  }
  if (typeof filter.maxPrice === 'number') {
    items = items.filter((p) => p.price <= filter.maxPrice!);
  }
  if (typeof filter.maxDispatchDays === 'number') {
    items = items.filter((p) => {
      const days =
        typeof p.dispatchTime === 'number'
          ? p.dispatchTime
          : parseInt(String(p.dispatchTime), 10) || 999;
      return days <= filter.maxDispatchDays!;
    });
  }
  if (typeof filter.minAvailableQty === 'number') {
    items = items.filter((p) => p.availableQuantity >= filter.minAvailableQty!);
  }

  return items;
}

export async function getSupplierDetailsForProduct(productId: string) {
  const db = getFirebaseDb();
  const prodSnap = await getDocs(
    query(collection(db, COLLECTIONS.PRODUCTS), where('productId', '==', productId))
  );
  if (prodSnap.empty) return null;
  const product = prodSnap.docs[0].data() as ProductDoc;
  const business = await getBusinessById(product.businessId);
  return { product, business };
}
