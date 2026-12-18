// The steps of the two buying journeys, in order, for Admin → Analytics →
// "Where people drop off". Recorded by components/funnel.ts (browser) and
// lib/services/funnel.ts (server) into the audits table with the step as the
// action. Only the step (and, for a failed payment, the card network's short
// reason code) is stored — never anything the person types.
// Safe to import from client or server.

export const SHOP_STEPS = [
  { key: "shop.product_viewed", label: "Viewed a product" },
  { key: "shop.cart_added", label: "Added to cart" },
  { key: "shop.checkout_started", label: "Opened checkout" },
  { key: "shop.details_entered", label: "Entered name & email" },
  { key: "shop.payment_shown", label: "Saw the payment form" },
  { key: "shop.payment_attempted", label: "Pressed Pay" },
  { key: "shop.paid", label: "Paid" },
] as const;

export const APP_STEPS = [
  { key: "signin.page_viewed", label: "Opened the sign-in page" },
  { key: "signin.provider_clicked", label: "Chose Google, Microsoft or Apple" },
  { key: "signin.succeeded", label: "Signed in" },
  { key: "subscription.viewed", label: "Opened the Subscription page" },
  { key: "subscription.card_form_opened", label: "Opened the card form" },
  { key: "subscription.card_attempted", label: "Pressed Subscribe" },
  { key: "subscription.started", label: "Subscribed" },
] as const;

/** Failures, shown with their reasons rather than as funnel steps. */
export const FAIL_STEPS = [
  { key: "shop.payment_failed", label: "Shop payment declined / failed" },
  { key: "subscription.card_failed", label: "Subscription card declined / failed" },
  { key: "signin.failed", label: "Sign-in failed" },
] as const;

export type FunnelStep =
  | (typeof SHOP_STEPS)[number]["key"]
  | (typeof APP_STEPS)[number]["key"]
  | (typeof FAIL_STEPS)[number]["key"];

export const FUNNEL_STEP_KEYS: ReadonlySet<string> = new Set([
  ...SHOP_STEPS.map((s) => s.key),
  ...APP_STEPS.map((s) => s.key),
  ...FAIL_STEPS.map((s) => s.key),
]);

/** Plain-English reasons for the codes Stripe and the sign-in flow report. */
export const FAIL_REASONS: Record<string, string> = {
  card_declined: "Card declined by the bank",
  generic_decline: "Card declined by the bank",
  insufficient_funds: "Not enough money on the card",
  lost_card: "Card reported lost",
  stolen_card: "Card reported stolen",
  expired_card: "Card has expired",
  incorrect_cvc: "Wrong security code (CVC)",
  incorrect_number: "Wrong card number",
  invalid_number: "Wrong card number",
  invalid_expiry_month: "Wrong expiry date",
  invalid_expiry_year: "Wrong expiry date",
  invalid_cvc: "Wrong security code (CVC)",
  incomplete_number: "Card number not finished",
  incomplete_cvc: "Security code not finished",
  incomplete_expiry: "Expiry date not finished",
  processing_error: "Bank processing error",
  authentication_required: "Bank approval (3-D Secure) needed",
  payment_intent_authentication_failure: "Bank approval (3-D Secure) failed or was cancelled",
  setup_intent_authentication_failure: "Bank approval (3-D Secure) failed or was cancelled",
  do_not_honor: "Card declined by the bank",
  fraudulent: "Blocked as possible fraud",
  card_not_supported: "Card type not supported",
  currency_not_supported: "Card can't pay in AUD",
  server_error: "Our server had a problem",
  network_error: "Connection dropped",
  cancelled: "Cancelled at the sign-in screen",
  oauth_error: "Sign-in provider error",
  oauth_failed: "Sign-in provider error",
  state_mismatch: "Sign-in timed out or opened in another browser",
  missing_code: "Sign-in was cancelled",
  access_denied: "Sign-in was cancelled",
  rate_limited: "Too many sign-in attempts",
  no_email: "Provider didn't share an email address",
  other: "Other / unknown",
};

/** Keeps only a known reason code (anything else becomes "other"). */
export function cleanReason(code: string | null | undefined): string {
  const c = (code ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 60);
  return c && FAIL_REASONS[c] ? c : "other";
}
