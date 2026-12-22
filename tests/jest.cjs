process.env.SUITE = process.argv[2]
process.env.SANDBOX_URL = 'https://sandbox.invalid/v1'
require('jest').run([
  '--runInBand',
  ...(process.env.SUITE === 'integration' ? [] : ['--coverage']),
])
