import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { User } from './models.js';
import { HttpError } from './validation.js';
export const publicUser = (user) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  role: user.role || 'member',
});
export function createAuth(secret) {
  if (typeof secret !== 'string' || secret.length < 32)
    throw new Error('JWT_SECRET must have at least 32 characters.');
  function issue(user) {
    return {
      token: jwt.sign({}, secret, {
        algorithm: 'HS256',
        issuer: 'docnow-forum',
        audience: 'docnow-client',
        subject: String(user._id),
        jwtid: randomUUID(),
        expiresIn: '1h',
      }),
      tokenType: 'Bearer',
      expiresIn: 3600,
      user: publicUser(user),
    };
  }
  async function required(req, res, next) {
    const header = req.get('authorization') || '';
    if (!/^Bearer \S+$/i.test(header))
      throw new HttpError(401, 'Sign in with a Bearer token.');
    let payload;
    try {
      payload = jwt.verify(header.slice(7), secret, {
        algorithms: ['HS256'],
        issuer: 'docnow-forum',
        audience: 'docnow-client',
      });
      if (
        typeof payload.sub !== 'string' ||
        !/^[a-f\d]{24}$/i.test(payload.sub)
      )
        throw new Error('Invalid subject');
    } catch {
      throw new HttpError(401, 'Session invalid or expired. Sign in again.');
    }
    const user = await User.findById(payload.sub);
    if (!user)
      throw new HttpError(401, 'Session invalid or expired. Sign in again.');
    req.user = user;
    next();
  }
  return { issue, required };
}
