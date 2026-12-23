export const DIETS = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-veg" },
] as const;

export const ALLERGENS = [
  { value: "peanut", label: "Peanut" },
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
  { value: "egg", label: "Egg" },
  { value: "shellfish", label: "Shellfish" },
  { value: "soy", label: "Soy" },
  { value: "tree_nut", label: "Tree nut" },
] as const;

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export const STATUS_LABELS: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export interface UserProfile {
  diet: string;
  allergens: string[];
  city: string;
  address: string;
  lat: number;
  lng: number;
  default_budget: number;
}

export interface OrderSummary {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: string;
  total: number;
  eta_minutes: number;
  address: string;
  created_at: string;
}

export const STATUS_SEQUENCE = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export interface CartItem {
  dish_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  quantity: number;
  line_total: number;
}

export interface CartState {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    open_hours: string;
    is_open: boolean;
    price_band: number;
  } | null;
  items: CartItem[];
  total: number;
  eta_minutes: number | null;
  version: number;
  extra_allergens: string[];
  max_total: number | null;
  default_budget: number;
  warnings: string[];
}

export interface PendingPreview {
  confirmation_id: string;
  total: number;
  eta_minutes: number;
  address: string;
  expires_at: string;
  requires_high_value_ack: boolean;
  requires_over_budget_ack: boolean;
  high_value_acked: boolean;
  over_budget_acked: boolean;
  cart: Partial<CartState>;
}

export interface ToolTraceEntry {
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
}

export type AgentStreamEvent =
  | { type: "tool_call"; name: string; args: Record<string, unknown> }
  | { type: "tool_result"; name: string; result: unknown; isError: boolean }
  | { type: "text_delta"; text: string }
  | { type: "preview"; preview: PendingPreview }
  | { type: "order"; order: { order_id: string; status: string; eta_minutes: number; total?: number } }
  | { type: "error"; code: string; message: string }
  | { type: "done"; text: string; pending_preview: PendingPreview | null; tool_calls: ToolTraceEntry[] };

export interface OrderDetail extends OrderSummary {
  items: {
    dish_id: string;
    name: string;
    price: number;
    quantity: number;
    allergens: string[];
  }[];
  timeline: { status: string; at: string }[];
}
