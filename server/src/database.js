import mongoose from 'mongoose';
import { User, Post, Reply, Like, Notification, Report } from './models.js';
export async function connectDatabase(uri = process.env.MONGODB_URI) {
  if (!uri) throw new Error('Configure MONGODB_URI privately in server/.env.');
  try {
    await mongoose.connect(uri, {
      dbName: 'docnow_forum',
      serverSelectionTimeoutMS: 10000,
    });
    const topology = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!topology.setName && topology.msg !== 'isdbgrid')
      throw new Error(
        'DocNow interactions require MongoDB replica-set transactions.',
      );
    await Promise.all(
      [User, Post, Reply, Like, Notification, Report].map((model) =>
        model.init(),
      ),
    );
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
}
