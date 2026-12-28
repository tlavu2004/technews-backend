import mongoose, { type ClientSession } from 'mongoose';
import Tag from '../tags/models/tag.model.js';
import Category from '../categories/models/category.model.js';
import { parseTags, tagName, taxonomyKey, TaxonomyError } from './names.js';

export async function attachCategory(id: unknown, session: ClientSession, previous?: mongoose.Types.ObjectId) {
  if (typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id)) throw new TaxonomyError(400, 'Invalid category ID.');
  if (previous?.equals(id)) {
    if (!await Category.exists({ _id: id }).session(session)) {
      throw new TaxonomyError(409, 'Choose a replacement for the missing category.');
    }
    return;
  }
  const category = await Category.findOneAndUpdate(
    { _id: id, isActive: { $ne: false } }, { $inc: { attachmentVersion: 1 } }, { session },
  );
  if (!category) throw new TaxonomyError(409, 'This category is unavailable.');
}

export async function attachTags(value: unknown, session: ClientSession, previous: mongoose.Types.ObjectId[] = []) {
  const existing = await Tag.find({ _id: { $in: previous } }).session(session);
  const retained = new Map(existing.map(tag => [taxonomyKey(tag.name), tag]));
  const names = new Map<string, string>();
  for (const rawName of parseTags(value)) {
    const key = taxonomyKey(rawName);
    names.set(key, retained.get(key)?.name ?? names.get(key) ?? tagName(rawName));
  }
  const unchanged = existing.length === previous.length && names.size === retained.size &&
    [...names.keys()].every(key => retained.has(key));
  if (unchanged) return previous;
  if (names.size > 10) throw new TaxonomyError(400, 'Choose at most 10 different tags.');
  if (existing.length !== new Set(previous.map(String)).size) {
    throw new TaxonomyError(409, 'Some original tags are missing. Save other changes separately or ask a manager to repair the post.');
  }

  const ids: mongoose.Types.ObjectId[] = [];
  for (const [nameKey, name] of names) {
    const original = retained.get(nameKey);
    if (original) {
      ids.push(original._id);
      continue;
    }
    const tag = await Tag.findOneAndUpdate(
      { nameKey, isActive: { $ne: false } }, { $inc: { attachmentVersion: 1 } }, { session },
    );
    if (tag) {
      ids.push(tag._id);
      continue;
    }
    if (await Tag.exists({ nameKey }).session(session)) throw new TaxonomyError(409, 'A selected tag is unavailable.');
    const slug = nameKey.replace(/ /g, '-');
    const occupied = await Tag.exists({ slug }).session(session);
    const id = new mongoose.Types.ObjectId();
    const created = new Tag({
      _id: id, name, nameKey, slug: occupied ? slug + '-' + id : slug, requiresPublication: true,
    });
    await created.save({ session });
    ids.push(created._id);
  }
  return ids;
}
