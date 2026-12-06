# bp-catalog

The carta of Bar Praza: categories, dishes with their prices, the 14 EU allergens and availability. Express 5 on `@barpraza/service-kit`, MySQL 8.4 (database `catalog`).

| Route                                      | Who                         |
| ------------------------------------------ | --------------------------- |
| `GET /api/v1/menu[?locale=es\|gl]`         | public, no session          |
| `GET /api/v1/admin/products[?category=]`   | `orders.view`               |
| `POST /api/v1/categories`                  | `catalog.manage` and CSRF   |
| `PATCH /api/v1/categories/{id}`            | `catalog.manage` and CSRF   |
| `POST /api/v1/products`                    | `catalog.manage` and CSRF   |
| `PATCH /api/v1/products/{id}`              | `catalog.manage` and CSRF   |
| `PUT /api/v1/products/{id}/variants`       | `catalog.manage` and CSRF   |
| `PUT /api/v1/products/{id}/allergens`      | `catalog.manage` and CSRF   |
| `PUT /api/v1/products/{id}/pairings`       | `catalog.manage` and CSRF   |
| `POST /api/v1/products/{id}/archive`       | `catalog.manage` and CSRF   |
| `PATCH /api/v1/products/{id}/availability` | `products.soldout` and CSRF |

A change of availability writes `menu.availability` and its `audit.entry` to the outbox in the same transaction. A change of a dish (fields, variants, allergens, pairings, archive) writes `product.updated` with the changed fields and an `audit.entry`, and nothing when no field changed. Every price change is kept in `catalog.price_history` with the old and the new price. `pnpm seed` loads a demo menu; its prices and allergens are examples, not the bar's signed allergen sheet.

The public menu names the allergens in `es` or `gl`. Dish names and descriptions are Spanish until the translations task (T104) stores the other languages.

## Run the tests (Docker only)

```bash
sh scripts/docker-test.sh "pnpm test:ci"
```
