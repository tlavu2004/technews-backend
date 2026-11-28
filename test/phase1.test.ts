import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import cloudinary from 'cloudinary';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import User from '../src/models/userModel.js';

test('Phase 1 HTTP contract against local MongoDB', async (t) => {
  const port = Number(process.env.MONGO_LOCAL_PORT || 27017);
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${port}/?replicaSet=rs0&directConnection=true`;
  process.env.MONGODB_DATABASE_NAME = 'technews_test_' + randomUUID().replaceAll('-', '');
  process.env.JWT_SECRET = randomUUID();

  const uploaded: cloudinary.UploadApiOptions[] = [];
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
          public_id: options.public_id,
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
  const base = (await app.getUrl()) + '/api';

  async function request(
    method: string, url: string, expectedStatus: number,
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
    assert.equal(response.status, expectedStatus, JSON.stringify(data));
    return data;
  }

  const image = (field: string, type = 'image/png') => {
    const form = new FormData();
    form.append(field, new Blob(['fixture'], { type }), 'fixture.png');
    return form;
  };

  async function signup(name: string) {
    const identity = { username: name, email: name + '@example.test', password: 'test-password' };
    const result = await request('POST', '/auth/signup', 201, { body: identity });
    assert.equal(result.success, true);
    assert.equal((jwt.verify(result.token, process.env.JWT_SECRET) as jwt.JwtPayload).id, result.user._id);
    assert.equal('passwordHash' in result.user, false);
    return { ...result, identity };
  }

  const author = await signup('author');
  const other = await signup('reader');
  const manager = await signup('manager');
  const admin = await signup('admin');
  await User.updateOne({ _id: admin.user._id }, { role: 'ADMIN' });
  await User.updateOne({ _id: manager.user._id }, { role: 'MANAGER' });

  await t.test('signin, token response and guard errors', async () => {
    await request('POST', '/auth/signin', 400, { body: { ...author.identity, password: 'wrong' } });
    const signedIn = await request('POST', '/auth/signin', 200, { body: author.identity });
    assert.equal(signedIn.user._id, author.user._id);
    assert.ok(signedIn.user.lastLogin);
    assert.equal('passwordHash' in signedIn.user, false);
    const checked = await request('GET', '/auth/check-token', 200, signedIn);
    assert.equal(checked.user._id, author.user._id);
    const missing = await request('GET', '/auth/check-token', 401);
    assert.equal(missing.message, 'No token provided');
    const expired = jwt.sign({ id: author.user._id }, process.env.JWT_SECRET, { expiresIn: -1 });
    assert.equal((await request('GET', '/auth/check-token', 401, { token: expired })).isExpired, true);
    await request('POST', '/auth/reset-password', 400, {
      body: { email: author.identity.email, newPassword: 'new-password' },
    });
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

    const category = await request('POST', '/categories', 201, {
      token: author.token, body: { name: 'Backend', slug: 'backend', isActive: true },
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
    assert.ok(uploaded.every((options) => options.folder === 'TechNew/Blog'));
  });

  await t.test('search, populated post, view count, static routes and role matrix', async () => {
    assert.ok(postId);
    const search = await request('POST', '/posts/search?size=5&page=1', 200, {
      body: { search: 'integration fixture' },
    });
    assert.equal(search.totalPosts, 1);
    assert.equal(search.data[0]._id, postId);
    assert.equal(search.data[0].authorId._id, author.user._id);
    assert.equal(search.data[0].categoryId.slug, 'backend');
    const details = await request('GET', '/posts/' + postId, 200);
    assert.equal(details.data.title, 'NestJS phase one');
    await request('GET', '/posts/invalid', 404);
    assert.equal((await request('PATCH', '/posts/' + postId + '/view', 200)).post.views, 1);
    await request('PATCH', '/posts/' + postId + '/upvote', 200, other);
    await request('PATCH', '/posts/' + postId + '/bookmark', 200, other);
    assert.deepEqual((await request('GET', '/posts/pending', 200)).data, []);
    const metrics = await request('GET', '/posts/metrics', 200);
    assert.equal(metrics.totalPendingPosts, 1);
    assert.equal(metrics.success, false);
    await request('GET', '/users/manage-accounts', 403, other);
    await request('GET', '/users/manage-accounts', 200, manager);
    const adminOnly = await request('GET', '/users/statistics', 403, manager);
    assert.equal(adminOnly.message, 'Access denied. Admin only.');
    const adminStats = await request('GET', '/users/statistics', 200, admin);
    assert.equal(adminStats.data.userStats.admin, 1);
    const status = { status: 'APPROVED' };
    await request('PATCH', '/posts/' + postId + '/status', 403, { ...other, body: status });
    await request('PATCH', '/posts/' + postId + '/status', 200, { ...manager, body: status });
    assert.equal((await request('GET', '/posts/pending', 200)).data[0]._id, postId);
  });
});
