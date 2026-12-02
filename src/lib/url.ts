// Validasi tautan barang online (dipakai client & server).

export const MAX_PRODUCT_URL_LENGTH = 1000;

/** Kembalikan URL ternormalisasi bila valid http/https, selain itu null. */
export function normalizeProductUrl(input: string | null | undefined): string | null {
  const raw = (input ?? "").trim();
  if (!raw || raw.length > MAX_PRODUCT_URL_LENGTH) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Nama situs singkat untuk ditampilkan, mis. "tokopedia.com". */
export function productUrlHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
