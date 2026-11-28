import 'dotenv/config';
import { join } from 'node:path';
import getMongoDbConfig from './src/mongodb-config.cjs';

export = {
  mongodb: {
    ...getMongoDbConfig(),
    options: {},
  },
  migrationsDir: join(__dirname, 'migrations'),
  changelogCollectionName: 'changelog',
  migrationFileExtension: '.js',
  useFileHash: false,
  moduleSystem: 'esm',
};
