import type { DbPool } from '@barpraza/service-kit';
import { createCatalogService, type CatalogService } from './catalog.service.js';
import { createCategoryService, type CategoryService } from './category.service.js';
import { createMenuService, type MenuService } from './menu.service.js';
import { createProductDetailsService, type ProductDetailsService } from './product-details.service.js';
import { createProductService, type ProductService } from './product.service.js';

export interface CatalogServices {
  catalog: CatalogService;
  categories: CategoryService;
  products: ProductService;
  details: ProductDetailsService;
  menu: MenuService;
}

/** Builds every service of bp-catalog on one pool. */
export function createCatalogServices(deps: { pool: DbPool }): CatalogServices {
  return {
    catalog: createCatalogService(deps),
    categories: createCategoryService(deps),
    products: createProductService(deps),
    details: createProductDetailsService(deps),
    menu: createMenuService(deps),
  };
}
