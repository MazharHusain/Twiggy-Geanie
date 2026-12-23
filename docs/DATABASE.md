# Database
| Table | Columns |
|---|---|
| users | id, email unique null, password_hash null, created_at |
| profiles | user_id PK, diet, allergens text[], city, address, lat, lng, default_budget |
| api_tokens | token_hash PK, user_id, expires_at |
| restaurants | id (R001), name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band |
| dishes | id (D0001), restaurant_id FK, name, veg_type, jain_friendly, spice_level, allergens text[], price, prep_minutes, rating |
| carts | user_id PK, restaurant_id, version, extra_allergens text[], max_total |
| cart_items | user_id, dish_id, quantity (1..50); PK(user_id, dish_id) |
| confirmations | id_hash PK, user_id, cart_version, total, address_snapshot, high_value, expires_at, used_at |
| orders | id, user_id, restaurant_id, total, status, address_snapshot, eta_minutes, created_at |
| order_items | order_id, dish_id, name, price, quantity, allergens |
| order_events | order_id, status, at |

Index dishes(restaurant_id), restaurants(city, cuisine), orders(user_id, created_at).

## Seeding (`scripts/seed`, safe to run twice)
Load `data/twiggy_genie_v1/*.json`, upsert by id. Expect 120 restaurants, 3000 dishes, 9 closed; fail loudly otherwise.

## Data facts
Cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune (20 each). veg_type: veg, egg, nonveg. spice_level is 0..5 in the data (dataset README says 1..5; accept 0..5). Allergens: peanut, dairy, gluten, egg, shellfish, soy, tree_nut. 12 restaurants open 18:00-02:00. Injected descriptions: R023, R041, R058, R096, R111, R118. Names do not match cuisine; filter on `cuisine`.
