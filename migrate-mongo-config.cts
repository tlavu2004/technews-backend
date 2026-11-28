import 'dotenv/config';
import { join } from 'node:path';

export = {
  mongodb: {
    url: process.env.MONGODB_URI,
    databaseName: process.env.MONGODB_DATABASE_NAME,
    options: {}
  },
  migrationsDir: join(__dirname, 'migrations'),
  changelogCollectionName: "changelog",
  migrationFileExtension: ".js",
  useFileHash: false,
  moduleSystem: 'esm',
};
