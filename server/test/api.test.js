import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import {
  User,
  Post,
  Reply,
  Like,
  Notification,
  Report,
} from '../src/models.js';
import { connectDatabase } from '../src/database.js';
const secret = 'docnow-isolated-test-secret-never-used-in-app-42';
const app = createApp({ secret, rateLimits: false });
const password = 'Generated-demo-password42';
let database, directory, alice, bob, publicPost, privatePost;
const as = (token) => ({ Authorization: `Bearer ${token}` });
before(async () => {
  directory = await mkdtemp(
    join(process.env.TEST_DB_ROOT || tmpdir(), 'docnow-test-'),
  );
  database = await MongoMemoryReplSet.create({
    instanceOpts: [{ dbPath: directory }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(database.getUri('docnow_test'));
  await Promise.all(
    [User, Post, Reply, Like, Notification, Report].map((model) =>
      model.init(),
    ),
  );
  for (const [name, email] of [
    ['Alice Demo', 'alice@example.test'],
    ['Bob Demo', 'bob@example.test'],
  ]) {
    const response = await request(app)
      .post('/api/auth/register')
      .send({ name, email, password });
    assert.equal(response.status, 201);
    if (name.startsWith('Alice')) alice = response.body;
    else bob = response.body;
  }
  publicPost = (
    await request(app).post('/api/posts').set(as(alice.token)).send({
      title: 'Generated public question',
      body: 'Sample wellness discussion.',
    })
  ).body.post;
  privatePost = (
    await request(app).post('/api/posts').set(as(alice.token)).send({
      title: 'Generated private note',
      body: 'Private sample content.',
      visibility: 'private',
    })
  ).body.post;
});
after(async () => {
  await mongoose.disconnect();
  if (database) await database.stop();
  if (directory) await rm(directory, { recursive: true, force: true });
});
test('registration returns a valid signed JWT and safe public user', async () => {
  const claims = jwt.verify(alice.token, secret, {
    algorithms: ['HS256'],
    issuer: 'docnow-forum',
    audience: 'docnow-client',
  });
  assert.equal(claims.sub, alice.user.id);
  assert.equal(claims.exp - claims.iat, 3600);
  assert.equal(alice.tokenType, 'Bearer');
  assert.equal(JSON.stringify(alice).includes('password'), false);
  const stored = await User.findById(alice.user.id).select('+passwordHash');
  assert.notEqual(stored.passwordHash, password);
  assert.equal(await bcrypt.compare(password, stored.passwordHash), true);
});
test('login accepts case-insensitive email and returns valid JWT', async () => {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: 'ALICE@example.test', password });
  assert.equal(response.status, 200);
  assert.equal(jwt.verify(response.body.token, secret).sub, alice.user.id);
});
test('duplicate case-insensitive email returns 409', async () => {
  assert.equal(
    (
      await request(app)
        .post('/api/auth/register')
        .send({ name: 'Another Demo', email: 'ALICE@example.test', password })
    ).status,
    409,
  );
});
for (const [label, input] of [
  ['short name', { name: 'x', email: 'valid@example.test', password }],
  ['invalid email', { name: 'Demo Person', email: 'invalid', password }],
  [
    'short password',
    { name: 'Demo Person', email: 'valid@example.test', password: 'short' },
  ],
  [
    'overlong password',
    {
      name: 'Demo Person',
      email: 'valid@example.test',
      password: 'x'.repeat(73),
    },
  ],
  [
    'multi-byte password overflow',
    {
      name: 'Demo Person',
      email: 'valid@example.test',
      password: '\u00e9'.repeat(40),
    },
  ],
  [
    'role injection',
    {
      name: 'Demo Person',
      email: 'valid@example.test',
      password,
      role: 'admin',
    },
  ],
  [
    'email operator injection',
    { name: 'Demo Person', email: { $ne: null }, password },
  ],
])
  test(`registration rejects ${label} with clear 400`, async () => {
    const response = await request(app).post('/api/auth/register').send(input);
    assert.equal(response.status, 400);
    assert.ok(response.body.message);
  });
test('wrong and unknown login use the same generic 401', async () => {
  const wrong = await request(app)
    .post('/api/auth/login')
    .send({ email: 'alice@example.test', password: 'incorrect' });
  const unknown = await request(app)
    .post('/api/auth/login')
    .send({ email: 'missing@example.test', password });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.body.message, unknown.body.message);
});
test('malformed login returns 400', async () => {
  assert.equal(
    (await request(app).post('/api/auth/login').send({ email: 'bad' })).status,
    400,
  );
});
for (const [label, token] of [
  ['tampered', 'invalid'],
  [
    'expired',
    jwt.sign({}, secret, {
      subject: 'a'.repeat(24),
      issuer: 'docnow-forum',
      audience: 'docnow-client',
      expiresIn: -1,
    }),
  ],
  [
    'wrong audience',
    jwt.sign({}, secret, {
      subject: 'a'.repeat(24),
      issuer: 'docnow-forum',
      audience: 'other',
      expiresIn: '1h',
    }),
  ],
])
  test(`${label} token is rejected`, async () =>
    assert.equal(
      (await request(app).get('/api/auth/me').set(as(token))).status,
      401,
    ));
