import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '@barpraza/service-kit';
import { ALLERGEN_CODES } from '../domain/catalog-values.js';
import { lockProduct } from '../infrastructure/catalog-writes.repository.js';
import {
  groupsOfDish,
  listGroupLinks,
  listModifierGroups,
  lockModifierGroups,
  replaceDishGroups,
  saveModifierGroup,
  type ModifierAllergen,
  type ModifierGroup,
} from '../infrastructure/modifiers.repository.js';
import type { Actor } from './catalog.service.js';
import { announceDish, recordChange } from './journal.js';
import { invalid, notFound, ok, type Outcome } from './outcome.js';

export interface GroupInput {
  id?: string | undefined;
  name: string;
  min_choices: number;
  max_choices: number;
  /** Without allergens, an option that keeps its name keeps the ones it has. */
  modifiers: { name: string; price_delta_cents: number; allergens?: ModifierAllergen[] | null | undefined }[];
}

export type AdminModifierGroup = ModifierGroup & { products: { id: string; name: string }[] };

export interface ModifiersService {
  /** Makes the groups of a dish the given list. A group sent with its id changes in every dish that uses it. */
  setGroups(
    actor: Actor,
    productId: string,
    groups: GroupInput[],
  ): Promise<Outcome<{ id: string; groups: ModifierGroup[] }>>;
  list(venueId: string): Promise<{ groups: AdminModifierGroup[] }>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const inOrder = (allergens: ModifierAllergen[]) =>
  ALLERGEN_CODES.flatMap((code) => allergens.filter((allergen) => allergen.code === code));

/** The group to store: a modifier that keeps its name keeps its id. */
function toGroup(input: GroupInput, current?: ModifierGroup): ModifierGroup {
  const currentOf = (name: string) =>
    current?.modifiers.find((modifier) => modifier.name.toLowerCase() === name.toLowerCase());
  return {
    id: current?.id ?? randomUUID(),
    name: input.name,
    min_choices: input.min_choices,
    max_choices: input.max_choices,
    modifiers: input.modifiers.map(({ name, price_delta_cents, allergens }) => {
      const before = currentOf(name);
      const chosen = allergens === undefined ? (before?.allergens ?? null) : allergens;
      return {
        id: before?.id ?? randomUUID(),
        name,
        price_delta_cents,
        allergens: chosen === null ? null : inOrder(chosen),
      };
    }),
  };
}

/** The modifier groups of the dishes: what a guest chooses when ordering, with its supplement. */
export function createModifiersService({ pool }: { pool: DbPool }): ModifiersService {
  return {
    setGroups(actor, productId, inputs) {
      return withTransaction(pool, async (tx) => {
        if ((await lockProduct(tx, actor.venueId, productId)) === null) return notFound();
        await lockModifierGroups(tx, actor.venueId);
        const stored = await listModifierGroups(tx, actor.venueId);
        if (inputs.some((input) => input.id !== undefined && !stored.has(input.id))) {
          return invalid('A modifier group does not exist');
        }
        const links = await listGroupLinks(tx, actor.venueId);
        const before = groupsOfDish(stored, links, productId);
        const groups = inputs.map((input) => toGroup(input, stored.get(input.id ?? '')));
        if (same(before, groups)) return ok({ id: productId, groups });

        const changed = groups.filter((group) => !same(group, stored.get(group.id)));
        for (const group of changed) await saveModifierGroup(tx, actor.venueId, group);
        await replaceDishGroups(
          tx,
          actor.venueId,
          productId,
          groups.map((group) => group.id),
        );
        await recordChange(tx, actor, {
          action: 'catalog.modifiers_changed',
          entity: 'product',
          entityId: productId,
          before: { modifiers: JSON.stringify(before) },
          after: { modifiers: JSON.stringify(groups) },
        });
        const changedIds = new Set(changed.map((group) => group.id));
        const others = links.filter((link) => changedIds.has(link.groupId) && link.productId !== productId);
        for (const id of new Set(others.map((link) => link.productId))) {
          await announceDish(tx, actor, id, ['modifiers']);
        }
        return ok({ id: productId, groups });
      });
    },

    async list(venueId) {
      const [groups, links] = await Promise.all([listModifierGroups(pool, venueId), listGroupLinks(pool, venueId)]);
      const withDishes = [...groups.values()].map((group) => ({
        ...group,
        products: links
          .filter((link) => link.groupId === group.id)
          .map((link) => ({ id: link.productId, name: link.productName })),
      }));
      return { groups: withDishes.filter((group) => group.products.length > 0) };
    },
  };
}
