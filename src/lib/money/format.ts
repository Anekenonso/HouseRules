/** Money is integer kobo / cents. Never float arithmetic for displayed exact net. */
export function formatNaira(kobo: number): string {
  if (!Number.isSafeInteger(kobo)) throw new Error("kobo must be a safe integer");
  const sign = kobo < 0 ? "-" : "";
  const abs = Math.abs(kobo);
  const naira = Math.floor(abs / 100);
  const rem = abs % 100;
  const grouped = naira.toLocaleString("en-NG");
  return rem === 0 ? `${sign}\u20A6${grouped}` : `${sign}\u20A6${grouped}.${String(rem).padStart(2, "0")}`;
}
export function formatUsd(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new Error("cents must be a safe integer");
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${Math.floor(abs / 100).toLocaleString("en-US")}.${String(abs % 100).padStart(2, "0")}`;
}
export interface ExitQuote { grossKobo: number; feeKobo: number; netKobo: number; expiresAt: string; }
export function exactNetExit(grossKobo: number, feeKobo: number, expiresAt: string): ExitQuote {
  if (!Number.isSafeInteger(grossKobo) || !Number.isSafeInteger(feeKobo)) throw new Error("amounts must be safe integers");
  if (grossKobo <= 0) throw new Error("gross must be positive");
  if (feeKobo < 0 || feeKobo >= grossKobo) throw new Error("fee must be below gross");
  if (Number.isNaN(Date.parse(expiresAt))) throw new Error("quote expiry must be a valid date");
  return { grossKobo, feeKobo, netKobo: grossKobo - feeKobo, expiresAt };
}
export function isQuoteExpired(quote: ExitQuote, now = new Date()): boolean {
  return now.getTime() >= Date.parse(quote.expiresAt);
}
export function quoteExpiryLabel(quote: ExitQuote, now = new Date()): string {
  return isQuoteExpired(quote, now) ? "Quote expired \u2014 get a fresh quote" : `Quote valid until ${new Date(quote.expiresAt).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" })}`;
}
