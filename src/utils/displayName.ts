export const DISPLAY_NAME_MAX_LENGTH = 200;
export const DISPLAY_NAME_PREVIEW_LENGTH = 40;

export function sanitizeDisplayName(value: string): string {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, DISPLAY_NAME_MAX_LENGTH);
}

export function truncateDisplayName(
  value: string,
  maxLength = DISPLAY_NAME_PREVIEW_LENGTH,
): string {
  const safeName = sanitizeDisplayName(value);
  return safeName.length > maxLength
    ? `${safeName.slice(0, Math.max(1, maxLength - 1))}…`
    : safeName;
}
