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
        PRAISECHARTS_ENCRYPTION_KEY: {value:process.env.PRAISECHARTS_ENCRYPTION_KEY,required:true},
        PRAISECHARTS_CALLBACK_URL: {value:process.env.PRAISECHARTS_CALLBACK_URL,required:true},
        PRAISECHARTS_FRONTEND_URL: {value:process.env.PRAISECHARTS_FRONTEND_URL,required:true},
        ...(process.env.PRAISECHARTS_CONSUMER_KEY&&process.env.PRAISECHARTS_CONSUMER_SECRET?{
          PRAISECHARTS_CONSUMER_KEY: {value:process.env.PRAISECHARTS_CONSUMER_KEY,required:true},
          PRAISECHARTS_CONSUMER_SECRET: {value:process.env.PRAISECHARTS_CONSUMER_SECRET,required:true},
        }:{}),
        ...(process.env.GOOGLE_CALENDAR_CLIENT_ID&&process.env.GOOGLE_CALENDAR_CLIENT_SECRET?{
          GOOGLE_CALENDAR_CLIENT_ID:{value:process.env.GOOGLE_CALENDAR_CLIENT_ID,required:true},
          GOOGLE_CALENDAR_CLIENT_SECRET:{value:process.env.GOOGLE_CALENDAR_CLIENT_SECRET,required:true},
        }:{}),
        APP_ORIGINS: 'https://ninojacobs.github.io,http://127.0.0.1:5180,http://localhost:5180',
      },
    },
  },
});
