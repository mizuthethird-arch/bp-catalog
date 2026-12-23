import type { AllergenCode } from '../domain/catalog-values.js';

/** The allergen names in the languages the allergens table does not have. */
export const ALLERGEN_NAMES: Record<'en' | 'pt', Record<AllergenCode, string>> = {
  en: {
    gluten: 'Cereals containing gluten',
    crustaceos: 'Crustaceans',
    huevo: 'Eggs',
    pescado: 'Fish',
    cacahuetes: 'Peanuts',
    soja: 'Soybeans',
    leche: 'Milk',
    frutos_secos: 'Tree nuts',
    apio: 'Celery',
    mostaza: 'Mustard',
    sesamo: 'Sesame seeds',
    sulfitos: 'Sulphites',
    altramuces: 'Lupin',
    moluscos: 'Molluscs',
  },
  pt: {
    gluten: 'Cereais que contêm glúten',
    crustaceos: 'Crustáceos',
    huevo: 'Ovos',
    pescado: 'Peixes',
    cacahuetes: 'Amendoins',
    soja: 'Soja',
    leche: 'Leite',
    frutos_secos: 'Frutos de casca rija',
    apio: 'Aipo',
    mostaza: 'Mostarda',
    sesamo: 'Sementes de sésamo',
    sulfitos: 'Sulfitos',
    altramuces: 'Tremoço',
    moluscos: 'Moluscos',
  },
};
