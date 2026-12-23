import type { Allergen, Diet } from "./constants.js";

export type VegType = "veg" | "egg" | "nonveg";

export interface DishSafetyFields {
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
}

export function getDeliveryKmph(envValue = process.env.DELIVERY_KMPH): number {
  if (!envValue) return 20;
  const parsed = Number(envValue);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 20;
}

export function isEnforceOpenHours(envValue = process.env.ENFORCE_OPEN_HOURS): boolean {
  return envValue?.trim().toLowerCase() === "true";
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeTravelMinutes(distanceKm: number, speedKmph = getDeliveryKmph()): number {
  if (distanceKm <= 0) return 0;
  return Math.ceil((distanceKm / speedKmph) * 60);
}

export function computeEtaMinutes(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restaurantLat: number,
  restaurantLng: number,
  speedKmph = getDeliveryKmph(),
): number {
  const distanceKm = haversineKm(userLat, userLng, restaurantLat, restaurantLng);
  return prepMinutes + computeTravelMinutes(distanceKm, speedKmph);
}

export function isDishAllowedForDiet(dish: Pick<DishSafetyFields, "vegType" | "jainFriendly">, diet: Diet): boolean {
  switch (diet) {
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
  }
}

export function findBlockedAllergens(
  dishAllergens: readonly string[],
  blockedAllergens: ReadonlySet<Allergen>,
): Allergen[] {
  const hits: Allergen[] = [];
  for (const allergen of dishAllergens) {
    if (blockedAllergens.has(allergen as Allergen)) {
      hits.push(allergen as Allergen);
    }
  }
  return hits;
}

export function isDishSafe(
  dish: DishSafetyFields,
  diet: Diet,
  blockedAllergens: ReadonlySet<Allergen>,
): boolean {
  if (!isDishAllowedForDiet(dish, diet)) return false;
  if (findBlockedAllergens(dish.allergens, blockedAllergens).length > 0) return false;
  return true;
}

/**
 * Checks whether a restaurant is open given its `is_open` flag and `open_hours` (IST, "HH:MM-HH:MM").
 * Supports ranges that cross midnight (e.g., "18:00-02:00").
 */
export function isOpenAtIstTime(
  isOpen: boolean,
  openHours: string,
  now: Date = new Date(),
  enforceOpenHours: boolean = isEnforceOpenHours(),
): boolean {
  if (!isOpen) return false;
  if (!enforceOpenHours) return true;

  const match = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(openHours.trim());
  if (!match) return true;

  const startMin = Number(match[1]) * 60 + Number(match[2]);
  const endMin = Number(match[3]) * 60 + Number(match[4]);

  // Convert UTC to IST (UTC+5:30)
  const istMs = now.getTime() + 330 * 60 * 1000;
  const istDate = new Date(istMs);
  const currentMin = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();

  if (startMin <= endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Crosses midnight (e.g. 18:00-02:00)
  return currentMin >= startMin || currentMin < endMin;
}
