/** The 14 allergens of Regulation (EU) 1169/2011, Annex II, by the code stored in the allergens table. */
export const ALLERGEN_CODES = [
  'gluten',
  'crustaceos',
  'huevo',
  'pescado',
  'cacahuetes',
  'soja',
  'leche',
  'frutos_secos',
  'apio',
  'mostaza',
  'sesamo',
  'sulfitos',
  'altramuces',
  'moluscos',
] as const;

export type AllergenCode = (typeof ALLERGEN_CODES)[number];

/** Where a dish is shown: all channels, the app only, the bar only, or nowhere. */
export const CHANNELS = ['all', 'app', 'bar', 'hidden'] as const;

export type Channel = (typeof CHANNELS)[number];

/** The channels whose guests see the dish on the public menu. */
export const PUBLIC_CHANNELS: readonly Channel[] = ['all', 'app'];

/** The languages a dish name can be saved in besides the Spanish name, which is the dish name itself. */
export const TRANSLATED_LOCALES = ['gl', 'en', 'pt'] as const;

export type TranslatedLocale = (typeof TRANSLATED_LOCALES)[number];

export const LOCALES = ['es', ...TRANSLATED_LOCALES] as const;

export type Locale = (typeof LOCALES)[number];

/** The kinds of Hoy en la barra, in the order the public page shows them. */
export const DAILY_KINDS = ['plato_del_dia', 'temporada', 'de_la_casa'] as const;

export type DailyKind = (typeof DAILY_KINDS)[number];

/** The most dishes of one kind a day can show, except the plato del día, which is one. */
export const MAX_DAILY_PER_KIND = 6;

/** The catalog things that have texts in other languages, and the fields each one can translate. */
export const TRANSLATABLE_FIELDS = {
  category: ['name'],
  product: ['name', 'description'],
  variant: ['name'],
  daily_feature: ['note'],
} as const;

export type TranslationEntity = keyof typeof TRANSLATABLE_FIELDS;

export const TRANSLATION_ENTITIES = Object.keys(TRANSLATABLE_FIELDS) as TranslationEntity[];

export type TranslationField = (typeof TRANSLATABLE_FIELDS)[TranslationEntity][number];

/** The longest text of each field, in characters. */
export const TRANSLATION_LIMITS: Record<TranslationEntity, Partial<Record<TranslationField, number>>> = {
  category: { name: 40 },
  product: { name: 80, description: 500 },
  variant: { name: 40 },
  daily_feature: { note: 120 },
};
