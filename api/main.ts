import { CheckoutService } from './checkout'
import { Inventory } from './store'
import { application } from './http'
import { Sandbox, credentials, baseURL, tokenizationKey } from './payments'
async function main() {
  const keys = credentials()
  const service = new CheckoutService(new Inventory(), new Sandbox(keys))
  const app = await application(
    service,
    { publicKey: keys.publicKey, baseURL, tokenizationKey },
    'dist/lambda/site',
  )
  await app.listen(3137, '127.0.0.1')
}
void main()
