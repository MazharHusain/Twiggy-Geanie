import { validationError } from "./errors.js";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGENS = [
  "peanut",
  "dairy",
  "gluten",
  "egg",
  "shellfish",
  "soy",
  "tree_nut",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;
export type City = (typeof CITIES)[number];

const ALLERGEN_SYNONYMS: Record<string, Allergen> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
};

export function normalizeAllergen(raw: string): Allergen {
  const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const normalized = ALLERGEN_SYNONYMS[key];
  if (!normalized) {
    throw validationError(`Unknown allergen: "${raw}". Supported: ${ALLERGENS.join(", ")}`);
  }
  return normalized;
}

export function normalizeAllergens(rawList: readonly string[]): Allergen[] {
  const unique = new Set<Allergen>();
  for (const item of rawList) {
    unique.add(normalizeAllergen(item));
  }
  return [...unique];
}

const CITY_MAP = new Map<string, City>(CITIES.map((c) => [c.toLowerCase(), c]));

export function normalizeCity(raw: string): City {
  const key = raw.trim().toLowerCase();
  const city = CITY_MAP.get(key);
  if (!city) {
    throw validationError(`Unsupported city: "${raw}". Supported: ${CITIES.join(", ")}`);
  }
  return city;
}
