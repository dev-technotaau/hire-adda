/**
 * Labels for the Marketing Messages API and Conversions API settings, shared by
 * the settings sections, the template builder and the optimisation dialog.
 */
import type { WaCapiEvent, WaCreativeFeature } from '@/types/whatsapp';

/** Meta's creative optimisations, in words */
export const CREATIVE_FEATURE_LABEL: Record<WaCreativeFeature, string> = {
  image_brightness_and_contrast: 'Adjust image brightness and contrast',
  image_touchups: 'Touch up images',
  add_text_overlay: 'Add text from the message onto the image',
  image_animation: 'Animate images',
  image_background_gen: 'Generate image backgrounds',
  auto_promotion_tag: 'Add a promotion tag',
  text_extraction_for_headline: 'Pull a headline from the message',
  text_extraction_for_tap_target: 'Make the whole message tappable with a title from it',
  product_extensions: 'Show more products from the catalog',
  text_formatting_optimization: 'Improve text formatting',
};

/** Meta's Conversions API event names, in words */
export const CAPI_EVENT_LABEL: Record<WaCapiEvent, string> = {
  Purchase: 'Purchase',
  LeadSubmitted: 'Lead submitted',
  InitiateCheckout: 'Checkout started',
  AddToCart: 'Added to cart',
  ViewContent: 'Viewed content',
  OrderCreated: 'Order created',
  OrderShipped: 'Order shipped',
  OrderDelivered: 'Order delivered',
  OrderCanceled: 'Order cancelled',
  OrderReturned: 'Order returned',
  CartAbandoned: 'Cart abandoned',
  QualifiedLead: 'Qualified lead',
  RatingProvided: 'Rating given',
  ReviewProvided: 'Review given',
};

/** A delivery deadline in words: 43200 → "12 hours", 2592000 → "30 days" */
export function describeTtl(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return 'Meta default';
  if (seconds % 86_400 === 0) {
    const d = seconds / 86_400;
    return `${d} day${d === 1 ? '' : 's'}`;
  }
  if (seconds % 3_600 === 0) {
    const h = seconds / 3_600;
    return `${h} hour${h === 1 ? '' : 's'}`;
  }
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} s`;
}
