import { z } from 'zod';
import { ALLERGEN_CODES, CHANNELS, LOCALES } from '../domain/catalog-values.js';

const slug = z.string().regex(/^[a-z0-9-]{1,40}$/);
const categoryName = z.string().trim().min(1).max(40);
const dishName = z.string().trim().min(1).max(80);
const sort = z.int().min(0).max(999);
const priceCents = z.int().min(0).max(1_000_000);
const productId = z.string().min(1).max(36);
const description = z.string().trim().max(500).nullable();
const badge = z.string().trim().min(1).max(20).nullable();
const channel = z.enum(CHANNELS);

const hasAnyField = (value: object): boolean => Object.keys(value).length > 0;
const allDifferent = <T>(items: T[], keyOf: (item: T) => string): boolean =>
  new Set(items.map(keyOf)).size === items.length;

export const categoryCreateSchema = z.strictObject({
  slug,
  name: categoryName,
  sort: sort.default(0),
});

export const categoryUpdateSchema = z
  .strictObject({
    name: categoryName.optional(),
    sort: sort.optional(),
    is_active: z.boolean().optional(),
  })
  .refine(hasAnyField);

export const productCreateSchema = z.strictObject({
  category: slug,
  name: dishName,
  description: description.default(null),
  badge: badge.default(null),
  channel: channel.default('all'),
  sort: sort.default(0),
});

export const productUpdateSchema = z
  .strictObject({
    category: slug.optional(),
    name: dishName.optional(),
    description: description.optional(),
    badge: badge.optional(),
    channel: channel.optional(),
    sort: sort.optional(),
  })
  .refine(hasAnyField);

export const variantsSchema = z.strictObject({
  variants: z
    .array(
      z.strictObject({
        name: categoryName,
        price_cents: priceCents,
      }),
    )
    .min(1)
    .max(10)
    .refine((items) => allDifferent(items, (item) => item.name)),
});

export const allergensSchema = z.strictObject({
  allergens: z
    .array(
      z.strictObject({
        code: z.enum(ALLERGEN_CODES),
        may_contain: z.boolean().default(false),
      }),
    )
    .max(ALLERGEN_CODES.length)
    .refine((items) => allDifferent(items, (item) => item.code)),
});

export const pairingsSchema = z.strictObject({
  product_ids: z
    .array(productId)
    .max(3)
    .refine((ids) => allDifferent(ids, (id) => id)),
});

const allergenCodes = z
  .string()
  .max(200)
  .transform((value) => value.split(',').filter((code) => code !== ''))
  .pipe(z.array(z.enum(ALLERGEN_CODES)));

export const menuQuerySchema = z.strictObject({
  locale: z.enum(LOCALES).default('es'),
  exclude_allergens: allergenCodes.default([]),
});
