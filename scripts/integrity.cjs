const fs = require('node:fs')
const { createHash } = require('node:crypto')
const root = 'dist/lambda/site'
const path = root + '/index.html'
const html = fs.readFileSync(path, 'utf8')
const assets = []
const output = html.replace(
  /(src|href)="(\/assets\/[\w-]+\.(?:js|css))"/g,
  (attribute, _, file) => {
    const hash = createHash('sha384')
      .update(fs.readFileSync(root + file))
      .digest('base64')
    assets.push(file)
    return attribute + ' integrity="sha384-' + hash + '"'
  },
)
if (
  assets.length !== 2 ||
  html.split('<script').length !== 2 ||
  !assets.some((p) => p.endsWith('.js')) ||
  !assets.some((p) => p.endsWith('.css'))
)
  throw Error('Review the new script or style inventory before packaging')
fs.writeFileSync(path, output)
