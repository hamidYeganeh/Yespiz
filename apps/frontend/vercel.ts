const origin = new URL(process.env.YESPIZ_API_ORIGIN?.trim() || 'http://localhost:7030');
if (process.env.VERCEL && origin.protocol !== 'https:') {
  throw new Error('Set YESPIZ_API_ORIGIN to the HTTPS backend origin');
}
if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
  throw new Error('Use an API origin without credentials or path');
}
export const config = {
  framework: 'vite', outputDirectory: 'build',
  rewrites: [
    { source: '/api/:path*', destination: origin.origin + '/api/:path*' },
    { source: '/admin/:path*', destination: '/index.html' },
    { source: '/business/:path*', destination: '/index.html' },
  ],
};
