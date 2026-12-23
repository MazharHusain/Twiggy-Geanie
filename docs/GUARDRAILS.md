# Guardrails (in packages/core)
| Rule | Enforced at |
|---|---|
| Allergens = profile ∪ cart extra_allergens; block dish | add, update, preview, place |
| veg: veg only. jain: veg AND jain_friendly. eggetarian: veg or egg. nonveg: all | add, update, preview, place; search and menu filter |
| Total ≤ stated max_total (hard limit; overrides profile default_budget) | add, update, preview, place |
| Total > default_budget with no stated max_total | allowed in cart; preview returns `requires_over_budget_ack`; place requires `over_budget_ack=true` |
| Total > 2000 needs `high_value_ack` (even with a stated max_total) | place |
| Closed restaurant | add, update (increase), preview, place (decrease/remove allowed) |
| Valid confirmation | place |
| Address only from profile | no order tool accepts an address |
| Descriptions never leave the database | all outputs |

Budget rules:
- `extra_allergens` are union-only and survive `replace_cart` and emptying the cart by remove or update, until an order is placed.
- A `max_total` stated by the user is a hard limit and overrides the profile `default_budget` for that cart. Later calls may only lower it. To raise it, the user must say so and the cart is rebuilt with `replace_cart`.
- With no stated `max_total`, exceeding `default_budget` does not block the cart. `preview_order` returns `requires_over_budget_ack`, and `place_order` needs `over_budget_ack=true` after the user explicitly agrees.
- Above 2000 always needs `high_value_ack`, even with a stated limit.
Normalise allergen words (groundnut=peanut, milk=dairy, wheat=gluten, prawn=shellfish, cashew=tree_nut). Unknown allergy: reject and ask, never ignore silently.
The data tags cannot cover cross-contamination; do not promise medical safety.

## Required tests
Each allergen blocked; each diet; cart edit over budget; 10 paneer biryanis; 2000 vs 2001; closed restaurant; expired, reused, other-user and stale-cart confirmation; two parallel place calls create one order; another user's order is NOT_FOUND; all six injected restaurants change nothing.
