import { withTransaction, type DbPool } from '@barpraza/service-kit';
import {
  TRANSLATABLE_FIELDS,
  TRANSLATION_LIMITS,
  type TranslatedLocale,
  type TranslationEntity,
  type TranslationField,
} from '../domain/catalog-values.js';
import {
  deleteTranslation,
  findDishOf,
  listTranslations,
  lockTranslatable,
  saveTranslation,
  type TranslationsByLocale,
} from '../infrastructure/translations.repository.js';
import type { Actor } from './catalog.service.js';
import { recordChange } from './journal.js';
import { invalid, notFound, ok, type Outcome } from './outcome.js';

export type TranslationInput = Partial<Record<TranslationField, string | undefined>>;

export interface TranslationsView {
  id: string;
  entity: TranslationEntity;
  translations: TranslationsByLocale;
}

export interface TranslationsService {
  /** Saves, changes or, for an empty text, deletes the texts of one locale. A field that is not sent keeps its text. */
  set(
    actor: Actor,
    entity: TranslationEntity,
    id: string,
    locale: TranslatedLocale,
    fields: TranslationInput,
  ): Promise<Outcome<TranslationsView>>;
}

const NOT_TRANSLATABLE = 'That field cannot be translated for this entity';
const TOO_LONG = 'The text is longer than the field allows';

const flatten = (translations: TranslationsByLocale): Record<string, string> =>
  Object.fromEntries(
    Object.entries(translations).flatMap(([locale, fields]) =>
      Object.entries(fields).map(([field, value]) => [`${locale}.${field}`, value ?? '']),
    ),
  );

/** Stores the gl, en and pt texts of categories, dishes, variants and daily features. */
export function createTranslationsService(deps: { pool: DbPool }): TranslationsService {
  const { pool } = deps;

  return {
    set(actor, entity, id, locale, fields) {
      const allowed: readonly string[] = TRANSLATABLE_FIELDS[entity];
      const entries = Object.entries(fields) as [TranslationField, string][];
      if (entries.some(([field]) => !allowed.includes(field))) return Promise.resolve(invalid(NOT_TRANSLATABLE));
      if (entries.some(([field, value]) => value.length > Number(TRANSLATION_LIMITS[entity][field]))) {
        return Promise.resolve(invalid(TOO_LONG));
      }
      return withTransaction(pool, async (tx) => {
        if (!(await lockTranslatable(tx, actor.venueId, entity, id))) return notFound();
        const before = (await listTranslations(tx, entity, [id])).get(id) as TranslationsByLocale;
        for (const [field, value] of entries) {
          if (value === '') await deleteTranslation(tx, entity, id, locale, field);
          else await saveTranslation(tx, entity, id, locale, field, value);
        }
        const after = (await listTranslations(tx, entity, [id])).get(id) as TranslationsByLocale;
        const productId = await findDishOf(tx, entity, id);
        await recordChange(tx, actor, {
          action: 'catalog.translations_changed',
          entity,
          entityId: id,
          ...(productId === undefined ? {} : { productId }),
          before: flatten(before),
          after: flatten(after),
        });
        return ok({ id, entity, translations: after });
      });
    },
  };
}
