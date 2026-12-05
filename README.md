# bp-catalog

The carta of Bar Praza: categories, dishes with their prices, the 14 EU allergens and availability. Express 5 on `@barpraza/service-kit`, MySQL 8.4 (database `catalog`).

| Route                                      | Who                         |
| ------------------------------------------ | --------------------------- |
| `GET /api/v1/admin/products[?category=]`   | `orders.view`               |
| `PATCH /api/v1/products/{id}/availability` | `products.soldout` and CSRF |

A change of availability writes `menu.availability` and its `audit.entry` to the outbox in the same transaction. `pnpm seed` loads a demo menu; its prices and allergens are examples, not the bar's signed allergen sheet.

## Run the tests (Docker only)

```bash
sh scripts/docker-test.sh "pnpm test:ci"
```
