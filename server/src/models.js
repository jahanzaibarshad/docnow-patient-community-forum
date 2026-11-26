import mongoose from 'mongoose';
const { Schema } = mongoose;
const userSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      unique: true,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['member', 'moderator'], default: 'member' },
  },
  { timestamps: true },
);
const postSchema = new Schema(
  {
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 160,
    },
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    visibility: {
      type: String,
      enum: ['public', 'private'],
      default: 'public',
      required: true,
    },
    moderationStatus: {
      type: String,
      enum: ['active', 'hidden'],
      default: 'active',
    },
    likeCount: { type: Number, default: 0, min: 0 },
    replyCount: { type: Number, default: 0, min: 0 },
    interactionVersion: { type: Number, default: 0, select: false },
  },
  { timestamps: true },
);
postSchema.index({ visibility: 1, createdAt: -1, _id: -1 });
postSchema.index({ author: 1, createdAt: -1, _id: -1 });
const replySchema = new Schema(
  {
    post: { type: Schema.Types.ObjectId, ref: 'Post', required: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    clientReplyId: { type: String },
  },
  { timestamps: true },
);
replySchema.index({ post: 1, createdAt: 1, _id: 1 });
replySchema.index(
  { post: 1, author: 1, clientReplyId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientReplyId: { $type: 'string' } },
  },
);
const likeSchema = new Schema(
  {
    post: { type: Schema.Types.ObjectId, ref: 'Post', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
likeSchema.index({ post: 1, user: 1 }, { unique: true });
const notificationSchema = new Schema(
  {
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    post: { type: Schema.Types.ObjectId, ref: 'Post', required: true },
    type: { type: String, enum: ['like', 'reply'], required: true },
    eventKey: { type: String, required: true, unique: true },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);
notificationSchema.index({ recipient: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ recipient: 1, readAt: 1 });
const reportSchema = new Schema(
  {
    post: { type: Schema.Types.ObjectId, ref: 'Post', required: true },
    reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: {
      type: String,
      enum: ['privacy', 'harmful', 'spam', 'other'],
      required: true,
    },
    detail: { type: String, maxlength: 500, default: '' },
    status: {
      type: String,
      enum: ['open', 'dismissed', 'hidden'],
      default: 'open',
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);
reportSchema.index({ post: 1, reporter: 1 }, { unique: true });
reportSchema.index({ status: 1, createdAt: -1, _id: -1 });
export const User = mongoose.model('User', userSchema);
export const Post = mongoose.model('Post', postSchema);
export const Reply = mongoose.model('Reply', replySchema);
export const Like = mongoose.model('Like', likeSchema);
export const Notification = mongoose.model('Notification', notificationSchema);
export const Report = mongoose.model('Report', reportSchema);
