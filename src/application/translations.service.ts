import { withTransaction, type DbPool } from '@barpraza/service-kit';
import type { TranslatedLocale } from '../domain/catalog-values.js';
import { lockProduct } from '../infrastructure/catalog-writes.repository.js';
import { listTranslations, upsertTranslation, type Translations } from '../infrastructure/translations.repository.js';
import type { Actor } from './catalog.service.js';
import { recordChange } from './journal.js';
import { notFound, ok, type Outcome } from './outcome.js';

export type TranslationsInput = { [K in TranslatedLocale]?: string | undefined };

export interface TranslationsView {
  id: string;
  translations: Translations;
}

export interface TranslationsService {
  set(actor: Actor, productId: string, input: TranslationsInput): Promise<Outcome<TranslationsView>>;
}

const LOCALES: TranslatedLocale[] = ['gl', 'en', 'pt'];

/** Saves the gl, en and pt names of a dish. A locale that is not sent keeps its name. */
export function createTranslationsService(deps: { pool: DbPool }): TranslationsService {
  const { pool } = deps;

  return {
    set(actor, productId, input) {
      return withTransaction(pool, async (tx) => {
        if ((await lockProduct(tx, actor.venueId, productId)) === null) return notFound();
        const before = await listTranslations(tx, productId);
        for (const locale of LOCALES) {
          const name = input[locale];
          if (name !== undefined) await upsertTranslation(tx, productId, locale, name);
        }
        const after = await listTranslations(tx, productId);
        await recordChange(tx, actor, {
          action: 'catalog.translations_changed',
          entity: 'product',
          entityId: productId,
          before: textOf(before),
          after: textOf(after),
        });
        return ok({ id: productId, translations: after });
      });
    },
  };
}

const textOf = (translations: Translations): Record<string, string> =>
  Object.fromEntries(LOCALES.map((locale) => [locale, translations[locale] ?? '']));