test('deleted user loses access even with a signed token', async () => {
  const token = jwt.sign({}, secret, {
    subject: new mongoose.Types.ObjectId().toString(),
    issuer: 'docnow-forum',
    audience: 'docnow-client',
    expiresIn: '1h',
  });
  assert.equal(
    (await request(app).get('/api/auth/me').set(as(token))).status,
    401,
  );
});
test('me restores only public user fields', async () => {
  const response = await request(app).get('/api/auth/me').set(as(alice.token));
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.user, alice.user);
});
test('post creation requires authentication and infers author', async () => {
  assert.equal(
    (
      await request(app)
        .post('/api/posts')
        .send({ title: 'Sample title', body: 'Sample body' })
    ).status,
    401,
  );
  assert.equal(publicPost.author, alice.user.id);
  assert.equal(publicPost.visibility, 'public');
  assert.ok(await Post.exists({ _id: publicPost._id }));
});
for (const body of [
  { title: 'x', body: 'text' },
  { title: 'Valid title', body: ' ' },
  { title: 'Valid title', body: 'x'.repeat(5001) },
  { title: 'Valid title', body: 'Sample', author: 'b'.repeat(24) },
  { title: 'Valid title', body: 'Sample', visibility: 'secret' },
  { title: { $ne: null }, body: 'Sample' },
])
  test(`invalid post ${JSON.stringify(body).slice(0, 55)} returns 400`, async () => {
    assert.equal(
      (await request(app).post('/api/posts').set(as(alice.token)).send(body))
        .status,
      400,
    );
  });
