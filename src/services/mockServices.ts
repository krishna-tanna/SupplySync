/**
 * Simulated frontend service helpers.
 * Structured so each async function can later be swapped to call a Python FastAPI backend
 * without changing UI screens.
 */

export async function simulateNetworkDelay(ms = 350): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function simulateSendOtp(identifier: string): Promise<{ ok: boolean; demoCode: string; sentTo: string }> {
  await simulateNetworkDelay(400);
  return {
    ok: true,
    demoCode: '246810',
    sentTo: identifier.trim(),
  };
}

export function estimateFreightCost(distanceKm: number, pricePerKm: number, flatCharge: number): number {
  return Math.round(distanceKm * pricePerKm + flatCharge);
}
