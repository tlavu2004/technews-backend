import mongoose from 'mongoose';
import { reply, type InputBody } from '../../common/http.js';
import Post, { publicPostFilter } from '../posts/models/post.model.js';
import Category from '../categories/models/category.model.js';
import Tag from '../tags/models/tag.model.js';
import { tagName, taxonomyConflict, TaxonomyError, taxonomyKey, taxonomyName } from './names.js';

type Kind = 'tag' | 'category';
type TaxonomyDocument = { name: string; slug: string; isActive: boolean; requiresPublication?: boolean };
const models: Record<Kind, mongoose.Model<TaxonomyDocument>> = {
  tag: Tag as mongoose.Model<TaxonomyDocument>,
  category: Category as mongoose.Model<TaxonomyDocument>,
};
const failure = (status: number, message: string) => reply(status, { success: false, message });

export async function listTaxonomy(kind: Kind, management = false) {
  const model = models[kind];
  try {
    const documents = await model.find(management ? {} : { isActive: { $ne: false } })
      .select(kind === 'tag' ? '_id name slug isActive +requiresPublication' : '_id name slug isActive').lean();
    if (management || !documents.length) {
      return reply(200, { success: true, data: documents.map(({ _id, name, slug, isActive }) =>
        ({ _id, name, slug, isActive: isActive !== false })) });
    }

    const field = kind === 'tag' ? 'tagsId' : 'categoryId';
    const counts = await Post.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { ...publicPostFilter, [field]: { $in: documents.map(item => item._id) } } },
      { $project: { taxonomy: kind === 'tag' ? { $setUnion: ['$tagsId', []] } : '$categoryId' } },
      { $unwind: '$taxonomy' },
      { $group: { _id: '$taxonomy', count: { $sum: 1 } } },
    ]);
    const byId = new Map(counts.map(({ _id, count }) => [String(_id), count]));
    const data = documents.flatMap(item => {
      const { _id, name, slug } = item;
      const publicPostCount = byId.get(String(_id)) ?? 0;
      return 'requiresPublication' in item && item.requiresPublication && !publicPostCount
        ? [] : [{ _id, name, slug, isActive: true, publicPostCount }];
    });
    return reply(200, { success: true, data });
  } catch (error) {
    console.error(error);
    return failure(500, 'Could not load taxonomy.');
  }
}

export async function saveTaxonomy(kind: Kind, body: InputBody, id?: string) {
  const model = models[kind];
  if (id !== undefined && !mongoose.isObjectIdOrHexString(id)) return failure(400, 'Invalid taxonomy ID.');

  try {
    const fields: Record<string, string | boolean> = {};
    if (body.name !== undefined || !id) {
      if (kind === 'tag') fields.name = tagName(body.name);
      else if (typeof body.name === 'string' && taxonomyName(body.name)) fields.name = taxonomyName(body.name);
      else return failure(400, 'Enter a category name.');
    }
    if (body.slug !== undefined || !id) {
      if (typeof body.slug !== 'string' || !body.slug.trim()) return failure(400, 'Enter a slug.');
      fields.slug = body.slug.trim();
    }
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== 'boolean') return failure(400, 'isActive must be a boolean.');
      fields.isActive = body.isActive;
    }
    if (kind === 'tag' && typeof fields.name === 'string') fields.nameKey = taxonomyKey(fields.name);
    if (!Object.keys(fields).length) return failure(400, 'Supply at least one taxonomy field.');

    const document = id
      ? await model.findByIdAndUpdate(id, { $set: fields }, { new: true, runValidators: true })
      : await model.create(fields);
    if (!document) return failure(404, 'Taxonomy item not found.');
    const { _id, name, slug, isActive } = document;
    return reply(id ? 200 : 201, { success: true, data: { _id, name, slug, isActive } });
  } catch (error) {
    if (error instanceof TaxonomyError) return failure(error.status, error.message);
    if (taxonomyConflict(error)) return failure(409, 'This name or slug is already in use. Reload and retry.');
    console.error(error);
    return failure(500, 'Could not save taxonomy.');
  }
}

export async function deleteTaxonomy(kind: Kind, id: string) {
  const model = models[kind];
  if (!mongoose.isObjectIdOrHexString(id)) return failure(400, 'Invalid taxonomy ID.');
  const field = kind === 'tag' ? 'tagsId' : 'categoryId';
  try {
    return await mongoose.connection.transaction(async session => {
      // Attachment writes touch this same document, so MongoDB retries a conflicting delete.
      const item = await model.findByIdAndDelete(id, { session });
      if (!item) return failure(404, 'Taxonomy item not found.');
      if (await Post.exists({ $or: [{ [field]: id }, { ['revision.' + field]: id }] }).session(session)) {
        throw new TaxonomyError(409, 'This item is used by a post or revision. Disable it instead.');
      }
      return reply(200, { success: true, message: 'Taxonomy item deleted.' });
    });
  } catch (error) {
    if (error instanceof TaxonomyError) return failure(error.status, error.message);
    console.error(error);
    return failure(500, 'Could not delete taxonomy.');
  }
}
