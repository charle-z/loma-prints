const { buildSync } = require('esbuild')
const report = buildSync({
  entryPoints: ['dist/api/cloud.js'],
  bundle: true,
  minify: true,
  platform: 'node',
  target: 'node22',
  outfile: 'dist/lambda/index.js',
  metafile: true,
  external: [
    '@nestjs/microservices',
    '@nestjs/websockets/*',
    '@nestjs/microservices/*',
    'class-transformer',
    'class-validator',
    'class-transformer/*',
  ],
})
console.log('Runtime bundle bytes', report.metafile.outputs['dist/lambda/index.js'].bytes)
