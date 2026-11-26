import { z } from 'zod';
export const password = z
  .string()
  .min(10)
  .refine(
    (value) => Buffer.byteLength(value, 'utf8') <= 72,
    'Password must be at most 72 UTF-8 bytes.',
  );
const email = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
export const registerInput = z
  .object({ name: z.string().trim().min(2).max(80), email, password })
  .strict();
export const loginInput = z
  .object({
    email,
    password: z
      .string()
      .min(1)
      .refine(
        (value) => Buffer.byteLength(value, 'utf8') <= 72,
        'Password must be at most 72 UTF-8 bytes.',
      ),
  })
  .strict();
export const postInput = z
  .object({
    title: z.string().trim().min(3).max(160),
    body: z.string().trim().min(1).max(5000),
    visibility: z.enum(['public', 'private']).default('public'),
  })
  .strict();
export const replyInput = z
  .object({
    body: z.string().trim().min(1).max(2000),
    clientReplyId: z.uuid().optional(),
  })
  .strict();
export const pageInput = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(20).default(20),
  })
  .strict();
export const feedInput = pageInput
  .extend({
    before: z
      .string()
      .regex(/^[a-f\d]{24}$/i, 'Invalid feed cursor.')
      .optional(),
  })
  .refine(
    (value) => !value.before || value.page === 1,
    'Do not combine a cursor with a numbered page.',
  );
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function parse(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(
      400,
      `${issue.path.join('.') || 'request'}: ${issue.message}`,
    );
  }
  return result.data;
}
export function validId(req, res, next) {
  if (!/^[a-f\d]{24}$/i.test(req.params.id))
    throw new HttpError(400, 'Invalid post ID.');
  next();
}
