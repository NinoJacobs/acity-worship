import { defineConfig } from '@neon/config/v1';
export default defineConfig({
  auth: true,
  functions: {
    acityapi: {
      name: 'Acity Church API',
      source: 'server/index.js',
      env: {
        ADMIN_EMAIL: 'ninojacobs1@gmail.com',
        VAPID_PUBLIC_KEY: {value:process.env.VAPID_PUBLIC_KEY,required:true},
        VAPID_PRIVATE_KEY: {value:process.env.VAPID_PRIVATE_KEY,required:true},
        APP_ORIGINS: 'https://ninojacobs.github.io,http://127.0.0.1:5180,http://localhost:5180',
      },
    },
  },
});
