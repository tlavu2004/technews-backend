function getMongoDbConfig() {
  const env = process.env;
  const host = env.MONGODB_HOST || '127.0.0.1';
  const port = env.MONGODB_PORT || env.MONGO_LOCAL_PORT || '27017';
  const replicaSet = env.MONGODB_REPLICA_SET || 'rs0';
  const uri = env.MONGODB_URI;

  return {
    url: uri || `mongodb://${host}:${port}/?replicaSet=${encodeURIComponent(replicaSet)}&directConnection=true`,
    databaseName: env.MONGODB_DATABASE || env.MONGODB_DATABASE_NAME || (uri ? undefined : 'technews_dev'),
  };
}

export = getMongoDbConfig;
