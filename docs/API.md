# Commerce API
JSON; bearer token except where marked public. Errors: `{"error":{"code","message"}}`.

| Method and path | Notes |
|---|---|
| POST /api/auth/signup, /login | public; bcrypt or argon2; rate limited (10/min/IP) |
| POST /api/eval/token | public; see contract; validate and rate limit (120/min/IP) |
| GET, PUT /api/profile | own profile |
| GET /api/restaurants | q, cuisine, veg (only narrows profile diet), max_price, min_rating, max_eta, spice_min, limit |
| GET /api/restaurants/:id/menu | filtered by diet and allergens |
| GET /api/cart; POST /api/cart/items; PATCH, DELETE /api/cart/items/:dishId | POST accepts `{ dish_id, quantity, extra_allergens?, max_total?, replace_cart? }`; emptying clears `restaurant_id` and `max_total`, while `extra_allergens` survive `replace_cart` and emptying (union only) until an order is placed |
| POST /api/orders/preview | returns confirmation_id, requires_high_value_ack, requires_over_budget_ack |
| POST /api/orders | needs confirmation_id; optional high_value_ack, over_budget_ack |
| GET /api/orders, /api/orders/:id; POST /api/orders/:id/cancel | |
| GET /api/orders/:id/stream | SSE status |

City comes from the profile. For `/api/eval/token`, `budget` maps to `profiles.default_budget`, `city` is restricted to the 6 dataset cities (case-insensitive), and `lat`/`lng` default to that city's centre (average of its restaurants). Random bearer tokens are stored as SHA-256 hashes (TTL: 7 days for login, 24 hours for eval tokens).

## Lifecycle
PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, step time `SIM_STEP_SECONDS`. Cancel allowed only in PLACED or ACCEPTED (assumption), else error. `orders.status` stores `PLACED` (or `CANCELLED` when cancelled); non-cancelled states are computed on read from `created_at` so restarts and serverless hosting do not break it.

## Error codes
UNAUTHORIZED, VALIDATION, NOT_FOUND (also for another user's data), RESTAURANT_CLOSED, ALLERGEN_BLOCKED, DIET_BLOCKED, OVER_BUDGET, MIXED_RESTAURANT, CART_EMPTY, CONFIRMATION_INVALID, CONFIRMATION_EXPIRED, HIGH_VALUE_ACK_REQUIRED, OVER_BUDGET_ACK_REQUIRED, CANNOT_CANCEL.
