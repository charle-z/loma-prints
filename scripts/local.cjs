const { spawn, spawnSync } = require('node:child_process')
const net = require('node:net')
const { setTimeout: wait } = require('node:timers/promises')
const path = require('node:path')
const alive = () =>
  new Promise((resolve) => {
    const socket = net.connect(8137, '127.0.0.1')
    socket
      .once('connect', () => {
        socket.end()
        resolve(true)
      })
      .once('error', () => resolve(false))
  })
async function run() {
  if (await alive()) throw Error('Port 8137 is busy. Use a dedicated local test database.')
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) throw Error('Local tests require a local database')
  const jar = path.resolve(process.env.DYNAMO_LOCAL || '.local/db')
  const home =
    process.env.JAVA_HOME ||
    spawnSync('java', ['-XshowSettings:properties', '-version'], {
      encoding: 'utf8',
      windowsHide: true,
    })
      .stderr?.match(/java\.home = (.+)/)?.[1]
      .trim()
  const db = spawn(
    home ? path.join(home, 'bin', 'java') : 'java',
    [
      '-Xms16m',
      '-Xmx128m',
      '-XX:TieredStopAtLevel=1',
      '-Djava.library.path=' + path.join(jar, 'DynamoDBLocal_lib'),
      '-jar',
      path.join(jar, 'DynamoDBLocal.jar'),
      '-sharedDb',
      '-inMemory',
      '-disableTelemetry',
      '-port',
      '8137',
    ],
    {
      stdio: 'inherit',
      windowsHide: true,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        HOME: jar,
      },
    },
  )
  try {
    for (let i = 0; i < 80 && !(await alive()); i++) await wait(250)
    if (!(await alive())) throw Error('DynamoDB Local unavailable')
    const child = spawn(process.execPath, process.argv.slice(2), {
      stdio: 'inherit',
      env: { ...process.env, TABLE: 'loma-local' },
    })
    process.exitCode = await new Promise((resolve) => child.once('exit', (n) => resolve(n ?? 1)))
  } finally {
    db.kill()
  }
}
run()
