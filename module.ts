import { appRoot } from '@prisma/composer';
import { rawPostgres, variable } from '@prisma/composer-prisma-cloud';
import apiService from './src/service.ts';

export default appRoot('miniapp-backend', ({ provision }) => {
  const db = provision(rawPostgres({ name: 'database' }));
  const botToken = provision(variable.secret({ name: 'BOT_TOKEN' }));
  provision(apiService, {
    deps: { db },
    input: { botToken },
  });
});