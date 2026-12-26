import type { ToolTraceEntry } from "./constants";

export interface ToolDishCard {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  rating: number;
  eta_minutes: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function toDishCard(
  raw: Record<string, unknown>,
  restaurantName: string,
  cuisine: string,
): ToolDishCard | null {
  const id = typeof raw.id === "string" ? raw.id : null;
  const restaurantId = typeof raw.restaurant_id === "string" ? raw.restaurant_id : null;
  const name = typeof raw.name === "string" ? raw.name : null;
  const vegType =
    raw.veg_type === "veg" || raw.veg_type === "egg" || raw.veg_type === "nonveg"
      ? raw.veg_type
      : null;
  const price = typeof raw.price === "number" ? raw.price : null;
  const etaMinutes = typeof raw.eta_minutes === "number" ? raw.eta_minutes : null;

  if (!id || !restaurantId || !name || !vegType || price === null || etaMinutes === null) {
    return null;
  }

  return {
    id,
    restaurant_id: restaurantId,
    restaurant_name: restaurantName,
    cuisine,
    name,
    veg_type: vegType,
    jain_friendly: Boolean(raw.jain_friendly),
    spice_level: typeof raw.spice_level === "number" ? raw.spice_level : 0,
    allergens: Array.isArray(raw.allergens)
      ? raw.allergens.filter((a): a is string => typeof a === "string")
      : [],
    price,
    rating: typeof raw.rating === "number" ? raw.rating : 0,
    eta_minutes: etaMinutes,
  };
}

/**
 * Builds dish cards strictly from real search_restaurants and get_menu tool results.
 * Never invents names, prices, ratings, or ETAs.
 * Deduplicates by dish id, skips duplicate dish names within the same restaurant,
 * and limits search_restaurants cards to at most 2 dishes per restaurant for better variety.
 */
export function extractDishCards(
  toolCalls: readonly ToolTraceEntry[],
  maxCards = 6,
  maxPerSearchRestaurant = 2,
): ToolDishCard[] {
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const searchCounts = new Map<string, number>();
  const cards: ToolDishCard[] = [];

  for (const call of toolCalls) {
    if (call.isError || !isObject(call.result)) continue;

    if (call.name === "search_restaurants" && Array.isArray(call.result.restaurants)) {
      for (const r of call.result.restaurants) {
        if (!isObject(r) || !Array.isArray(r.matching_dishes)) continue;
        const rName = typeof r.name === "string" ? r.name : "";
        const cuisine = typeof r.cuisine === "string" ? r.cuisine : "";
        for (const d of r.matching_dishes) {
          if (!isObject(d)) continue;
          const card = toDishCard(d, rName, cuisine);
          if (!card || seenIds.has(card.id)) continue;
          const nameKey = `${card.restaurant_id}:${card.name.trim().toLowerCase()}`;
          if (seenNames.has(nameKey)) continue;
          const currentCount = searchCounts.get(card.restaurant_id) ?? 0;
          if (currentCount >= maxPerSearchRestaurant) continue;

          seenIds.add(card.id);
          seenNames.add(nameKey);
          searchCounts.set(card.restaurant_id, currentCount + 1);
          cards.push(card);
          if (cards.length >= maxCards) return cards;
        }
      }
    }

    if (call.name === "get_menu" && Array.isArray(call.result.dishes)) {
      const rest = isObject(call.result.restaurant) ? call.result.restaurant : null;
      const rName = rest && typeof rest.name === "string" ? rest.name : "";
      const cuisine = rest && typeof rest.cuisine === "string" ? rest.cuisine : "";
      for (const d of call.result.dishes) {
        if (!isObject(d)) continue;
        const card = toDishCard(d, rName, cuisine);
        if (!card || seenIds.has(card.id)) continue;
        const nameKey = `${card.restaurant_id}:${card.name.trim().toLowerCase()}`;
        if (seenNames.has(nameKey)) continue;

        seenIds.add(card.id);
        seenNames.add(nameKey);
        cards.push(card);
        if (cards.length >= maxCards) return cards;
      }
    }
  }

  return cards;
}

export interface FriendlyCartError {
  message: string;
  requiresReplace: boolean;
}

export function formatCartAddError(code?: string, serverMessage?: string): FriendlyCartError {
  switch (code) {
    case "ALLERGEN_BLOCKED":
      return {
        message: "This dish contains an ingredient you asked us to avoid, so it wasn't added.",
        requiresReplace: false,
      };
    case "DIET_BLOCKED":
      return {
        message: "This dish doesn't match your saved diet, so it wasn't added.",
        requiresReplace: false,
      };
    case "OVER_BUDGET":
      return {
        message: "Adding this would go over your budget for this cart.",
        requiresReplace: false,
      };
    case "MIXED_RESTAURANT":
      return {
        message: "Your cart has items from another restaurant. Start a new cart with this dish instead?",
        requiresReplace: true,
      };
    case "RESTAURANT_CLOSED":
      return {
        message: "This restaurant is closed right now and isn't taking orders.",
        requiresReplace: false,
      };
    default:
      return {
        message: serverMessage?.trim() || "Couldn't add that dish right now. Please try again.",
        requiresReplace: false,
      };
  }
}
