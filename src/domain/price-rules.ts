export const RULE_KINDS = ['percent', 'amount', 'fixed'] as const;
export const RULE_SCOPES = ['all', 'category', 'product', 'variant'] as const;
export const SALE_CHANNELS = ['app', 'bar', 'table', 'phone'] as const;

export interface PriceRuleValues {
  name: string;
  kind: (typeof RULE_KINDS)[number];
  value: number;
  scope: (typeof RULE_SCOPES)[number];
  target_id: string | null;
  days: number[];
  starts_at: string;
  ends_at: string;
  channels: (typeof SALE_CHANNELS)[number][];
  is_active: boolean;
}

export interface PriceOffer {
  price_cents: number;
  days: number[];
  starts_at: string;
  ends_at: string;
  channels: PriceRuleValues['channels'];
}

export interface PricedVariant {
  id: string;
  productId: string;
  categoryId: string;
  priceCents: number;
}

function reducedPrice({ kind, value }: PriceRuleValues, priceCents: number): number {
  if (kind === 'fixed') return value;
  if (kind === 'percent') return Math.round((priceCents * (100 - value)) / 100);
  return Math.max(0, priceCents - value);
}

function appliesTo({ scope, target_id }: PriceRuleValues, variant: PricedVariant): boolean {
  if (scope === 'all') return true;
  return target_id === { category: variant.categoryId, product: variant.productId, variant: variant.id }[scope];
}

/** The offers of one size: the active rules that reach it and lower its price. */
export function offersOf(rules: PriceRuleValues[], variant: PricedVariant): PriceOffer[] {
  return rules
    .filter((rule) => rule.is_active && appliesTo(rule, variant))
    .map((rule) => ({
      price_cents: reducedPrice(rule, variant.priceCents),
      days: rule.days,
      starts_at: rule.starts_at,
      ends_at: rule.ends_at,
      channels: rule.channels,
    }))
    .filter((offer) => offer.price_cents < variant.priceCents);
}
