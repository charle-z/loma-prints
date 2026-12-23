import { CreateTableCommand } from '@aws-sdk/client-dynamodb'
import { PutCommand } from '@aws-sdk/lib-dynamodb'
import type { posters } from '../shared/checkout'
import { db, TableName } from './store'

export async function seed() {
  const stockByPrint = {
    colina: 12,
    rio: 8,
    cumbre: 5,
    cristo: 6,
    gato: 6,
    fernando: 6,
  } satisfies Record<(typeof posters)[number]['id'], number>
  for (const [id, stock] of Object.entries(stockByPrint)) {
    try {
      await db.send(
        new PutCommand({
          TableName,
          Item: {
            pk: 'prints',
            sk: id,
            id,
            price: 4200000,
            fee: 200000,
            shipping: 800000,
            stock,
          },
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      )
    } catch (e) {
      if (!(e instanceof Error && e.name === 'ConditionalCheckFailedException')) throw e
    }
  }
}

export async function setup() {
  try {
    await db.send(
      new CreateTableCommand({
        TableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
          { AttributeName: 'queue', AttributeType: 'S' },
          { AttributeName: 'due', AttributeType: 'N' },
        ],
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
        GlobalSecondaryIndexes: [
          {
            IndexName: 'due-index',
            KeySchema: [
              { AttributeName: 'queue', KeyType: 'HASH' },
              { AttributeName: 'due', KeyType: 'RANGE' },
            ],
            Projection: { ProjectionType: 'KEYS_ONLY' },
          },
        ],
      }),
    )
  } catch (e) {
    if (!(e instanceof Error && e.name === 'ResourceInUseException')) throw e
  }
  await seed()
}
if (require.main === module) void setup()
