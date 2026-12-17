import node from '@prisma/composer/node';
import { compute, rawPostgres } from '@prisma/composer-prisma-cloud';
import { type } from 'arktype';
import { secretString } from '@prisma/composer/arktype';

export default compute({
  name: 'miniappbackend',
  deps: { db: rawPostgres() },
  input: type({ botToken: secretString() }),
  build: node({
    module: import.meta.url,
    dir: '../dist',
    entry: 'server.js',
    dependencies: 'external',
  }),
});