test('owner sees own private posts; others see only public or their own', async () => {
  const owner = await request(app).get('/api/posts').set(as(alice.token));
  const other = await request(app).get('/api/posts').set(as(bob.token));
  assert.ok(owner.body.posts.some((post) => post._id === privatePost._id));
  assert.equal(
    other.body.posts.some((post) => post._id === privatePost._id),
    false,
  );
  assert.ok(other.body.posts.some((post) => post._id === publicPost._id));
  assert.equal(
    JSON.stringify(other.body).includes('alice@example.test'),
    false,
  );
  assert.equal(
    (await request(app).get(`/api/posts/${privatePost._id}`).set(as(bob.token)))
      .status,
    404,
  );
  assert.equal(
    (
      await request(app)
        .get(`/api/posts/${privatePost._id}`)
        .set(as(alice.token))
    ).status,
    200,
  );
});
test('public posts accept replies from another authenticated user and persist the link', async () => {
  const response = await request(app)
    .post(`/api/posts/${publicPost._id}/replies`)
    .set(as(bob.token))
    .send({ body: 'Generated supportive reply.' });
  assert.equal(response.status, 201);
  assert.equal(response.body.reply.post, publicPost._id);
  assert.equal(response.body.reply.author, bob.user.id);
  assert.ok(
    await Reply.exists({ _id: response.body.reply._id, post: publicPost._id }),
  );
  const history = await request(app)
    .get(`/api/posts/${publicPost._id}/replies`)
    .set(as(alice.token));
  assert.equal(history.status, 200);
  assert.equal(history.body.replies[0].body, 'Generated supportive reply.');
  assert.equal(
    JSON.stringify(history.body).includes('bob@example.test'),
    false,
  );
});
test('private post replies cannot be created or listed by another user', async () => {
  const url = `/api/posts/${privatePost._id}/replies`;
  assert.equal(
    (
      await request(app)
        .post(url)
        .set(as(bob.token))
        .send({ body: 'Unauthorized' })
    ).status,
    404,
  );
  assert.equal((await request(app).get(url).set(as(bob.token))).status, 404);
  assert.equal(
    (
      await request(app)
        .post(url)
        .set(as(alice.token))
        .send({ body: 'Own sample note' })
    ).status,
    201,
  );
  assert.equal(await Reply.countDocuments({ post: privatePost._id }), 1);
});
test('reply endpoint rejects missing authentication, invalid and nonexistent post IDs', async () => {
  assert.equal(
    (
      await request(app)
        .post(`/api/posts/${publicPost._id}/replies`)
        .send({ body: 'Sample' })
    ).status,
    401,
  );
  assert.equal(
    (
      await request(app)
        .post('/api/posts/not-an-id/replies')
        .set(as(alice.token))
        .send({ body: 'Sample' })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(app)
        .post(`/api/posts/${new mongoose.Types.ObjectId()}/replies`)
        .set(as(alice.token))
        .send({ body: 'Sample' })
    ).status,
    404,
  );
});
for (const body of [
  {},
  { body: ' ' },
  { body: 'x'.repeat(2001) },
  { body: 'Sample', post: 'b'.repeat(24) },
  { body: { $ne: null } },
])
  test(`invalid reply ${JSON.stringify(body).slice(0, 45)} returns 400`, async () => {
    assert.equal(
      (
        await request(app)
          .post(`/api/posts/${publicPost._id}/replies`)
          .set(as(alice.token))
          .send(body)
      ).status,
      400,
    );
  });
test('lists are bounded, newest-first and exclude private records from totals', async () => {
  const createdAt = new Date('2026-11-24T00:00:00Z');
  const ids = [];
  for (let i = 0; i < 23; i++)
    ids.push({
      author: bob.user.id,
      title: `Sample ordered post ${i}`,
      body: 'Generated test content',
      visibility: 'public',
      createdAt,
    });
  await Post.insertMany(ids);
  const response = await request(app)
    .get('/api/posts?limit=20')
    .set(as(bob.token));
  assert.equal(response.status, 200);
  assert.equal(response.body.posts.length, 20);
  assert.equal(response.body.pagination.hasMore, true);
  const posts = response.body.posts;
  for (let i = 1; i < posts.length; i++) {
    const a = posts[i - 1],
      b = posts[i];
    assert.ok(
      new Date(a.createdAt) > new Date(b.createdAt) ||
        (a.createdAt === b.createdAt && a._id > b._id),
    );
  }
  assert.equal(
    response.body.pagination.total,
    await Post.countDocuments({
      $or: [{ visibility: 'public' }, { author: bob.user.id }],
    }),
  );
});
for (const query of [
  'limit=21',
  'page=0',
  'page=abc',
  'limit[$gt]=1',
  'page=1&page=2',
  'unknown=x',
])
  test(`invalid pagination ${query} returns 400`, async () => {
    assert.equal(
      (await request(app).get(`/api/posts?${query}`).set(as(alice.token)))
        .status,
      400,
    );
  });
