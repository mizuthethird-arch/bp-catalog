# bp-catalog

The carta of Bar Praza: categories, dishes with their prices, the 14 EU allergens and availability. Express 5 on `@barpraza/service-kit`, MySQL 8.4 (database `catalog`).

| Route                                            | Who                         |
| ------------------------------------------------ | --------------------------- |
| `GET /api/v1/menu[?locale=es\|gl\|en\|pt]`       | public, no session          |
| `GET /api/v1/menu/today[?locale=&date=]`         | public, no session          |
| `GET /api/v1/allergens`                          | public, no session          |
| `GET /api/v1/admin/daily-features[?date=]`       | `catalog.manage`            |
| `PUT /api/v1/daily-features`                     | `catalog.manage` and CSRF   |
| `PUT /api/v1/translations/{entity}/{id}`         | `catalog.manage` and CSRF   |
| `POST /api/v1/products/{id}/media`               | `catalog.manage` and CSRF   |
| `POST /api/v1/products/{id}/media/{id}/confirm`  | `catalog.manage` and CSRF   |
| `POST /internal/jobs/cleanup-unconfirmed-photos` | service token `jobs.run`    |
| `GET /api/v1/admin/products[?category=]`         | `orders.view`               |
| `POST /api/v1/categories`                        | `catalog.manage` and CSRF   |
| `PATCH /api/v1/categories/{id}`                  | `catalog.manage` and CSRF   |
| `POST /api/v1/products`                          | `catalog.manage` and CSRF   |
| `PATCH /api/v1/products/{id}`                    | `catalog.manage` and CSRF   |
| `PUT /api/v1/products/{id}/variants`             | `catalog.manage` and CSRF   |
| `PUT /api/v1/products/{id}/allergens`            | `catalog.manage` and CSRF   |
| `PUT /api/v1/products/{id}/pairings`             | `catalog.manage` and CSRF   |
| `POST /api/v1/products/{id}/archive`             | `catalog.manage` and CSRF   |
| `PATCH /api/v1/products/{id}/availability`       | `products.soldout` and CSRF |

A change of availability writes `menu.availability` and its `audit.entry` to the outbox in the same transaction. A change of a dish (fields, variants, allergens, pairings, archive) writes `product.updated` with the changed fields and an `audit.entry`, and nothing when no field changed. Every price change is kept in `catalog.price_history` with the old and the new price. `pnpm seed` loads a demo menu; its prices and allergens are examples, not the bar's signed allergen sheet.

The public menu names the allergens in `es` or `gl`. Texts of categories, dishes (name and description), variants (name) and daily features (note) are stored per locale (`gl`, `en`, `pt`) in `translations`; the menu answers each field in the locale asked for and in Spanish where it has no translation.

Hoy en la barra is kept per business date (Europe/Madrid, the day ends at 06:00): one plato del día, up to 6 de temporada and up to 6 de la casa. A dish photo is uploaded straight to the `bp-media` bucket with a signed path of the panel's own host, valid for 10 minutes, then confirmed: the service checks the file (type, size, magic bytes), makes 1200 px and 400 px WebP copies without EXIF, and replaces the previous photo. Uploads never confirmed are deleted after 24 hours by the nightly job. Photos are public files at `/media/products/<dish>/<photo>/1200.webp` and `400.webp`.

## Run the tests (Docker only)

```bash
sh scripts/docker-test.sh "pnpm test:ci"
```
