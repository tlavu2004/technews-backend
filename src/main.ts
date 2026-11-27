import mongoose from 'mongoose';
import { createApp } from './app.js';

try {
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT || 4000));
} catch (error) {
  console.error(error);
  await mongoose.disconnect();
  process.exitCode = 1;
}
