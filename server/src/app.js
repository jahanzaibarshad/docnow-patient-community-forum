import express from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { User, Post, Reply } from './models.js';
import { createAuth, publicUser } from './auth.js';
import {
  visibleTo,
  sendReply,
  enrichPosts,
  interactionRouter,
} from './interactions.js';
import {
  HttpError,
  parse,
  validId,
  registerInput,
  loginInput,
  postInput,
  replyInput,
  pageInput,
  feedInput,
} from './validation.js';

const dummyHash = bcrypt.hashSync(randomBytes(24).toString('hex'), 12);
const publicAuthor = 'name';
export function createApp({
  secret = process.env.JWT_SECRET,
  origin = process.env.CLIENT_URL || 'http://127.0.0.1:5176',
  production = process.env.NODE_ENV === 'production',
  rateLimits = true,
  maxRequests = 300,
} = {}) {
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    !['http:', 'https:'].includes(url.protocol) ||
    (production && url.protocol !== 'https:')
  )
    throw new Error(
      'CLIENT_URL must be an exact origin; production requires HTTPS.',
    );
  const auth = createAuth(secret);
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(cors({ origin, allowedHeaders: ['Content-Type', 'Authorization'] }));
  app.use((req, res, next) => {
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.get('origin') &&
      req.get('origin') !== origin
    )
      throw new HttpError(403, 'Request origin is not allowed.');
    next();
  });
  app.use(express.json({ limit: '16kb', inflate: false }));
  const bypass = (req, res, next) => next();
  const limiter = (limit) =>
    rateLimits
      ? rateLimit({
          windowMs: 15 * 60 * 1000,
          limit,
          standardHeaders: 'draft-8',
          legacyHeaders: false,
          message: { message: 'Too many requests. Please try again later.' },
        })
      : bypass;
  app.use(limiter(maxRequests));
  const accounts = limiter(15);
  app.get('/api/health', (req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({
      service: 'docnow-forum',
      database: connected ? 'connected' : 'disconnected',
    });
  });
  app.post('/api/auth/register', accounts, async (req, res) => {
    const input = parse(registerInput, req.body);
    const user = await User.create({
      name: input.name,
      email: input.email,
      passwordHash: await bcrypt.hash(input.password, 12),
    });
    res.status(201).json(auth.issue(user));
  });
  app.post('/api/auth/login', accounts, async (req, res) => {
    const input = parse(loginInput, req.body);
    const user = await User.findOne({ email: input.email }).select(
      '+passwordHash',
    );
    const correct = await bcrypt.compare(
      input.password,
      user?.passwordHash || dummyHash,
    );
    if (!user || !correct)
      throw new HttpError(401, 'Email or password is incorrect.');
    res.json(auth.issue(user));
  });
  app.get('/api/auth/me', auth.required, (req, res) =>
    res.json({ user: publicUser(req.user) }),
  );
  app.post('/api/posts', auth.required, async (req, res) => {
    const input = parse(postInput, req.body);
    const post = await Post.create({ ...input, author: req.user._id });
    res.status(201).json({ post });
  });
  app.get('/api/posts', auth.required, async (req, res) => {
    const { page, limit, before } = parse(feedInput, req.query);
    let filter = visibleTo(req.user);
    if (before) {
      const anchor = await Post.findOne({ _id: before, ...filter }).lean();
      if (!anchor)
        throw new HttpError(
          400,
          'Feed cursor is unavailable. Refresh the feed.',
        );
      filter = {
        $and: [
          filter,
          {
            $or: [
              { createdAt: { $lt: anchor.createdAt } },
              { createdAt: anchor.createdAt, _id: { $lt: anchor._id } },
            ],
          },
        ],
      };
    }
    const [posts, total] = await Promise.all([
      Post.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('author', publicAuthor)
        .lean(),
      Post.countDocuments(filter),
    ]);
    res.json({
      posts: await enrichPosts(posts, req.user),
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
        hasMore: page * limit < total,
        nextCursor: posts.at(-1)?._id ?? null,
      },
    });
  });
  async function accessiblePost(req) {
    const post = await Post.findOne({
      _id: req.params.id,
      ...visibleTo(req.user),
    }).lean();
    if (!post) throw new HttpError(404, 'Post not found.');
    return post;
  }
  app.get('/api/posts/:id', auth.required, validId, async (req, res) => {
    const post = await accessiblePost(req);
    await Post.populate(post, { path: 'author', select: publicAuthor });
    res.json({ post: (await enrichPosts([post], req.user))[0] });
  });
  app.post(
    '/api/posts/:id/replies',
    auth.required,
    validId,
    async (req, res) => {
      const input = parse(replyInput, req.body);
      const result = await sendReply(req.params.id, req.user, input);
      res
        .status(result.created ? 201 : 200)
        .json({ reply: result.reply, replyCount: result.replyCount });
    },
  );
  app.get(
    '/api/posts/:id/replies',
    auth.required,
    validId,
    async (req, res) => {
      const { page, limit } = parse(pageInput, req.query);
      const post = await accessiblePost(req);
      const [replies, total] = await Promise.all([
        Reply.find({ post: post._id })
          .sort({ createdAt: 1, _id: 1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .populate('author', publicAuthor)
          .lean(),
        Reply.countDocuments({ post: post._id }),
      ]);
      res.json({
        replies,
        pagination: {
          page,
          limit,
          total,
          pages: Math.max(1, Math.ceil(total / limit)),
          hasMore: page * limit < total,
        },
      });
    },
  );
  app.use('/api', interactionRouter(auth));
  app.use((req, res) =>
    res.status(404).json({ message: 'Endpoint not found.' }),
  );
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.code === 50)
      return res
        .status(503)
        .json({ message: 'Request took too long. Please try again.' });
    if (error.code === 11000)
      return res.status(409).json({ message: 'Email is already registered.' });
    if (error.type === 'entity.parse.failed')
      return res.status(400).json({ message: 'Invalid JSON body.' });
    if (error.type === 'entity.too.large')
      return res.status(413).json({ message: 'Request body is too large.' });
    if (error.type === 'encoding.unsupported')
      return res
        .status(415)
        .json({ message: 'Compressed JSON is not supported.' });
    if (error.name === 'ValidationError')
      return res.status(400).json({ message: 'Invalid record data.' });
    const status = error instanceof HttpError ? error.status : 500;
    if (status === 500) console.error('Request failed:', error.name);
    res.status(status).json({
      message: status === 500 ? 'An unexpected error occurred.' : error.message,
    });
  });
  return app;
}
