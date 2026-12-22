process.env.SUITE = process.argv[2]
require('jest').run(['--runInBand', '--coverage'])
