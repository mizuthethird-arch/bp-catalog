import { z } from 'zod';
import { isBusinessDate } from '../domain/business-day.js';
import {
  ALLERGEN_CODES,
  CHANNELS,
  DAILY_KINDS,
  LOCALES,
  MAX_DAILY_PER_KIND,
  TRANSLATED_LOCALES,
  TRANSLATION_ENTITIES,
} from '../domain/catalog-values.js';
import { RULE_KINDS, RULE_SCOPES, SALE_CHANNELS } from '../domain/price-rules.js';
import { MAX_PHOTO_BYTES, PHOTO_TYPES } from '../domain/photo.js';

const slug = z.string().regex(/^[a-z0-9-]{1,40}$/);
const categoryName = z.string().trim().min(1).max(40);
const dishName = z.string().trim().min(1).max(80);
const sort = z.int().min(0).max(999);
const priceCents = z.int().min(0).max(1_000_000);
const productId = z.string().min(1).max(36);
const description = z.string().trim().max(500).nullable();
const badge = z.string().trim().min(1).max(20).nullable();
const channel = z.enum(CHANNELS);

const businessDate = z.string().refine(isBusinessDate);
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
        vat_rate_bp: z.union([z.literal(1000), z.literal(2100)]).optional(),
      }),
    )
    .min(1)
    .max(10)
    .refine((items) => allDifferent(items, (item) => item.name)),
});

const allergenList = z
  .array(
    z.strictObject({
      code: z.enum(ALLERGEN_CODES),
      may_contain: z.boolean().default(false),
    }),
  )
  .max(ALLERGEN_CODES.length)
  .refine((items) => allDifferent(items, (item) => item.code));

export const allergensSchema = z.strictObject({ allergens: allergenList });

export const pairingsSchema = z.strictObject({
  product_ids: z
    .array(productId)
    .max(3)
    .refine((ids) => allDifferent(ids, (id) => id)),
});

const optionPrice = z.int().min(0).max(100_000);
const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const weekdays = z
  .array(z.int().min(1).max(7))
  .min(1)
  .max(7)
  .refine((days) => allDifferent(days, String));

const modifierGroup = z
  .strictObject({
    id: productId.optional(),
    name: categoryName,
    min_choices: z.int().min(0).max(10),
    max_choices: z.int().min(1).max(10),
    modifiers: z
      .array(
        z.strictObject({
          name: categoryName,
          price_delta_cents: optionPrice,
          allergens: allergenList.nullable().optional(),
        }),
      )
      .min(1)
      .max(20)
      .refine((items) => allDifferent(items, (item) => item.name.toLowerCase())),
  })
  .refine((group) => group.min_choices <= group.max_choices && group.max_choices <= group.modifiers.length);

export const modifierGroupsSchema = z.strictObject({
  groups: z
    .array(modifierGroup)
    .max(10)
    .refine((groups) =>
      allDifferent(
        groups.flatMap((group) => group.id ?? []),
        (id) => id,
      ),
    ),
});

const bundleTexts = z
  .strictObject({
    name: z.string().trim().max(80).nullable(),
    description,
    courses: z.array(z.string().trim().max(40).nullable()).max(8),
  })
  .partial();

export const bundleSchema = z
  .strictObject({
    name: dishName,
    description: description.default(null),
    price_cents: z.int().min(1).max(1_000_000),
    is_active: z.boolean().default(true),
    days: weekdays,
    starts_at: hour,
    ends_at: hour,
    starts_on: businessDate.nullable().default(null),
    ends_on: businessDate.nullable().default(null),
    translations: z.strictObject({ gl: bundleTexts, en: bundleTexts, pt: bundleTexts }).partial().default({}),
    courses: z
      .array(
        z.strictObject({
          name: categoryName,
          options: z
            .array(z.strictObject({ variant_id: productId, price_delta_cents: optionPrice }))
            .min(1)
            .max(20)
            .refine((options) => allDifferent(options, (option) => option.variant_id)),
        }),
      )
      .min(1)
      .max(8)
      .refine((courses) => allDifferent(courses, (course) => course.name.toLowerCase())),
  })
  .refine((bundle) => bundle.starts_at < bundle.ends_at)
  .refine(({ starts_on, ends_on }) => starts_on === null || ends_on === null || starts_on <= ends_on)
  .refine(({ courses, translations }) =>
    Object.values(translations).every((texts) => (texts?.courses ?? []).length <= courses.length),
  );

export const priceRuleSchema = z
  .strictObject({
    name: dishName,
    kind: z.enum(RULE_KINDS),
    value: z.int().min(1).max(1_000_000),
    scope: z.enum(RULE_SCOPES),
    target_id: productId.nullable(),
    days: weekdays,
    starts_at: hour,
    ends_at: hour.or(z.literal('24:00')),
    channels: z
      .array(z.enum(SALE_CHANNELS))
      .min(1)
      .refine((channels) => allDifferent(channels, String)),
    is_active: z.boolean().default(true),
  })
  .refine((rule) => rule.starts_at < rule.ends_at)
  .refine((rule) => rule.kind !== 'percent' || rule.value <= 100)
  .refine((rule) => (rule.scope === 'all') === (rule.target_id === null));

const allergenCodes = z
  .string()
  .max(200)
  .transform((value) => value.split(',').filter((code) => code !== ''))
  .pipe(z.array(z.enum(ALLERGEN_CODES)));

export const menuQuerySchema = z.strictObject({
  locale: z.enum(LOCALES).default('es'),
  exclude_allergens: allergenCodes.default([]),
});

export const todayQuerySchema = z.strictObject({
  locale: z.enum(LOCALES).default('es'),
  date: businessDate.optional(),
});

export const translationsSchema = z.strictObject({
  locale: z.enum(TRANSLATED_LOCALES),
  fields: z
    .strictObject({
      name: z.string().trim().max(80).optional(),
      description: z.string().trim().max(500).optional(),
      note: z.string().trim().max(120).optional(),
    })
    .refine(hasAnyField),
});

export const translationsParamsSchema = z.object({ entity: z.enum(TRANSLATION_ENTITIES) });

export const dailyFeaturesSchema = z.strictObject({
  date: businessDate.optional(),
  items: z
    .array(
      z.strictObject({
        kind: z.enum(DAILY_KINDS),
        product_id: productId,
        note: z.string().trim().max(120).nullable().optional(),
      }),
    )
    .max(1 + 2 * MAX_DAILY_PER_KIND),
});

export const dailyDateQuerySchema = z.strictObject({ date: businessDate.optional() });

export const mediaRequestSchema = z.strictObject({
  content_type: z.enum(PHOTO_TYPES),
  bytes: z.int().min(1).max(MAX_PHOTO_BYTES),
});
