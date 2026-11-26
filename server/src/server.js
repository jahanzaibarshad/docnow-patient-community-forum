import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDatabase } from './database.js';
let server;
try {
  const app = createApp();
  const port = Number(process.env.PORT || 5002);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid PORT.');
  await connectDatabase();
  server = app.listen(port, '0.0.0.0', () =>
    console.log(`DocNow API listening on http://127.0.0.1:${port}`),
  );
  server.on('error', async () => {
    console.error('API could not listen. Check port availability.');
    await mongoose.disconnect();
    process.exitCode = 1;
  });
} catch (error) {
  console.error(
    'DocNow startup failed. Check private environment configuration, Atlas network access and database credentials.',
  );
  await mongoose.disconnect();
  process.exitCode = 1;
}
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    const timer = setTimeout(() => process.exit(1), 10000).unref();
    const close = async () => {
      await mongoose.disconnect();
      clearTimeout(timer);
      process.exit(0);
    };
    if (server) server.close(close);
    else void close();
  });
