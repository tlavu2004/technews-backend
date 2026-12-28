export const taxonomyName = (name: string) => name.normalize('NFC').trim().replace(/\s+/gu, ' ');
export const taxonomyKey = (name: string) => taxonomyName(name).toLowerCase().normalize('NFC');

export class TaxonomyError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function tagName(value: unknown) {
  if (typeof value === 'string') {
    const name = taxonomyName(value);
    const length = Array.from(name).length;
    if (length >= 2 && length <= 40) return name;
  }
  throw new TaxonomyError(400, 'Each tag must have 2–40 characters.');
}

export function parseTags(value: unknown) {
  let items = value;
  if (typeof value === 'string') {
    try {
      items = JSON.parse(value);
    } catch {
      throw new TaxonomyError(400, 'Tags must be a JSON array of names.');
    }
  }
  if (!Array.isArray(items) || items.some(item => typeof item !== 'string')) {
    throw new TaxonomyError(400, 'Tags must be an array of names.');
  }
  return items;
}

export function taxonomyConflict(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error &&
    (error.code === 11000 || error.code === 112);
}
