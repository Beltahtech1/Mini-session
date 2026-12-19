// Dedicated PM2 process for the session generator.
// It does not stop, reload, or modify any other PM2 application.
module.exports = {
  apps: [{
    name: 'beltah-md-sessions',
    script: 'server.js',
    cwd: __dirname,
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    watch: false,
    max_memory_restart: '512M',
    restart_delay: 3000,
    kill_timeout: 10000,
    listen_timeout: 10000,
    env: {
      NODE_ENV: 'production',
      PORT: process.env.PORT || '3010',
      DATA_DIR: process.env.DATA_DIR || '/var/lib/beltah-md-sessions/data',
      MAX_ACTIVE_JOBS: process.env.MAX_ACTIVE_JOBS || '4',
      SESSION_API_KEY: process.env.SESSION_API_KEY,
      FRONTEND_ORIGINS: process.env.FRONTEND_ORIGINS || process.env.FRONTEND_ORIGIN || 'https://beltah-md-sessions.vercel.app'
    }
  }]
};
