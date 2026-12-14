import type { ListingDuration } from "@/experience/scenes/vend-pricing/lib/plans";

/**
 * Public prices are mirrored into listing_plans by the manual-payment migration.
 * The SQL request RPC reads the database row again and never trusts a browser price.
 */
export const packagePricingDefaults = {
  "tek-ilan": {
    listingCount: 1,
    prices: { 1: 290, 7: 690, 30: 1290 },
  },
  buyume: {
    listingCount: 3,
    prices: { 1: 590, 7: 1390, 30: 2790 },
  },
  profesyonel: {
    listingCount: 5,
    prices: { 1: 890, 7: 2090, 30: 3990 },
  },
  kurumsal: {
    listingCount: null,
    prices: null,
  },
} as const satisfies Record<
  string,
  {
    listingCount: number | null;
    prices: Record<ListingDuration, number> | null;
  }
>;
