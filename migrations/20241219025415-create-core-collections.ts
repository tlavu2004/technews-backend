import type { mongo } from 'mongoose';
import createCollections from './helpers/createCollections.js';
import insertUsers from './helpers/insertUsers.js';
import insertCategories from './helpers/insertCategories.js';
import insertTags from './helpers/insertTags.js';
import insertPosts from './helpers/insertPosts.js';
import insertComments from './helpers/insertComments.js';

export const up = async (db: mongo.Db) => {
  await createCollections(db);

  const insertedUsers = await insertUsers(db);
  console.log(`${insertedUsers.insertedCount} users have been inserted into the database.`);

  const insertedCategories = await insertCategories(db);
  console.log(`${insertedCategories.insertedCount} categories have been inserted into the database.`);

  const insertedTags = await insertTags(db);
  console.log(`${insertedTags.insertedCount} tags have been inserted into the database.`);

  const insertedPosts = await insertPosts(db, insertedUsers, insertedCategories, insertedTags);
  console.log(`${insertedPosts.insertedCount} posts have been inserted into the database.`);

  const insertedComments = await insertComments(db, insertedUsers, insertedPosts);
  console.log(`${insertedComments.insertedCount} comments have been inserted into the database.`);
};

export const down = async (db: mongo.Db) => {
  // Preserve the legacy accounts collection and its records.
  const seedCollections = ['comments', 'posts', 'tags', 'categories', 'users'];
  for (const name of seedCollections) {
    try {
      await db.dropCollection(name);
    } catch (error) {
      // An earlier rollback attempt may have already dropped this collection.
      if (!(error instanceof Error) || !('code' in error) || error.code !== 26) {
        throw error;
      }
    }
  }
};
