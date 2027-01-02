import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import cloudinary from 'cloudinary';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { PasswordResetMailer } from '../src/modules/auth/services/send-email.js';
import User from '../src/modules/users/models/user.model.js';
import Post from '../src/modules/posts/models/post.model.js';
import Category from '../src/modules/categories/models/category.model.js';
import Tag from '../src/modules/tags/models/tag.model.js';
import { up as migrateTagKeys } from '../migrations/20261228000000-normalize-tag-keys.js';
import Media from '../src/modules/media/models/avatar-upload.model.js';
import Notification from '../src/modules/notifications/models/notification.model.js';

test('Phase 1 HTTP contract against local MongoDB', async (t) => {
  delete process.env.MONGODB_URI;
  process.env.MONGODB_HOST = '127.0.0.1';
  process.env.MONGODB_DATABASE = 'technews_test_' + randomUUID().replaceAll('-', '');
  const jwtSecret = randomUUID();
  process.env.JWT_SECRET = jwtSecret;

  const sentCodes = new Map<string, string>();
  t.mock.method(PasswordResetMailer.prototype, 'sendCode', async (email: string, code: string) => {
    sentCodes.set(email, code);
  });

  const uploaded: cloudinary.UploadApiOptions[] = [];
  const destroyed: string[] = [];
  t.mock.method(cloudinary.v2.uploader, 'destroy', async (publicId: string) => {
    destroyed.push(publicId);
    return { result: 'ok' };
  });
  t.mock.method(cloudinary.v2.uploader, 'upload_stream', (
    options: cloudinary.UploadApiOptions,
    callback: (error: null, response: Pick<cloudinary.UploadApiResponse, 'secure_url' | 'public_id' | 'bytes'>) => void,
  ) => {
    uploaded.push(options);
    return new Writable({
      write(_data, _encoding, done) { done(); },
      final(done) {
        callback(null, {
          secure_url: `https://example.test/${uploaded.length}.png`,
          public_id: options.public_id ?? `test-image-${uploaded.length}`,
          bytes: 1,
        });
        done();
      },
    });
  });

  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  t.after(async () => {
    try {
      if (app) await mongoose.connection.dropDatabase();
    } finally {
      if (app) await app.close();
    }
  });
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  const host = await app.getUrl();
  const base = host + '/api/v1';

  async function request(
    method: string, url: string, expectedStatus: number | number[],
    { body, token }: { body?: FormData | Record<string, unknown>; token?: string } = {},
  ) {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    let payload: string | FormData | undefined;
    if (body instanceof FormData) {
      payload = body;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await fetch(base + url, { method, headers, body: payload });
    const data = await response.json();
    if (Array.isArray(expectedStatus)) {
      assert.ok(expectedStatus.includes(response.status), JSON.stringify(data));
    } else {
      assert.equal(response.status, expectedStatus, JSON.stringify(data));
    }
    return data;
  }

  const image = (field: string, type = 'image/png') => {
    const form = new FormData();
    form.append(field, new Blob(['fixture'], { type }), 'fixture.png');
    return form;
  };

  async function signup(name: string) {
    const identity = { username: name, email: name + '@example.test', password: 'test-password' };
    const result = await request('POST', '/auth/sign-up', 201, { body: identity });
    assert.equal(result.success, true);
    assert.equal((jwt.verify(result.token, jwtSecret) as jwt.JwtPayload).id, result.user._id);
    assert.equal('passwordHash' in result.user, false);
    return { ...result, identity };
  }

  const author = await signup('author');
  const other = await signup('reader');
  const manager = await signup('manager');
  const admin = await signup('admin');
  await User.updateOne({ _id: admin.user._id }, { role: 'ADMIN' });
  await User.updateOne({ _id: manager.user._id }, { role: 'MANAGER' });

  await t.test('public feed cursor orders tied posts and retains filters across writes', async () => {
    const category = await Category.create({ name: 'Feed fixture', slug: 'feed-fixture' });
    const createdAt = new Date('2025-06-01T00:00:00Z');
    async function post(overrides: Partial<{ createdAt: Date; isHidden: boolean; status: string; isDeleted: boolean }> = {}) {
      return Post.create({
        title: 'Cursor fixture', thumbnail: 'https://example.test/feed.png', content: 'Feed body',
        authorId: author.user._id, categoryId: category._id, createdAt, status: 'APPROVED', ...overrides,
      });
    }
    const oldest = await post();
    const hiddenLater = await post();
    const newest = await post();
    await post({ status: 'PENDING' });
    await post({ isDeleted: true });
    const body = { categoryIds: [String(category._id)] };
    const path = '/posts/search?sortType=desc&size=1';
    const first = await request('POST', path + '&cursor=', 200, { body, token: admin.token });
    assert.deepEqual(first.data.map((item: { _id: string }) => item._id), [String(newest._id)]);
    assert.equal(typeof first.nextCursor, 'string');

    await post({ createdAt: new Date('2025-06-02T00:00:00Z') });
    await Post.updateOne({ _id: hiddenLater._id }, { isHidden: true });
    const continuation = path + '&cursor=' + encodeURIComponent(first.nextCursor);
    const last = await request('POST', continuation, 200, { body });
    assert.deepEqual(last.data.map((item: { _id: string }) => item._id), [String(oldest._id)]);
    assert.equal(last.nextCursor, null);
    const empty = await request('POST', path + '&cursor=', 200, { body: { ...body, search: 'no matches' } });
    assert.deepEqual(empty.data, []);
    assert.equal(empty.nextCursor, null);
    const mismatch = await request('POST', continuation, 400, { body: { ...body, search: 'changed' } });
    assert.equal(mismatch.code, 'INVALID_FEED_CURSOR');
    await request('POST', path + '&cursor=invalid', 400, { body });
    await request('POST', path + '&cursor=&page=1', 400, { body });
    await request('POST', '/posts/search?sortType=desc&size=51&cursor=', 400, { body });
    const legacy = await request('POST', path + '&page=2', 200, { body });
    assert.equal(legacy.page, 2);
    assert.equal(legacy.totalItems, 3);
    assert.equal('nextCursor' in legacy, false);
    const ascendingPath = '/posts/search?sortType=asc&size=1&cursor=';
    const ascending = await request('POST', ascendingPath, 200, { body });
    assert.equal(ascending.data[0]._id, String(oldest._id));
    const nextAscending = ascendingPath + encodeURIComponent(ascending.nextCursor);
    const secondAscending = await request('POST', nextAscending, 200, { body });
    assert.equal(secondAscending.data[0]._id, String(newest._id));
    const lastAscending = await request('POST', ascendingPath + encodeURIComponent(secondAscending.nextCursor), 200, { body });
    assert.equal(lastAscending.data.length, 1);
    assert.equal(lastAscending.nextCursor, null);
    await request('POST', ascendingPath + encodeURIComponent(first.nextCursor), 400, { body });
    await Post.deleteMany({ categoryId: category._id });
    await category.deleteOne();
  });

  await t.test('v1 serves public, protected and streaming routes and retires the old prefix', async () => {
    await request('GET', '/categories', 200);
    await request('GET', '/notifications/stream', 401);
    const validation = await request('POST', '/users/avatar/upload-signature', 400, {
      ...author, body: { contentType: 'image/gif', sizeBytes: 1 },
    });
    assert.equal(validation.code, 'AVATAR_TYPE');

    const stream = await fetch(base + '/notifications/stream', {
      headers: { Authorization: 'Bearer ' + author.token },
      signal: AbortSignal.timeout(5000),
    });
    try {
      assert.equal(stream.status, 200);
      assert.match(stream.headers.get('content-type') ?? '', /^text\/event-stream/);
    } finally {
      await stream.body?.cancel();
    }

    for (const path of ['/categories', '/notifications/stream']) {
      const legacy = await fetch(host + '/api' + path);
      assert.equal(legacy.status, 404);
      await legacy.body?.cancel();
    }
  });

  await t.test('signin, token response and guard errors', async () => {
    await request('POST', '/auth/signup', 404);
    await request('POST', '/auth/signin', 404);
    await request('POST', '/auth/sign-in', 400);
    await request('POST', '/auth/sign-in', 400, { body: { ...author.identity, password: 'wrong' } });
    const signedIn = await request('POST', '/auth/sign-in', 200, { body: author.identity });
    assert.equal(signedIn.user._id, author.user._id);
    assert.ok(signedIn.user.lastLogin);
    assert.equal('passwordHash' in signedIn.user, false);
    const checked = await request('GET', '/auth/check-token', 200, signedIn);
    assert.equal(checked.user._id, author.user._id);
    const missing = await request('GET', '/auth/check-token', 401);
    assert.equal(missing.message, 'No token provided');
    const expired = jwt.sign({ id: author.user._id }, jwtSecret, { expiresIn: -1 });
    assert.equal((await request('GET', '/auth/check-token', 401, { token: expired })).isExpired, true);
    await request('POST', '/auth/reset-password', 400, {
      body: { email: author.identity.email, newPassword: 'new-password' },
    });
  });

  await t.test('authenticated password change revokes legacy and current tokens', async () => {
    const account = await signup('password-change');
    await User.collection.updateOne({ _id: new mongoose.Types.ObjectId(account.user._id) }, { $unset: { tokenVersion: 1 } });
    const legacy = jwt.sign({ id: account.user._id }, jwtSecret);
    await request('GET', '/auth/check-token', 200, { token: legacy });
    const path = '/users/change-password';
    const newPassword = 'changed-password';
    await request('POST', path, 401, { body: { currentPassword: account.identity.password, newPassword } });
    await request('POST', path, 400, { ...account, body: { currentPassword: 'wrong', newPassword } });
    await request('POST', path, 400, { ...account, body: { currentPassword: account.identity.password, newPassword: 'x'.repeat(73) } });
    await request('POST', path, 200, { ...account, body: { currentPassword: account.identity.password, newPassword } });
    assert.equal((await request('GET', '/auth/check-token', 401, account)).isExpired, true);
    await request('GET', '/auth/check-token', 401, { token: legacy });
    await request('POST', '/auth/sign-in', 400, { body: account.identity });
    const signin = await request('POST', '/auth/sign-in', 200, { body: { ...account.identity, password: newPassword } });
    const checked = await request('GET', '/auth/check-token', 200, signin);
    assert.equal('tokenVersion' in checked.user, false);
    assert.equal('passwordReset' in checked.user, false);
  });

  await t.test('password reset expires, limits attempts, and consumes a code atomically', async () => {
    const account = await signup('password-reset');
    const email = account.identity.email;
    const userFilter = { _id: account.user._id };
    const forgot = (value: string) => request('POST', '/auth/forgot-password', 200, { body: { email: value } });
    const reset = (code: string, newPassword: string, status: number | number[]) =>
      request('POST', '/auth/reset-password', status, { body: { email, code, newPassword } });
    const newPassword = 'reset-password';
    const unknown = await forgot('absent@example.test');
    assert.deepEqual(await forgot(email), unknown);
    assert.equal(sentCodes.has('absent@example.test'), false);
    const firstCode = sentCodes.get(email);
    assert.ok(firstCode);
    const stored = await User.findOne(userFilter).select('+passwordReset');
    assert.ok(stored);
    assert.ok(stored.passwordReset);
    assert.notEqual(stored.passwordReset.digest, firstCode);
    assert.equal(stored.passwordReset.expiresAt.getTime() - stored.passwordReset.issuedAt.getTime(), 600_000);
    await forgot(email);
    const reloaded = await User.findOne(userFilter).select('+passwordReset');
    assert.ok(reloaded?.passwordReset);
    assert.equal(reloaded.passwordReset.nonce, stored.passwordReset.nonce);

    await User.updateOne(userFilter, { $set: { 'passwordReset.expiresAt': new Date(0) } });
    await reset(firstCode, newPassword, 400);
    const reissue = async () => {
      await User.updateOne(userFilter, { $set: { 'passwordReset.issuedAt': new Date(0) } });
      await forgot(email);
      const code = sentCodes.get(email);
      assert.ok(code);
      return code;
    };
    const limitedCode = await reissue();
    const wrong = limitedCode === '000000' ? '000001' : '000000';
    await Promise.all(Array.from({ length: 7 }, () => reset(wrong, newPassword, 400)));
    const afterWrongAttempts = await User.findOne(userFilter).select('+passwordReset');
    assert.ok(afterWrongAttempts?.passwordReset);
    assert.equal(afterWrongAttempts.passwordReset.attempts, 5);
    await reset(limitedCode, newPassword, 400);

    const finalCode = await reissue();
    const passwords = ['reset-winner-one', 'reset-winner-two'];
    const results = await Promise.all(passwords.map(password => reset(finalCode, password, [200, 400])));
    assert.equal(results.filter(result => result.success).length, 1);
    const afterReset = await User.findOne(userFilter).select('+passwordReset');
    assert.ok(afterReset);
    assert.equal(afterReset.passwordReset, undefined);
    await reset(finalCode, newPassword, 400);
    await request('GET', '/auth/check-token', 401, account);
    await request('POST', '/auth/sign-in', 400, { body: account.identity });
    const signin = await request('POST', '/auth/sign-in', 200, {
      body: { email, password: passwords[results.findIndex(result => result.success)] },
    });
    await request('GET', '/auth/check-token', 200, signin);
  });

  let postId: string;
  await t.test('multipart, author access, and post creation in a MongoDB transaction', async () => {
    await request('POST', '/posts/uploads', 400);
    await request('POST', '/posts/uploads', 400, { body: image('image', 'text/plain') });
    const publicImage = await request('POST', '/posts/uploads', 200, { body: image('image') });
    assert.equal(publicImage.url, 'https://example.test/1.png');
    await request('POST', '/users/upload', 401, { body: image('upload') });
    const profileImage = await request('POST', '/users/upload', 200, {
      body: image('upload'), token: author.token,
    });
    assert.equal(profileImage.url, 'https://example.test/2.png');

    await request('GET', '/categories', 200);
    await request('GET', '/tags', 200);
    await request('POST', '/categories', 403, author);
    await request('POST', '/tags', 403, author);
    const category = await request('POST', '/categories', 201, {
      token: manager.token, body: { name: 'Backend', slug: 'backend', isActive: true },
    });
    const form = image('thumbnail');
    form.append('title', 'NestJS phase one');
    form.append('content', 'Searchable integration fixture');
    form.append('categoryId', category.data._id);
    form.append('tags', '["Migration"]');
    const created = await request('POST', '/posts', 201, { body: form, token: author.token });
    postId = created.data._id;
    assert.equal(created.data.thumbnail, 'https://example.test/3.png');
    assert.equal(created.data.status, 'PENDING');

    await request('PUT', '/posts/' + postId, 403, { body: image('thumbnail'), token: other.token });
    assert.equal(uploaded.length, 3);
    const updated = await request('PUT', '/posts/' + postId, 200, {
      body: image('thumbnail'), token: author.token,
    });
    assert.equal(updated.data.thumbnail, 'https://example.test/4.png');
    assert.equal(updated.data.thumbnailPublicId, undefined);
    const committedUpload = uploaded.at(2);
    assert.ok(committedUpload);
    const previous = await Media.findOne({ publicId: committedUpload.public_id });
    assert.equal(previous?.state, 'deleted');
    assert.ok(previous?.deletedAt && previous?.purgeAfter);
    assert.equal(previous.purgeAfter.getTime() - previous.deletedAt.getTime(), 30 * 86_400_000);
    assert.deepEqual(destroyed, []);
    const root = process.env.CLOUDINARY_MEDIA_ROOT?.trim() || 'technews/local';
    const folders = [
      root + '/posts/inline', root + '/users/' + author.user._id + '/avatar',
      root + '/posts/thumbnails', root + '/posts/thumbnails',
    ];
    assert.deepEqual(uploaded.map(options => options.asset_folder), folders);
    uploaded.forEach((options, index) => assert.ok(options.public_id?.startsWith(folders[index] + '/')));
  });

  await t.test('taxonomy validation, availability, and public popularity', async () => {
    const path = '/posts/' + postId;
    await request('GET', '/tags/manage', 401);
    await request('GET', '/categories/manage', 403, author);
    await request('GET', '/tags/manage', 200, manager);
    const hiddenCategory = await request('POST', '/categories', 201, {
      ...manager, body: { name: 'Hidden category', slug: 'hidden-category', isActive: false },
    });
    const category = await Category.findOne({ slug: 'backend' }).orFail();
    const tag = (await request('POST', '/tags', 201, {
      ...manager, body: { name: '  Cà   phê  ', slug: 'ca-phe' },
    })).data;
    await request('POST', '/tags', 409, { ...manager, body: { name: 'CA\u0300 PHÊ', slug: 'an-unused-slug' } });
    await request('POST', '/tags', 400, { ...manager, body: { name: 'X', slug: 'one-letter' } });
    await request('PUT', path, 409, { ...author, body: { categoryId: hiddenCategory.data._id } });
    await request('PUT', path, 409, { ...author, body: { categoryId: new mongoose.Types.ObjectId() } });
    for (const tags of ['x', ['X'], ['a'.repeat(41)], Array.from({ length: 11 }, (_, i) => 'tag-' + i)]) {
      await request('PUT', path, 400, { ...author, body: { tags } });
    }
    const input = new FormData();
    input.append('tags', JSON.stringify(['Cà phê', 'CA\u0300  PHÊ', 'Foo, Bar', 'a'.repeat(40)]));
    const updated = await request('PUT', path, 200, { ...author, body: input });
    assert.equal(updated.data.tagsId.length, 3);
    assert.equal(updated.data.tagsId[0], tag._id);
    const commaTag = await Tag.findOne({ name: 'Foo, Bar' }).orFail();
    assert.equal((await request('GET', '/tags', 200)).data.some(item => item._id === String(commaTag._id)), false);

    const popular = await Post.create({
      title: 'Taxonomy count fixture', content: 'Content', thumbnail: 'https://example.test/taxonomy.png',
      authorId: author.user._id, categoryId: category._id,
      tagsId: [commaTag._id, commaTag._id], status: 'APPROVED',
    });
    try {
      const snapshot = await request('GET', '/tags', 200);
      assert.equal(snapshot.data.find(item => item._id === String(commaTag._id)).publicPostCount, 1);
      assert.equal((await request('GET', '/categories', 200)).data.find(item => item.slug === 'backend').publicPostCount, 1);
      await Post.updateOne({ _id: popular._id }, { isHidden: true });
      assert.equal((await request('GET', '/tags', 200)).data.some(item => item._id === String(commaTag._id)), false);
      await request('DELETE', '/tags/' + commaTag._id, 409, manager);
      await request('DELETE', '/categories/' + category._id, 409, manager);
      await request('PUT', '/tags/' + tag._id, 200, { ...manager, body: { isActive: false } });
      await request('PUT', '/categories/' + category._id, 200, { ...manager, body: { isActive: false } });
      assert.equal((await request('GET', '/tags', 200)).data.some(item => item._id === tag._id), false);
      assert.equal((await request('GET', '/categories/manage', 200, manager)).data.find(item => item.slug === 'backend').isActive, false);
      const retained = await request('PUT', path, 200, { ...author, body: { categoryId: category._id } });
      assert.deepEqual(retained.data.tagsId, updated.data.tagsId);
      await request('PUT', path, 200, { ...author, body: { tags: [] } });
      await request('PUT', path, 409, { ...author, body: { tags: ['Cà phê'] } });
      await request('PUT', '/categories/' + category._id, 200, { ...manager, body: { isActive: true } });
    } finally {
      await popular.deleteOne();
    }
    await request('DELETE', '/tags/' + commaTag._id, 200, manager);
    await request('DELETE', '/categories/' + hiddenCategory.data._id, 200, manager);
  });

  await t.test('concurrent post assignments use one normalized tag', async () => {
    const category = await Category.findOne({ slug: 'backend' }).orFail();
    const otherPost = await Post.create({
      title: 'Concurrent taxonomy fixture', content: 'Content',
      thumbnail: 'https://example.test/concurrent.png', authorId: other.user._id,
      categoryId: category._id,
    });
    try {
      const results = await Promise.all([
        request('PUT', '/posts/' + postId, [200, 409], { ...author, body: { tags: ['Concurrent Tag'] } }),
        request('PUT', '/posts/' + otherPost._id, [200, 409], { ...other, body: { tags: [' concurrent   TAG '] } }),
      ]);
      assert.ok(results.some(result => result.success));
      const retried = await request('PUT', '/posts/' + otherPost._id, 200, {
        ...other, body: { tags: ['CONCURRENT TAG'] },
      });
      const records = await Tag.find({ nameKey: 'concurrent tag' });
      assert.equal(records.length, 1);
      assert.deepEqual(retried.data.tagsId, [String(records[0]._id)]);
    } finally {
      await otherPost.deleteOne();
      await request('PUT', '/posts/' + postId, 200, { ...author, body: { tags: [] } });
      await Tag.deleteOne({ nameKey: 'concurrent tag' });
    }
  });

  await t.test('tag migration preserves IDs and refuses normalized collisions before writing', async () => {
    const legacy = await Tag.collection.insertOne({ name: '  Legacy   Café  ', slug: 'legacy-cafe' });
    const duplicate = await Tag.collection.insertOne({ name: 'LEGACY CAFE\u0301', slug: 'legacy-cafe-alt' });
    await assert.rejects(migrateTagKeys(mongoose.connection.db!), /Resolve duplicate taxonomy IDs/);
    assert.equal((await Tag.collection.findOne({ _id: legacy.insertedId }))?.nameKey, undefined);
    await Tag.collection.deleteOne({ _id: duplicate.insertedId });
    await migrateTagKeys(mongoose.connection.db!);
    assert.equal((await Tag.collection.findOne({ _id: legacy.insertedId }))?.nameKey, 'legacy café');
    await Tag.collection.deleteOne({ _id: legacy.insertedId });
  });

  await t.test('post thumbnail lifecycle retains replaced images and tracks abandoned uploads', async () => {
    const invalidCreate = image('thumbnail');
    invalidCreate.append('title', 'Incomplete');
    await request('POST', '/posts', 400, { ...author, body: invalidCreate });
    const failedCreateUpload = uploaded.at(-1);
    assert.ok(failedCreateUpload);
    assert.equal((await Media.findOne({ publicId: failedCreateUpload.public_id }))?.state, 'pending');

    const before = (await request('GET', '/posts/' + postId, 200, author)).data.thumbnail;
    const invalidUpdate = image('thumbnail');
    invalidUpdate.append('categoryId', 'not-an-object-id');
    await request('PUT', '/posts/' + postId, 400, { ...author, body: invalidUpdate });
    const failedUpdateUpload = uploaded.at(-1);
    assert.ok(failedUpdateUpload);
    assert.equal((await Media.findOne({ publicId: failedUpdateUpload.public_id }))?.state, 'pending');
    assert.equal((await request('GET', '/posts/' + postId, 200, author)).data.thumbnail, before);

    const previousUpload = uploaded.at(3);
    assert.ok(previousUpload);
    const previousPublicId = previousUpload.public_id;
    const replacement = await request('PUT', '/posts/' + postId, 200, { ...author, body: image('thumbnail') });
    assert.equal((await Media.findOne({ publicId: previousPublicId }))?.state, 'deleted');
    assert.deepEqual(destroyed, []);
    assert.equal(replacement.data.thumbnail, 'https://example.test/' + uploaded.length + '.png');
    assert.equal((await request('GET', '/posts/' + postId, 200, author)).data.thumbnail, replacement.data.thumbnail);
  });

  await t.test('post visibility, moderation, and ownership', async () => {
    const path = '/posts/' + postId;
    const searchPath = '/posts/search?size=5&page=1';
    const body = { search: 'integration fixture', status: ['PENDING'] };
    const anonymousSearch = await request('POST', searchPath, 200, { body });
    assert.equal(anonymousSearch.totalPosts, 0);
    const ownSearch = await request('POST', searchPath, 200, { ...author, body });
    assert.equal(ownSearch.totalPosts, 1);
    assert.equal(ownSearch.data[0]._id, postId);
    assert.equal(ownSearch.data[0].authorId._id, author.user._id);
    assert.equal(ownSearch.data[0].categoryId.slug, 'backend');

    await request('GET', path, 404);
    await request('GET', path, 404, other);
    assert.equal((await request('GET', path, 200, author)).data.title, 'NestJS phase one');
    await request('GET', path + '/comments', 404);
    await request('GET', path + '/comments', 200, author);
    await request('POST', '/comments', 404, { ...other, body: { postId, content: 'Comment' } });
    await request('PATCH', path + '/view', 404);
    await request('PATCH', path + '/upvote', 404, other);
    await request('PATCH', path + '/bookmark', 404, other);
    await request('DELETE', path, 403, other);
    await request('DELETE', '/posts', 403, { ...other, body: { postIds: [postId] } });

    await request('GET', '/posts/pending', 401);
    await request('GET', '/posts/pending', 403, other);
    await request('GET', '/posts/metrics', 401);
    await request('GET', '/posts/metrics', 403, other);
    assert.equal((await request('GET', '/posts/pending', 200, manager)).data[0]._id, postId);
    const metrics = await request('GET', '/posts/metrics', 200, manager);
    assert.equal(metrics.totalPendingPosts, 1);
    assert.equal(metrics.success, true);

    await request('POST', path + '/approve', 403, other);
    await request('POST', path + '/reject', 403, other);
    await request('PATCH', path + '/status', 403, { ...other, body: { status: 'APPROVED' } });
    await request('POST', path + '/reject', 400, manager);
    const version = async () => (await request('GET', path + '/working-copy', 200, manager)).data.reviewVersion;
    const beforeEdit = await version();
    await request('PUT', path, 200, { ...author, body: { title: 'NestJS phase one', reviewVersion: beforeEdit } });
    await request('PUT', path, 409, { ...author, body: { title: 'Obsolete', reviewVersion: beforeEdit } });
    await request('PATCH', path + '/status', 409, {
      ...manager, body: { status: 'REJECTED', reason: 'Outdated', reviewVersion: beforeEdit },
    });
    const original = await version();
    assert.notEqual(original, beforeEdit);
    await request('POST', path + '/approve', 409, manager);
    const rejected = await request('POST', path + '/reject', 200, {
      ...manager, body: { reviewVersion: original, reason: 'Needs sources' },
    });
    assert.equal(rejected.data.rejectionReason, 'Needs sources');
    const stale = { ...manager, body: { reviewVersion: original } };
    await request('POST', path + '/approve', 409, stale);
    await request('POST', path + '/resubmit', 200, author);
    await request('POST', path + '/approve', 409, stale);
    const decision = { ...manager, body: { reviewVersion: await version() } };
    const approved = await request('POST', path + '/approve', 200, decision);
    assert.ok(approved.data.publishedAt);
    await request('POST', path + '/approve', 409, decision);
    assert.equal(approved.data.status, 'APPROVED');
    assert.equal(approved.data.rejectionReason, undefined);
    assert.deepEqual((await request('GET', '/posts/pending', 200, manager)).data, []);
    await request('GET', path, 200);
    assert.equal((await request('PATCH', path + '/view', 200)).post.views, 1);
    await request('PATCH', path + '/upvote', 200, other);
    await request('PATCH', path + '/bookmark', 200, other);

    const commentRequest = { ...other, body: { postId, content: 'Comment' } };
    const comment = (await request('POST', '/comments', 201, commentRequest)).data;
    const postAfterDeleteFailure = await Post.findById(postId);
    assert.ok(postAfterDeleteFailure);
    assert.equal(postAfterDeleteFailure.totalCommentsCount, 1);
    const commentPath = '/comments/' + comment._id;
    await request('PUT', commentPath, 404, { ...author, body: { content: 'Unauthorized' } });
    await request('PUT', commentPath, 200, { ...other, body: { content: 'Edited' } });
    await request('DELETE', commentPath, 404, author);
    const notificationsPath = '/notifications/' + author.user._id;
    await request('GET', notificationsPath, 403, other);
    await request('GET', notificationsPath, 403, manager);
    assert.equal((await request('GET', notificationsPath, 200, author)).data.length, 1);
    await request('POST', '/notifications', 403, other);

    const failUpdate = t.mock.method(Post, 'updateOne', () => { throw Error('Test rollback'); });
    try {
      await request('DELETE', commentPath, 500, manager);
    } finally {
      failUpdate.mock.restore();
    }
    const postAfterFailedDelete = await Post.findById(postId);
    assert.ok(postAfterFailedDelete);
    assert.equal(postAfterFailedDelete.totalCommentsCount, 1);
    assert.equal(await Notification.countDocuments({ commentId: comment._id }), 1);
    assert.equal((await request('GET', '/comments', 200)).data[0]._id, comment._id);

    await request('DELETE', commentPath, 200, manager);
    await request('DELETE', commentPath, 404, manager);
    const postAfterDelete = await Post.findById(postId);
    assert.ok(postAfterDelete);
    assert.equal(postAfterDelete.totalCommentsCount, 0);
    assert.equal((await request('GET', notificationsPath, 200, author)).data.length, 0);
    await request('POST', '/comments', 201, commentRequest);
    assert.equal((await request('GET', '/comments', 200)).data.length, 1);

    const edited = await request('PUT', path, 200, {
      ...author, body: { title: 'Updated article', status: 'APPROVED', authorId: other.user._id },
    });
    assert.equal(edited.data.status, 'PENDING');
    assert.equal(edited.data.authorId, author.user._id);
    const firstRevisionId = edited.data.revisionId;
    assert.ok(firstRevisionId);
    assert.equal((await request('GET', '/comments', 200)).data.length, 1);
    const live = (await request('GET', path, 200)).data;
    assert.equal(live.title, 'NestJS phase one');
    assert.equal(live.revision, undefined);
    await request('GET', path + '/working-copy', 401);
    await request('GET', path + '/working-copy', 404, other);
    assert.equal((await request('GET', path + '/working-copy', 200, author)).data.title, 'Updated article');
    const queue = await request('POST', searchPath, 200, { ...manager, body: { reviewMode: true, status: 'PENDING', search: 'Updated article' } });
    assert.equal(queue.data[0].revisionId, firstRevisionId);
    const ownCopies = await request('POST', searchPath, 200, { ...author, body: { workingCopies: true, authorId: author.user._id, status: 'PENDING' } });
    assert.equal(ownCopies.data[0].revisionId, firstRevisionId);

    await request('POST', path + '/reject', 200, { ...manager, body: { revisionId: firstRevisionId, reason: 'Add a source' } });
    assert.equal((await request('GET', path, 200)).data.title, live.title);
    await request('POST', path + '/resubmit', 404, { ...manager, body: { revisionId: firstRevisionId } });
    const resubmitted = await request('POST', path + '/resubmit', 200, { ...author, body: { revisionId: firstRevisionId } });
    const nextRevisionId = resubmitted.data.revisionId;
    assert.notEqual(nextRevisionId, firstRevisionId);
    await request('POST', path + '/approve', 409, { ...manager, body: { revisionId: firstRevisionId } });

    const reviewerEdit = await request('PUT', path, 200, { ...manager, body: {
      editRevisionId: nextRevisionId, title: 'Reviewer edit',
    } });
    const reviewerRevisionId = reviewerEdit.data.revisionId;
    assert.equal((await request('GET', path + '/working-copy', 200, manager)).data.approvalEligibility, 'OTHER_REVIEWER_REQUIRED');
    await request('POST', path + '/approve', 403, { ...manager, body: { revisionId: reviewerRevisionId, reason: 'Self review' } });
    const published = await request('POST', path + '/approve', 200, { ...admin, body: { revisionId: reviewerRevisionId } });
    assert.equal(published.data.publishedAt, approved.data.publishedAt);
    assert.equal((await request('GET', path, 200)).data.title, 'Reviewer edit');
    assert.equal((await request('GET', path + '/working-copy', 200, author)).data.revisionId, undefined);

    const soloEdit = await request('PUT', path, 200, { ...manager, body: { title: 'Sole reviewer edit' } });
    await User.updateOne({ _id: admin.user._id }, { role: 'USER' });
    try {
      assert.equal((await request('GET', path + '/working-copy', 200, manager)).data.approvalEligibility, 'REASON_REQUIRED');
      const soloRevisionId = soloEdit.data.revisionId;
      await request('POST', path + '/approve', 400, { ...manager, body: { revisionId: soloRevisionId } });
      await request('POST', path + '/approve', 200, { ...manager, body: { revisionId: soloRevisionId, reason: 'Only available reviewer' } });
      const latest = (await request('GET', path + '/moderation-history', 200, author)).data.at(-1);
      assert.equal(latest.action, 'SELF_APPROVED');
      assert.equal(latest.reason, 'Only available reviewer');
      assert.equal(latest.revisionId, soloRevisionId);
    } finally {
      await User.updateOne({ _id: admin.user._id }, { role: 'ADMIN' });
    }
  });

  await t.test('emergency visibility preserves the revision and requires a reviewer reason', async () => {
    const path = '/posts/' + postId;
    const action = path + '/emergency-visibility';
    const hide = { hidden: true, reason: 'Check publication rights' };
    const live = (await request('GET', path, 200)).data;
    const revised = await request('PUT', path, 200, { ...author, body: { title: 'Review while hidden' } });
    const revisionId = revised.data.revisionId;
    assert.ok(revisionId);
    await request('PATCH', action, 401, { body: hide });
    await request('PATCH', action, 403, { ...author, body: hide });
    await request('PATCH', action, 400, { ...manager, body: { ...hide, reason: '  ' } });

    const hidden = await request('PATCH', action, 200, { ...manager, body: hide });
    assert.equal(hidden.data.isHidden, true);
    assert.equal(hidden.data.revisionId, revisionId);
    await request('PATCH', action, 409, { ...manager, body: hide });
    await request('GET', path, 404);
    await request('GET', path, 404, other);
    await request('GET', path + '/comments', 404, other);
    await request('POST', '/comments', 404, { ...other, body: { postId, content: 'Hidden comment' } });
    await request('PATCH', path + '/view', 404);
    await request('PATCH', path + '/upvote', 404, other);
    await request('PATCH', path + '/bookmark', 404, author);
    const publicSearch = await request('POST', '/posts/search', 200, { body: { search: live.title } });
    assert.equal(publicSearch.data.some(post => post._id === postId), false);
    const hiddenSearch = await request('POST', '/posts/search', 200, { ...manager, body: { reviewMode: true, hiddenOnly: true } });
    assert.equal(hiddenSearch.data.find(post => post._id === postId).revisionId, revisionId);
    assert.equal((await request('GET', path, 200, author)).data.title, live.title);

    const approved = await request('POST', path + '/approve', 200, { ...manager, body: { revisionId } });
    assert.equal(approved.data.isHidden, true);
    await request('GET', path, 404);
    await request('PATCH', action, 400, { ...admin, body: { hidden: false, reason: '' } });
    await request('PATCH', action, 200, { ...admin, body: { hidden: false, reason: 'Publication rights confirmed' } });
    assert.equal((await request('GET', path, 200)).data.title, 'Review while hidden');
    assert.equal((await request('GET', path + '/comments', 200)).data.length, 1);

    const { data: history } = await request('GET', path + '/moderation-history', 200, author);
    assert.deepEqual(history.slice(-3).map(entry => entry.action), ['EMERGENCY_HIDDEN', 'APPROVED', 'EMERGENCY_RESTORED']);
    assert.equal(history.at(-3).reason, hide.reason);
    assert.equal(history.at(-1).actorId, admin.user._id);
    assert.equal(history.at(-1).reason, 'Publication rights confirmed');
  });

  await t.test('follow delivers one recipient notification and rolls back on write failure', async () => {
    const actor = await signup('follow-actor');
    const recipient = await signup('follow-recipient');
    const actorId = actor.user._id;
    const recipientId = recipient.user._id;
    const followPath = `/users/${recipientId}/follow`;
    const inboxPath = `/notifications/${recipientId}`;

    const verifyRelationship = async (exists: boolean) => {
      const follower = await User.findById(actorId);
      const followed = await User.findById(recipientId);
      assert.ok(follower && followed);
      assert.equal(follower.following.filter(id => id.equals(recipientId)).length, exists ? 1 : 0);
      assert.equal(followed.followers.filter(id => id.equals(actorId)).length, exists ? 1 : 0);
    };

    await request('POST', followPath, 401);
    await request('POST', `/users/${actorId}/follow`, 400, actor);

    const failWrite = t.mock.method(Notification.prototype, 'save', () => {
      throw new Error('Test follow notification rollback');
    });
    try {
      await request('POST', followPath, 500, actor);
    } finally {
      failWrite.mock.restore();
    }
    await verifyRelationship(false);
    assert.equal((await request('GET', inboxPath, 200, recipient)).data.length, 0);

    assert.equal((await request('POST', followPath, 200, actor)).message, 'User followed successfully');
    await verifyRelationship(true);
    const { data: inbox } = await request('GET', inboxPath, 200, recipient);
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].type, 'FOLLOW');
    assert.equal(inbox[0].message, 'User follow-actor started following you.');
    assert.equal(inbox[0].url, `/user/${actorId}`);
    assert.equal(inbox[0].isRead, false);
    await request('GET', inboxPath, 403, actor);
    await request('POST', '/notifications', 403, actor);

    assert.equal((await request('POST', followPath, 200, actor)).message, 'User unfollowed successfully');
    await verifyRelationship(false);
    const afterUnfollow = (await request('GET', inboxPath, 200, recipient)).data;
    assert.equal(afterUnfollow.length, 1);
    assert.equal(afterUnfollow[0]._id, inbox[0]._id);
  });

  await t.test('only admins can permanently clear older media settings changes', async () => {
    const settings = '/users/media/settings';
    const history = settings + '/history';
    await request('DELETE', history, 401);
    await request('DELETE', history, 403, author);
    await request('DELETE', history, 403, manager);

    const empty = await request('DELETE', history, 200, admin);
    assert.deepEqual(empty.data, { retentionDays: 30, history: [] });
    const first = await request('PATCH', settings, 200, { ...admin, body: { retentionDays: 31 } });
    assert.equal(first.data.history.length, 1);
    assert.deepEqual((await request('DELETE', history, 200, admin)).data, first.data);

    await request('PATCH', settings, 200, { ...admin, body: { retentionDays: 32 } });
    const before = await request('PATCH', settings, 200, { ...admin, body: { retentionDays: 33 } });
    assert.equal(before.data.history.length, 3);
    const expected = { retentionDays: 33, history: before.data.history.slice(-1) };
    assert.deepEqual((await request('DELETE', history, 200, admin)).data, expected);
    assert.deepEqual((await request('GET', settings, 200, admin)).data, expected);
    assert.deepEqual((await request('DELETE', history, 200, admin)).data, expected);
  });

  await t.test('administration is restricted to ADMIN and users own their profiles', async () => {
    const otherPath = '/users/' + other.user._id;
    await request('PUT', otherPath, 403, { ...author, body: { username: 'reader' } });
    await request('PUT', otherPath, 200, { ...other, body: { username: 'reader' } });
    await request('GET', '/users/manage-accounts', 403, other);
    await request('GET', '/users/manage-accounts', 403, manager);
    await request('GET', '/users/manage-accounts', 200, admin);
    await request('PATCH', otherPath + '/toggle-role', 403, manager);
    await request('PATCH', otherPath + '/toggle-ban', 403, manager);
    const promoted = await request('PATCH', otherPath + '/toggle-role', 200, admin);
    assert.equal(promoted.user.role, 'MANAGER');
    await request('PATCH', otherPath + '/toggle-ban', 200, admin);
    await request('GET', '/posts/pending', 403, other);
    await request('DELETE', otherPath, 403, manager);
    await request('DELETE', '/users/' + admin.user._id, 403, admin);
    await request('GET', '/users/statistics', 403, manager);
    const adminStats = await request('GET', '/users/statistics', 200, admin);
    assert.equal(adminStats.data.userStats.admin, 1);
  });
});