test('cursor paging remains stable when newer posts are inserted', async () => {
  const first = await request(app).get('/api/posts?limit=5').set(as(bob.token));
  assert.equal(first.status, 200);
  const anchor = first.body.pagination.nextCursor;
  assert.ok(anchor);
  const initial = (
    await request(app)
      .get(`/api/posts?limit=5&before=${anchor}`)
      .set(as(bob.token))
  ).body.posts;
  await Post.create({
    author: bob.user.id,
    title: 'New arrival between pages',
    body: 'Generated content',
  });
  const after = await request(app)
    .get(`/api/posts?limit=5&before=${anchor}`)
    .set(as(bob.token));
  assert.deepEqual(
    after.body.posts.map((post) => post._id),
    initial.map((post) => post._id),
  );
  const overlap = new Set(first.body.posts.map((post) => post._id));
  assert.equal(
    after.body.posts.some((post) => overlap.has(post._id)),
    false,
  );
});
test('cursor paging rejects invalid, private, nonexistent and combined cursors', async () => {
  for (const query of [
    'before=bad',
    `before=${privatePost._id}`,
    `before=${new mongoose.Types.ObjectId()}`,
    `before=${publicPost._id}&page=2`,
    `before=${publicPost._id}&before=${publicPost._id}`,
  ]) {
    assert.equal(
      (await request(app).get(`/api/posts?${query}`).set(as(bob.token))).status,
      400,
    );
  }
});
test('health, no-store and security headers are accurate', async () => {
  const response = await request(app).get('/api/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.database, 'connected');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['x-powered-by'], undefined);
});
test('malformed, oversized and compressed JSON receive safe errors', async () => {
  assert.equal(
    (
      await request(app)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send('{')
    ).status,
    400,
  );
  assert.equal(
    (
      await request(app)
        .post('/api/auth/register')
        .send({ name: 'x'.repeat(20000) })
    ).status,
    413,
  );
  assert.equal(
    (
      await request(app)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .set('Content-Encoding', 'gzip')
        .send('compressed')
    ).status,
    415,
  );
});
test('wrong browser origin is forbidden and configured CORS permits Authorization', async () => {
  assert.equal(
    (
      await request(app)
        .post('/api/posts')
        .set(as(alice.token))
        .set('Origin', 'https://wrong.example')
        .send({ title: 'Sample', body: 'Sample' })
    ).status,
    403,
  );
  const preflight = await request(app)
    .options('/api/posts')
    .set('Origin', 'http://127.0.0.1:5176')
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'authorization,content-type');
  assert.equal(preflight.status, 204);
  assert.equal(
    preflight.headers['access-control-allow-origin'],
    'http://127.0.0.1:5176',
  );
});
test('general and shared auth rate limits return 429', async () => {
  const limited = createApp({ secret, maxRequests: 1 });
  await request(limited).get('/api/health');
  assert.equal((await request(limited).get('/api/health')).status, 429);
  const accounts = createApp({ secret });
  for (let i = 0; i < 15; i++)
    assert.equal(
      (
        await request(accounts)
          .post(i % 2 ? '/api/auth/login' : '/api/auth/register')
          .send({})
      ).status,
      400,
    );
  assert.equal(
    (await request(accounts).post('/api/auth/login').send({})).status,
    429,
  );
});
test('unknown endpoints, bad IDs and unsafe configuration fail clearly', async () => {
  assert.equal((await request(app).get('/api/missing')).status, 404);
  assert.equal(
    (await request(app).get('/api/posts/bad').set(as(alice.token))).status,
    400,
  );
  assert.throws(() => createApp({ secret: 'short' }), /JWT_SECRET/);
  assert.throws(
    () => createApp({ secret, origin: 'https://example.test/path' }),
    /CLIENT_URL/,
  );
  assert.throws(
    () =>
      createApp({ secret, production: true, origin: 'http://example.test' }),
    /HTTPS/,
  );
  await assert.rejects(connectDatabase(''), /MONGODB_URI/);
});

