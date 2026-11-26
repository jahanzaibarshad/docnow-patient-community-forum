import { Router } from 'express';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Post, Reply, Like, Notification, Report } from './models.js';
import { parse, HttpError, validId, pageInput } from './validation.js';

export const visibleTo = (user) => ({
  moderationStatus: { $ne: 'hidden' },
  $or: [{ visibility: 'public' }, { author: user._id }],
});
const emptyInput = z.object({}).strict();
const idsInput = z
  .object({
    ids: z
      .array(z.string().regex(/^[a-f\d]{24}$/i))
      .min(1)
      .max(20),
  })
  .strict();
const reportInput = z
  .object({
    reason: z.enum(['privacy', 'harmful', 'spam', 'other']),
    detail: z.string().trim().max(500).default(''),
  })
  .strict();
const reviewInput = z.object({ action: z.enum(['hide', 'dismiss']) }).strict();

async function lockedPost(id, user, session) {
  // Every interaction and moderation action writes this parent: concurrent changes
  // conflict/retry instead of authorizing against an obsolete visibility snapshot.
  const post = await Post.findOneAndUpdate(
    { _id: id, ...visibleTo(user) },
    { $inc: { interactionVersion: 1 } },
    { new: true, session, timestamps: false },
  );
  if (!post) throw new HttpError(404, 'Post not found.');
  return post;
}
async function notify(post, user, type, eventKey, session) {
  if (String(post.author) === String(user._id)) return;
  await Notification.create(
    [
      {
        recipient: post.author,
        actor: user._id,
        post: post._id,
        type,
        eventKey,
      },
    ],
    { session },
  );
}
export async function sendReply(postId, user, input) {
  const clientReplyId = input.clientReplyId || randomUUID();
  return mongoose.connection.transaction(async (session) => {
    const post = await lockedPost(postId, user, session);
    const existing = await Reply.findOne({
      post: postId,
      author: user._id,
      clientReplyId,
    }).session(session);
    if (existing) {
      if (existing.body !== input.body)
        throw new HttpError(409, 'Reply ID already used for different text.');
      return { reply: existing, created: false, replyCount: post.replyCount };
    }
    const [reply] = await Reply.create(
      [{ post: postId, author: user._id, body: input.body, clientReplyId }],
      { session },
    );
    post.replyCount += 1;
    await post.save({ session });
    await notify(post, user, 'reply', `reply:${reply._id}`, session);
    return { reply, created: true, replyCount: post.replyCount };
  });
}
export async function enrichPosts(posts, user) {
  const likes = await Like.find({
    post: { $in: posts.map((post) => post._id) },
    user: user._id,
  })
    .select('post')
    .lean();
  const liked = new Set(likes.map((like) => String(like.post)));
  return posts.map((post) => ({
    ...post,
    liked: liked.has(String(post._id)),
    likeCount: post.likeCount || 0,
    replyCount: post.replyCount || 0,
  }));
}
export function interactionRouter(auth) {
  const router = Router();
  for (const method of ['put', 'delete'])
    router[method](
      '/posts/:id/like',
      auth.required,
      validId,
      async (req, res) => {
        parse(emptyInput, req.body ?? {});
        const result = await mongoose.connection.transaction(
          async (session) => {
            const post = await lockedPost(req.params.id, req.user, session);
            const key = { post: post._id, user: req.user._id };
            const existing = await Like.findOne(key).session(session);
            const desired = method === 'put';
            if (desired && !existing) {
              const [like] = await Like.create([key], { session });
              post.likeCount += 1;
              await post.save({ session });
              await notify(post, req.user, 'like', `like:${like._id}`, session);
            } else if (!desired && existing) {
              await Like.deleteOne({ _id: existing._id }, { session });
              post.likeCount = Math.max(0, post.likeCount - 1);
              await post.save({ session });
              await Notification.deleteOne(
                { eventKey: `like:${existing._id}` },
                { session },
              );
            }
            return { liked: desired, likeCount: post.likeCount };
          },
        );
        res.json(result);
      },
    );
  router.get('/notifications', auth.required, async (req, res) => {
    const { page, limit } = parse(pageInput, req.query);
    const pipeline = [
      { $match: { recipient: req.user._id } },
      {
        $lookup: {
          from: Post.collection.name,
          localField: 'post',
          foreignField: '_id',
          as: 'target',
        },
      },
      { $unwind: '$target' },
      {
        $match: {
          'target.moderationStatus': { $ne: 'hidden' },
          $or: [
            { 'target.visibility': 'public' },
            { 'target.author': req.user._id },
          ],
        },
      },
      {
        $facet: {
          unread: [{ $match: { readAt: null } }, { $count: 'count' }],
          total: [{ $count: 'count' }],
          rows: [
            { $sort: { createdAt: -1, _id: -1 } },
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
              $lookup: {
                from: 'users',
                localField: 'actor',
                foreignField: '_id',
                as: 'person',
              },
            },
            {
              $project: {
                _id: 1,
                type: 1,
                createdAt: 1,
                readAt: 1,
                post: 1,
                title: '$target.title',
                actorName: {
                  $ifNull: [
                    { $arrayElemAt: ['$person.name', 0] },
                    'Community member',
                  ],
                },
              },
            },
          ],
        },
      },
    ];
    const [result] = await Notification.aggregate(pipeline).option({
      maxTimeMS: 3000,
    });
    const total = result.total[0]?.count || 0;
    res.json({
      notifications: result.rows,
      unreadCount: result.unread[0]?.count || 0,
      pagination: { page, limit, total, hasMore: page * limit < total },
    });
  });
  router.patch('/notifications/read', auth.required, async (req, res) => {
    const { ids } = parse(idsInput, req.body);
    const result = await Notification.updateMany(
      { _id: { $in: ids }, recipient: req.user._id, readAt: null },
      { $set: { readAt: new Date() } },
    );
    res.json({ updated: result.modifiedCount });
  });
  router.post(
    '/posts/:id/reports',
    auth.required,
    validId,
    async (req, res) => {
      const input = parse(reportInput, req.body);
      const post = await Post.findOne({
        _id: req.params.id,
        ...visibleTo(req.user),
      }).lean();
      if (!post) throw new HttpError(404, 'Post not found.');
      let report;
      try {
        report = await Report.findOneAndUpdate(
          { post: post._id, reporter: req.user._id },
          { $setOnInsert: input },
          { upsert: true, new: true, runValidators: true },
        );
      } catch (error) {
        if (error.code !== 11000) throw error;
        report = await Report.findOne({
          post: post._id,
          reporter: req.user._id,
        });
      }
      res.json({
        report: { id: report._id, status: report.status },
        message: 'Report saved for moderator review.',
      });
    },
  );
  const moderator = (req, res, next) => {
    if (req.user.role !== 'moderator')
      throw new HttpError(403, 'Moderator access required.');
    next();
  };
  router.get(
    '/moderation/reports',
    auth.required,
    moderator,
    async (req, res) => {
      const { page, limit } = parse(pageInput, req.query);
      const filter = { status: 'open' };
      const [reports, total] = await Promise.all([
        Report.find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .populate('post', 'title body visibility moderationStatus')
          .lean(),
        Report.countDocuments(filter),
      ]);
      res.json({
        reports: reports.map(({ reporter, ...report }) => report),
        pagination: { page, limit, total, hasMore: page * limit < total },
      });
    },
  );
  router.patch(
    '/moderation/reports/:id',
    auth.required,
    moderator,
    validId,
    async (req, res) => {
      const { action } = parse(reviewInput, req.body);
      const report = await mongoose.connection.transaction(async (session) => {
        const entry = await Report.findOne({
          _id: req.params.id,
          status: 'open',
        }).session(session);
        if (!entry)
          throw new HttpError(
            409,
            'Report was already reviewed or is unavailable.',
          );
        if (action === 'hide')
          await Post.updateOne(
            { _id: entry.post },
            {
              $set: { moderationStatus: 'hidden' },
              $inc: { interactionVersion: 1 },
            },
            { session, timestamps: false },
          );
        entry.status = action === 'hide' ? 'hidden' : 'dismissed';
        entry.reviewedBy = req.user._id;
        await entry.save({ session });
        return entry;
      });
      res.json({ report: { id: report._id, status: report.status } });
    },
  );
  return router;
}
