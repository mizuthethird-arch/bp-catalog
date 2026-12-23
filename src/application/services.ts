import type { DbPool } from '@barpraza/service-kit';
import { createCatalogService, type CatalogService } from './catalog.service.js';
import { createBundlesService, type BundlesService } from './bundles.service.js';
import { createCategoryService, type CategoryService } from './category.service.js';
import { createProductDetailReader, type ProductDetailReader } from './product-detail-read.service.js';
import { createDailyService, type DailyService } from './daily.service.js';
import { createDailyAdminReader, type DailyAdminReader } from './daily-admin-read.service.js';
import { createMediaService, type MediaService } from './media.service.js';
import { createMenuService, type MenuService } from './menu.service.js';
import { createModifiersService, type ModifiersService } from './modifiers.service.js';
import type { PhotoResizer, PhotoStorage } from './ports.js';
import { createPriceRulesService, type PriceRulesService } from './price-rules.service.js';
import { createProductDetailsService, type ProductDetailsService } from './product-details.service.js';
import { createProductService, type ProductService } from './product.service.js';
import { createTranslationsService, type TranslationsService } from './translations.service.js';

export interface CatalogServices {
  catalog: CatalogService;
  categories: CategoryService;
  products: ProductService;
  details: ProductDetailsService;
  menu: MenuService;
  media: MediaService;
  translations: TranslationsService;
  daily: DailyService;
  dailyAdmin: DailyAdminReader;
  productDetail: ProductDetailReader;
  modifiers: ModifiersService;
  bundles: BundlesService;
  priceRules: PriceRulesService;
}

export interface CatalogServiceDeps {
  pool: DbPool;
  storage: PhotoStorage;
  resizer: PhotoResizer;
  now: () => Date;
}

/** Builds every service of bp-catalog on one pool. */
export function createCatalogServices(deps: CatalogServiceDeps): CatalogServices {
  return {
    catalog: createCatalogService(deps),
    categories: createCategoryService(deps),
    products: createProductService(deps),
    details: createProductDetailsService(deps),
    menu: createMenuService(deps),
    media: createMediaService(deps),
    translations: createTranslationsService(deps),
    daily: createDailyService(deps),
    dailyAdmin: createDailyAdminReader(deps),
    productDetail: createProductDetailReader(deps),
    modifiers: createModifiersService(deps),
    bundles: createBundlesService(deps),
    priceRules: createPriceRulesService(deps),
  };
}
