import path from 'node:path';
export default {
  envDir: path.resolve('tests/local-turno'),
  cacheDir: path.resolve('tests/local-turno/cache'),
  resolve: { alias: {
    '@': path.resolve('.'),
    'server-only': path.resolve('node_modules/next/dist/compiled/server-only/empty.js')
  } },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    setupFiles:['./tests/local-turno/offline.cjs', './tests/local-turno/dobles.mjs'],
    environment:'jsdom',globals:true,testTimeout:15000,
    maxWorkers: 3, fileParallelism:true, cache:false, watch:false
  }
};