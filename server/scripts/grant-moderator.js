import mongoose from 'mongoose';
import { z } from 'zod';
import { connectDatabase } from '../src/database.js';
import { User } from '../src/models.js';
try {
  const email = z.email().parse(process.env.MODERATOR_EMAIL).toLowerCase();
  await connectDatabase();
  const result = await User.updateOne(
    { email },
    { $set: { role: 'moderator' } },
  );
  if (!result.matchedCount) throw new Error('Missing account');
  console.log(
    'Existing account granted moderator access. Sign in again to refresh the displayed role.',
  );
} catch {
  console.error(
    'Moderator provisioning failed. Set MODERATOR_EMAIL privately, verify the account exists, and check Atlas configuration.',
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
