import type { mongo } from 'mongoose';
import { taxonomyKey } from '../src/modules/taxonomy/names.js';

export const up = async (db: mongo.Db) => {
  const tags = db.collection('tags');
  const updates = [];
  const seen = new Map<string, string>();
  for await (const { _id, name } of tags.find({}, { projection: { name: 1 } })) {
    if (typeof name !== 'string' || !taxonomyKey(name)) throw new Error('Invalid legacy tag: ' + _id);
    const nameKey = taxonomyKey(name);
    const prior = seen.get(nameKey);
    if (prior) throw new Error('Resolve duplicate taxonomy IDs before migrating: ' + prior + ', ' + _id);
    seen.set(nameKey, String(_id));
    updates.push({ updateOne: { filter: { _id }, update: { $set: { nameKey } } } });
  }
  if (updates.length) await tags.bulkWrite(updates);
  await tags.createIndex({ nameKey: 1 }, { unique: true, sparse: true });
};

export const down = async (db: mongo.Db) => {
  const tags = db.collection('tags');
  if (await tags.indexExists('nameKey_1')) await tags.dropIndex('nameKey_1');
  await tags.updateMany({}, { $unset: { nameKey: '' } });
};
