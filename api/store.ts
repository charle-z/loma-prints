import { randomInt } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  UpdateCommand,
  QueryCommand,
  TransactWriteCommand,
  PutCommand,
} from '@aws-sdk/lib-dynamodb'
import { Order, Store, StockEffect, success, fail } from './ports'
import { Product, Shipping } from '../shared/checkout'
export const TableName = process.env.TABLE || 'loma-local'
const client = new DynamoDBClient(
  process.env.AWS_LAMBDA_FUNCTION_NAME
    ? {}
    : {
        region: 'us-east-1',
        endpoint: 'http://127.0.0.1:8137',
        credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
      },
)
export const db = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})
const row = (pk: string, sk = 'payment') => ({ pk, sk })
const reasons = (e: unknown): string[] =>
  e instanceof Error &&
  e.name === 'TransactionCanceledException' &&
  'CancellationReasons' in e &&
  Array.isArray(e.CancellationReasons)
    ? e.CancellationReasons.map((r) => r.Code).filter((code) => code !== 'None')
    : []

async function write(command: TransactWriteCommand) {
  for (let attempt = 0; ; attempt++) {
    try {
      await db.send(command)
      return
    } catch (error) {
      const codes = reasons(error)
      if (attempt >= 2 || !codes.length || codes.some((code) => code !== 'TransactionConflict'))
        throw error
      await delay(randomInt(10, 40) * 2 ** attempt)
    }
  }
}
const conditionFailed = (e: unknown) =>
  e instanceof Error && e.name === 'ConditionalCheckFailedException'
const retentionSeconds = 86400 * 7
const ttl = () => Math.floor(Date.now() / 1000) + retentionSeconds

function paymentGuard(previous: Order, effect: StockEffect) {
  const unchanged = '#s=:expected AND checks=:before'
  if (previous.status === 'REVIEW') {
    return {
      condition: `${unchanged} AND #r=:remote AND pollLimitReached=:yes`,
      values: { ':expected': 'REVIEW', ':yes': true },
    }
  }

  const pending = { ':expected': 'PENDING' }
  if (!previous.remote || effect === 'hold') return { condition: unchanged, values: pending }

  // A final reply may arrive after a concurrent poll for the same payment.
  const samePaymentAfterPoll = '#r=:remote AND checks=:after'
  const stillOpen = '#s=:expected OR (#s=:review AND pollLimitReached=:yes)'
  return {
    condition: `(${unchanged}) OR (${samePaymentAfterPoll} AND (${stillOpen}))`,
    values: { ...pending, ':review': 'REVIEW', ':yes': true },
  }
}

