import 'reflect-metadata'
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Module,
  Post,
  Res,
} from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { json, static as assets } from 'express'
import helmet from 'helmet'
import { CheckoutService } from './checkout'
import type { Result } from './ports'
import type { Response } from 'express'
type Tokenizer = {
  publicKey: string
  baseURL: string
  tokenizationKey: (publicKey: string) => Promise<{ pem: string }>
}
const errors = {
  MISSING: 404,
  INVALID_KEY: 400,
  INVALID: 400,
  SOLD_OUT: 409,
  REUSED: 409,
  CHANGED: 409,
  CLOSED: 409,
}
function unwrap<T>(out: Result<T>) {
  if (!out.ok) throw new HttpException({ code: out.error }, errors[out.error])
  return out.value
}

const TOKENIZER = Symbol('Tokenizer')

@Controller('api')
class CheckoutController {
  constructor(
    private readonly service: CheckoutService,
    @Inject(TOKENIZER) private readonly tokenizer: Tokenizer,
  ) {}

  @Get('products') async products() {
    const { publicKey, baseURL } = this.tokenizer
    return { products: await this.service.catalog(), publicKey, baseURL }
  }
  @Get('tokenization-key')
  async key() {
    try {
      return await this.tokenizer.tokenizationKey(this.tokenizer.publicKey)
    } catch {
      throw new HttpException({ code: 'KEY_UNAVAILABLE' }, 502)
    }
  }
  @Get('fulfillment')
  async fulfillment(@Headers('idempotency-key') key: string) {
    return unwrap(await this.service.fulfillment(key))
  }
  @Post('transactions')
  async submit(
    @Headers('idempotency-key') key: string,
    @Body() input: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = unwrap(await this.service.pay(key, input))
    res.status(result.status === 'PENDING' || result.status === 'REVIEW' ? 202 : 200)
    return result
  }
  @Post('transactions/status')
  @HttpCode(200)
  async status(@Headers('idempotency-key') key: string, @Body() options: unknown) {
    return unwrap(await this.service.check(key, options))
  }
}

@Module({ controllers: [CheckoutController] })
class CheckoutModule {}

export async function application(service: CheckoutService, tokenizer: Tokenizer, site?: string) {
  const app = await NestFactory.create(
    {
      module: CheckoutModule,
      providers: [
        { provide: CheckoutService, useValue: service },
        { provide: TOKENIZER, useValue: tokenizer },
      ],
    },
    { bodyParser: false, logger: false, abortOnError: false },
  )
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          frameSrc: ["'none'"],
          workerSrc: ["'none'"],
          scriptSrcAttr: ["'none'"],
          styleSrcAttr: ["'none'"],
          styleSrc: ["'self'"],
          scriptSrc: ["'self'"],
          connectSrc: ["'self'", new URL(tokenizer.baseURL).origin],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          formAction: ["'none'"],
          baseUri: ["'none'"],
          upgradeInsecureRequests: process.env.AWS_LAMBDA_FUNCTION_NAME ? [] : null,
        },
      },
    }),
  )
  app.use((_req: unknown, res: Response, next: () => void) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
    next()
  })
  app.use('/api', (_req: unknown, res: Response, next: () => void) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  app.use(json({ limit: '16kb', strict: true }))
  if (site) {
    app.use('/assets', assets(site + '/assets', { maxAge: '1y', immutable: true }))
    app.use(
      assets(site, {
        setHeaders(res, path) {
          if (path.endsWith('.webp')) res.setHeader('Cache-Control', 'public, max-age=86400')
        },
      }),
    )
  }
  await app.init()
  return app
}
