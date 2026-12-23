import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm'
import serverless from '@codegenie/serverless-express'
import { CheckoutService } from './checkout'
import { application } from './http'
import { credentials, Sandbox, baseURL, tokenizationKey } from './payments'
import { Inventory } from './store'
import { seed } from './seed'
async function initialize() {
  const { Parameter } = await new SSMClient({}).send(
    new GetParameterCommand({ Name: process.env.PARAMETER, WithDecryption: true }),
  )
  let keys: ReturnType<typeof credentials>
  try {
    if (Parameter?.Type !== 'SecureString' || !Parameter.Value) throw Error()
    keys = credentials(JSON.parse(Parameter.Value))
  } catch {
    throw Error('Sandbox configuration unavailable')
  }
  const service = new CheckoutService(new Inventory(), new Sandbox(keys))
  const app = await application(
    service,
    { publicKey: keys.publicKey, baseURL, tokenizationKey },
    'site',
  )
  const api = serverless({
    app: app.getHttpAdapter().getInstance(),
    respondWithErrors: false,
    binarySettings: { contentTypes: ['image/*', 'font/*', 'application/font-woff'] },
  })
  return { api, service }
}
let cached: ReturnType<typeof initialize> | undefined
export async function handler(
  event: { task?: string },
  context: { getRemainingTimeInMillis?: () => number },
) {
  if (event.task === 'seed') return seed()
  cached ??= initialize().catch((e) => {
    cached = undefined
    throw e
  })
  const { api, service } = await cached
  if (event.task === 'reconcile')
    return service.reconcile(context.getRemainingTimeInMillis?.bind(context))
  return api(event, context, () => undefined)
}