export class Inventory implements Store {
  async catalog() {
    const { Items = [] } = await db.send(
      new QueryCommand({
        TableName,
        KeyConditionExpression: 'pk = :p',
        ExpressionAttributeValues: { ':p': 'prints' },
        ConsistentRead: true,
      }),
    )
    return Items.map(({ id, price, stock, fee, shipping }) => ({
      id,
      price,
      stock,
      fee,
      shipping,
    }))
  }
  async fulfillment(pk: string) {
    const { Items = [] } = await db.send(
      new QueryCommand({
        TableName,
        KeyConditionExpression: 'pk = :pk',
        ExpressionAttributeValues: { ':pk': pk },
        ProjectionExpression: 'sk, #r, #p, #s, #e',
        ExpressionAttributeNames: {
          '#r': 'reference',
          '#s': 'state',
          '#p': 'product',
          '#e': 'expires',
        },
        ConsistentRead: true,
      }),
    )
    const now = Math.floor(Date.now() / 1000)
    const active = Items.filter((x) => x.sk !== 'payment' && x.expires > now)
    if (!active.length) return fail('MISSING')
    const row = active.find((x) => x.sk === 'delivery')
    return success({
      customerRecorded: active.some((x) => x.sk === 'customer'),
      delivery: row ? { reference: row.reference, product: row.product, state: row.state } : null,
    })
  }
  async read(pk: string) {
    const { Item } = await db.send(
      new GetCommand({ TableName, Key: row(pk), ConsistentRead: true }),
    )
    if (Item?.closed) return fail('CLOSED')
    if (!Item) return fail('MISSING')
    const { reference, product, amount, fingerprint, status, remote, due, checks } = Item
    return success<Order>({
      attemptId: pk,
      reference,
      product,
      amount,
      fingerprint,
      status,
      remote: remote ?? undefined,
      modified: Item.modified,
      pollLimitReached: Item.pollLimitReached,
      due,
      checks,
    })
  }
  async closeIfMissing(pk: string) {
    try {
      await db.send(
        new PutCommand({
          TableName,
          Item: { ...row(pk), closed: true, expires: ttl() },
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      )
    } catch (e) {
      if (!conditionFailed(e)) throw e
    }
  }
  async reserve(order: Order, product: Product, customer: Shipping) {
    const { attemptId, ...record } = order
    const expires = ttl()
    try {
      await write(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName,
                Item: {
                  ...row(attemptId),
                  ...record,
                  queue: 'pending',
                  price: product.price,
                  shipping: product.shipping,
                  fee: product.fee,
                  created: Date.now(),
                },
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
            { Put: { TableName, Item: { ...row(attemptId, 'customer'), ...customer, expires } } },
            {
              Update: {
                TableName,
                Key: row('prints', product.id),
                ConditionExpression:
                  'stock > :zero AND price = :p AND fee = :f AND shipping = :s',
                UpdateExpression: 'SET stock = stock - :one',
                ExpressionAttributeValues: {
                  ':zero': 0,
                  ':one': 1,
                  ':p': product.price,
                  ':f': product.fee,
                  ':s': product.shipping,
                },
              },
            },
          ],
        }),
      )
      return success(order)
    } catch (e) {
      if (reasons(e).includes('ConditionalCheckFailed')) return fail('CONFLICT')
      throw e
    }
  }
  async claimReview(order: Order, now: number) {
    try {
      await db.send(
        new UpdateCommand({
          TableName,
          Key: row(order.attemptId),
          UpdateExpression: 'SET modified=:now',
          ConditionExpression:
            '#s=:review AND pollLimitReached=:yes AND #r=:remote AND modified=:prior AND created>:cutoff',
          ExpressionAttributeNames: { '#s': 'status', '#r': 'remote' },
          ExpressionAttributeValues: {
            ':review': 'REVIEW',
            ':yes': true,
            ':remote': order.remote,
            ':prior': order.modified,
            // Allow the lookup to finish before the delivery address expires.
            ':cutoff': now - retentionSeconds * 1000 + 60000,
            ':now': now,
          },
        }),
      )
      return true
    } catch (e) {
      if (conditionFailed(e)) return false
      throw e
    }
  }
  async save(previous: Order, next: Order, effect: StockEffect) {
    const stopPolling = next.status !== 'PENDING'
    const guard = paymentGuard(previous, effect)
    const values = {
      ...guard.values,
      ':status': next.status,
      ':before': previous.checks,
      ':after': next.checks,
      ':remote': next.remote ?? null,
      ':limit': next.pollLimitReached ?? false,
      ':due': next.due,
      ':now': Date.now(),
    }
    try {
      await write(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName,
                Key: row(previous.attemptId),
                UpdateExpression:
                  'SET #s=:status, checks=:after, #r=:remote, modified=:now, pollLimitReached=:limit' +
                  (stopPolling ? ' REMOVE #q, due' : ', due=:due'),
                ConditionExpression: guard.condition,
                ExpressionAttributeNames: {
                  '#s': 'status',
                  '#r': 'remote',
                  ...(stopPolling ? { '#q': 'queue' } : {}),
                },
                ExpressionAttributeValues: values,
              },
            },
            ...(effect === 'assign'
              ? [
                  {
                    Put: {
                      TableName,
                      Item: {
                        ...row(previous.attemptId, 'delivery'),
                        product: previous.product,
                        reference: previous.reference,
                        state: 'ASSIGNED',
                        expires: ttl(),
                      },
                      ConditionExpression: 'attribute_not_exists(pk)',
                    },
                  },
                ]
              : []),
            ...(effect === 'release'
              ? [
                  {
                    Update: {
                      TableName,
                      Key: row('prints', previous.product),
                      UpdateExpression: 'SET stock=stock+:one',
                      ExpressionAttributeValues: { ':one': 1 },
                    },
                  },
                ]
              : []),
          ],
        }),
      )
      return next
    } catch (e) {
      if (reasons(e).includes('ConditionalCheckFailed')) {
        const winner = await this.read(previous.attemptId)
        if (winner.ok) return winner.value
      }
      throw e
    }
  }
  async due(now: number) {
    const { Items = [] } = await db.send(
      new QueryCommand({
        TableName,
        IndexName: 'due-index',
        KeyConditionExpression: '#q=:p AND due<=:now',
        ExpressionAttributeNames: { '#q': 'queue' },
        ExpressionAttributeValues: { ':p': 'pending', ':now': now },
        Limit: 10,
      }),
    )
    return Items.map(({ pk, due }) => ({ attemptId: String(pk), due: Number(due) }))
  }
  async defer(pk: string, due: number) {
    try {
      await db.send(
        new UpdateCommand({
          TableName,
          Key: row(pk),
          UpdateExpression: 'SET due = :later',
          ConditionExpression: '#s = :pending AND due = :prior',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: {
            ':pending': 'PENDING',
            ':prior': due,
            ':later': Date.now() + 60000,
          },
        }),
      )
    } catch (e) {
      if (!conditionFailed(e)) throw e
    }
  }
}