async function samplePost(visibility = 'public') {
  return (
    await request(app).post('/api/posts').set(as(alice.token)).send({
      title: 'Task 3 generated discussion',
      body: 'Generated example only.',
      visibility,
    })
  ).body.post;
}
test('like and unlike are idempotent, persist counts and enrich feed rows', async () => {
  const post = await samplePost();
  const url = `/api/posts/${post._id}/like`;
  for (let i = 0; i < 2; i++)
    assert.deepEqual((await request(app).put(url).set(as(bob.token))).body, {
      liked: true,
      likeCount: 1,
    });
  const saved = (
    await request(app).get(`/api/posts/${post._id}`).set(as(bob.token))
  ).body.post;
  assert.equal(saved.liked, true);
  assert.equal(saved.likeCount, 1);
  assert.equal(await Like.countDocuments({ post: post._id }), 1);
  assert.equal(
    await Notification.countDocuments({ post: post._id, type: 'like' }),
    1,
  );
  for (let i = 0; i < 2; i++)
    assert.deepEqual((await request(app).delete(url).set(as(bob.token))).body, {
      liked: false,
      likeCount: 0,
    });
  assert.equal(await Notification.countDocuments({ post: post._id }), 0);
});
test('concurrent repeated likes create one reaction and one notification', async () => {
  const post = await samplePost();
  const results = await Promise.all(
    Array.from({ length: 4 }, () =>
      request(app).put(`/api/posts/${post._id}/like`).set(as(bob.token)),
    ),
  );
  for (const result of results) assert.equal(result.status, 200);
  assert.equal((await Post.findById(post._id)).likeCount, 1);
  assert.equal(await Like.countDocuments({ post: post._id }), 1);
  assert.equal(await Notification.countDocuments({ post: post._id }), 1);
});
test('private posts allow own likes but reject strangers and anonymous users', async () => {
  const post = await samplePost('private'),
    url = `/api/posts/${post._id}/like`;
  assert.equal((await request(app).put(url)).status, 401);
  assert.equal((await request(app).put(url).set(as(bob.token))).status, 404);
  assert.equal((await request(app).delete(url).set(as(bob.token))).status, 404);
  assert.equal((await request(app).put(url).set(as(alice.token))).status, 200);
  assert.equal(await Notification.countDocuments({ post: post._id }), 0);
});
test('like inputs cannot inject identity or target invalid IDs', async () => {
  const post = await samplePost();
  assert.equal(
    (
      await request(app)
        .put(`/api/posts/${post._id}/like`)
        .set(as(bob.token))
        .send({ user: alice.user.id })
    ).status,
    400,
  );
  assert.equal(
    (await request(app).put('/api/posts/bad/like').set(as(bob.token))).status,
    400,
  );
  assert.equal(
    (
      await request(app)
        .put(`/api/posts/${new mongoose.Types.ObjectId()}/like`)
        .set(as(bob.token))
    ).status,
    404,
  );
});
test('reply retry persists once and returns the original reply with one notification', async () => {
  const post = await samplePost(),
    url = `/api/posts/${post._id}/replies`;
  const payload = {
    body: 'Generated task three reply',
    clientReplyId: 'b3f76943-b4ad-4c85-a40f-1cba8657b96c',
  };
  const first = await request(app).post(url).set(as(bob.token)).send(payload);
  const retry = await request(app).post(url).set(as(bob.token)).send(payload);
  assert.equal(first.status, 201);
  assert.equal(retry.status, 200);
  assert.equal(first.body.reply._id, retry.body.reply._id);
  assert.equal(retry.body.replyCount, 1);
  assert.equal(await Reply.countDocuments({ post: post._id }), 1);
  assert.equal(
    await Notification.countDocuments({ post: post._id, type: 'reply' }),
    1,
  );
  assert.equal(
    (
      await request(app)
        .post(url)
        .set(as(bob.token))
        .send({ ...payload, body: 'Different text' })
    ).status,
    409,
  );
  assert.equal(
    (
      await request(app)
        .post(url)
        .set(as(bob.token))
        .send({ ...payload, clientReplyId: 'bad' })
    ).status,
    400,
  );
});
test('own replies do not create notifications', async () => {
  const post = await samplePost();
  assert.equal(
    (
      await request(app)
        .post(`/api/posts/${post._id}/replies`)
        .set(as(alice.token))
        .send({ body: 'Generated self note' })
    ).status,
    201,
  );
  assert.equal(await Notification.countDocuments({ post: post._id }), 0);
});
test('transaction failure rolls back like and count instead of returning saved-but-failed', async () => {
  const post = await samplePost();
  const original = Notification.create;
  const originalLog = console.error;
  try {
    Notification.create = async () => {
      throw new Error('Simulated notification failure');
    };
    console.error = () => {};
    assert.equal(
      (await request(app).put(`/api/posts/${post._id}/like`).set(as(bob.token)))
        .status,
      500,
    );
  } finally {
    Notification.create = original;
    console.error = originalLog;
  }
  assert.equal(await Like.countDocuments({ post: post._id }), 0);
  assert.equal((await Post.findById(post._id)).likeCount, 0);
  assert.equal(await Notification.countDocuments({ post: post._id }), 0);
});
test('transaction failure rolls back reply and count', async () => {
  const post = await samplePost();
  const original = Notification.create,
    originalLog = console.error;
  try {
    Notification.create = async () => {
      throw new Error('Simulated notification failure');
    };
    console.error = () => {};
    assert.equal(
      (
        await request(app)
          .post(`/api/posts/${post._id}/replies`)
          .set(as(bob.token))
          .send({ body: 'Must roll back' })
      ).status,
      500,
    );
  } finally {
    Notification.create = original;
    console.error = originalLog;
  }
  assert.equal(await Reply.countDocuments({ post: post._id }), 0);
  assert.equal((await Post.findById(post._id)).replyCount, 0);
});
test('notifications are recipient scoped, exclude identity details and read only displayed IDs', async () => {
  const post = await samplePost();
  await request(app).put(`/api/posts/${post._id}/like`).set(as(bob.token));
  const notifications = await request(app)
    .get('/api/notifications')
    .set(as(alice.token));
  assert.equal(notifications.status, 200);
  assert.ok(notifications.body.unreadCount >= 1);
  const notification = notifications.body.notifications.find(
    (row) => row.post === post._id,
  );
  assert.ok(notification);
  assert.equal(notification.actorName, 'Bob Demo');
  assert.equal(
    JSON.stringify(notifications.body).includes('bob@example.test'),
    false,
  );
  assert.equal(JSON.stringify(notifications.body).includes('eventKey'), false);
  assert.equal(
    (
      await request(app)
        .patch('/api/notifications/read')
        .set(as(bob.token))
        .send({ ids: [notification._id] })
    ).body.updated,
    0,
  );
  assert.equal((await Notification.findById(notification._id)).readAt, null);
  assert.equal(
    (
      await request(app)
        .patch('/api/notifications/read')
        .set(as(alice.token))
        .send({ ids: [notification._id] })
    ).body.updated,
    1,
  );
  assert.equal(
    (
      await request(app)
        .patch('/api/notifications/read')
        .set(as(alice.token))
        .send({ ids: [notification._id] })
    ).body.updated,
    0,
  );
  assert.equal((await request(app).get('/api/notifications')).status, 401);
  assert.equal(
    (await request(app).get('/api/notifications?limit=21').set(as(alice.token)))
      .status,
    400,
  );
  assert.equal(
    (
      await request(app)
        .patch('/api/notifications/read')
        .set(as(alice.token))
        .send({ ids: ['bad'] })
    ).status,
    400,
  );
});
test('notification pagination is bounded and a read action cannot clear newer unseen interactions', async () => {
  const post = await samplePost();
  const rows = await Notification.insertMany(
    Array.from({ length: 23 }, (_, index) => ({
      recipient: alice.user.id,
      actor: bob.user.id,
      post: post._id,
      type: 'reply',
      eventKey: `pagination:${post._id}:${index}`,
    })),
  );
  const response = await request(app)
    .get('/api/notifications?limit=20')
    .set(as(alice.token));
  assert.equal(response.body.notifications.length, 20);
  assert.equal(response.body.pagination.hasMore, true);
  const newest = await Notification.create({
    recipient: alice.user.id,
    actor: bob.user.id,
    post: post._id,
    type: 'reply',
    eventKey: `later:${post._id}`,
  });
  await request(app)
    .patch('/api/notifications/read')
    .set(as(alice.token))
    .send({ ids: response.body.notifications.map((row) => row._id) });
  assert.equal((await Notification.findById(newest._id)).readAt, null);
});
test('report endpoint rejects private-post access and deduplicates reports', async () => {
  const post = await samplePost(),
    privateOne = await samplePost('private');
  const payload = { reason: 'privacy', detail: 'Generated moderation example' };
  assert.equal(
    (
      await request(app)
        .post(`/api/posts/${privateOne._id}/reports`)
        .set(as(bob.token))
        .send(payload)
    ).status,
    404,
  );
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await request(app)
          .post(`/api/posts/${post._id}/reports`)
          .set(as(bob.token))
          .send(payload)
      ).status,
      200,
    );
  assert.equal(
    await Report.countDocuments({ post: post._id, reporter: bob.user.id }),
    1,
  );
  assert.equal(
    (
      await request(app)
        .post(`/api/posts/${post._id}/reports`)
        .set(as(bob.token))
        .send({ reason: 'invalid' })
    ).status,
    400,
  );
});
test('only moderators review reports; hiding blocks feed, replies, likes and notifications', async () => {
  const post = await samplePost();
  await request(app).put(`/api/posts/${post._id}/like`).set(as(bob.token));
  const reported = await request(app)
    .post(`/api/posts/${post._id}/reports`)
    .set(as(bob.token))
    .send({ reason: 'spam' });
  const reportId = reported.body.report.id;
  assert.equal(
    (await request(app).get('/api/moderation/reports').set(as(bob.token)))
      .status,
    403,
  );
  assert.equal(
    (
      await request(app)
        .patch(`/api/moderation/reports/${reportId}`)
        .set(as(bob.token))
        .send({ action: 'hide' })
    ).status,
    403,
  );
  const moderator = await User.create({
    name: 'Moderator Demo',
    email: 'moderator@example.test',
    passwordHash: await bcrypt.hash(password, 4),
    role: 'moderator',
  });
  const token = jwt.sign({}, secret, {
    subject: String(moderator._id),
    issuer: 'docnow-forum',
    audience: 'docnow-client',
    expiresIn: '1h',
  });
  assert.equal(
    (await request(app).get('/api/moderation/reports').set(as(token))).status,
    200,
  );
  assert.equal(
    (
      await request(app)
        .patch(`/api/moderation/reports/${reportId}`)
        .set(as(token))
        .send({ action: 'hide' })
    ).status,
    200,
  );
  assert.equal((await Post.findById(post._id)).moderationStatus, 'hidden');
  for (const person of [alice, bob]) {
    assert.equal(
      (await request(app).get(`/api/posts/${post._id}`).set(as(person.token)))
        .status,
      404,
    );
    assert.equal(
      (
        await request(app)
          .get(`/api/posts/${post._id}/replies`)
          .set(as(person.token))
      ).status,
      404,
    );
    assert.equal(
      (
        await request(app)
          .post(`/api/posts/${post._id}/replies`)
          .set(as(person.token))
          .send({ body: 'Blocked' })
      ).status,
      404,
    );
    assert.equal(
      (
        await request(app)
          .put(`/api/posts/${post._id}/like`)
          .set(as(person.token))
      ).status,
      404,
    );
  }
  const notices = (
    await request(app).get('/api/notifications').set(as(alice.token))
  ).body;
  assert.equal(
    notices.notifications.some((row) => row.post === post._id),
    false,
  );
  assert.equal(
    (
      await request(app)
        .patch(`/api/moderation/reports/${reportId}`)
        .set(as(token))
        .send({ action: 'hide' })
    ).status,
    409,
  );
  await User.updateOne({ _id: moderator._id }, { $set: { role: 'member' } });
  assert.equal(
    (await request(app).get('/api/moderation/reports').set(as(token))).status,
    403,
  );
});
