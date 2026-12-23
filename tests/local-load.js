import { check, sleep } from 'k6'
import http from 'k6/http'
export const options = {
  vus: 1,
  iterations: 20,
  maxRedirects: 0,
  thresholds: { checks: ['rate==1'], http_req_failed: ['rate==0'] },
}
export default function () {
  const r = http.get('http://127.0.0.1:3137/api/products')
  check(r, {
    'catalog with 6 prints': (r) => r.status === 200 && r.json('products').length === 6,
  })
  sleep(0.6)
}
