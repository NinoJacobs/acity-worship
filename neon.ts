import { defineConfig } from '@neon/config/v1';
export default defineConfig({
  auth: true,
  functions: {
    acityapi: {
      name: 'Acity Church API',
      source: 'server/index.js',
      env: {
        ADMIN_EMAIL: 'ninojacobs1@gmail.com',
        APP_ORIGINS: 'https://ninojacobs.github.io,http://127.0.0.1:5180,http://localhost:5180',
      },
    },
  },
});
