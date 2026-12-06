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
