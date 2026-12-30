// Keep authenticated Preview traffic out of the live ordering system.
const live = 'https://yespiz-api.vercel.app';
const staging = 'https://yespiz-api-git-stabilization-vercel-rc-hamidyeganehs-projects.vercel.app';
const production = process.env.VERCEL_ENV === 'production';
const api = production ? live : staging;

export const config = {
  framework: 'vite',
  outputDirectory: 'build',
  rewrites: [
    { source: '/api/:path*', destination: api + '/api/:path*' },
    { source: '/admin/:path*', destination: '/index.html' },
    { source: '/business/:path*', destination: '/index.html' },
  ],
};
