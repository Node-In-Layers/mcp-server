import { assert } from 'chai'
import { describe, it } from 'mocha'
import request from 'supertest'
import { create } from '../../src/mcp.js'
import { McpNamespace, RequestCrossLayerProps } from '../../src/types.js'

const createMockContext = () => {
  const makeLogger = (ids: Record<string, string>[] = []): any => ({
    getIds: () => ids,
    getIdLogger: (_name: string, key: string, value: string) =>
      makeLogger([...ids, { [key]: value }]),
    applyData: () => makeLogger(ids),
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
  })

  return {
    config: {
      systemName: 'test-mcp',
      environment: 'test',
      [McpNamespace]: {
        stateless: true,
        server: {
          connection: {
            type: 'http' as const,
            url: 'http://localhost',
            port: 3000,
          },
        },
      },
    },
    log: makeLogger(),
    services: {},
    features: {},
  } as any
}

describe('/src/mcp.ts', () => {
  describe('#addAdditionalRoute()', () => {
    it('should invoke additionalRoute handlers with (req, res, crossLayerProps) instead of Express next', async () => {
      const context = createMockContext()
      const mcp = create(context)

      const captured: {
        argCount?: number
        thirdArgType?: string
        crossLayerProps?: RequestCrossLayerProps
      } = {}

      mcp.addCrossLayerPropMiddleware(async () => ({
        customProp: 'from-middleware',
      }))

      mcp.addAdditionalRoute({
        path: '/login',
        method: 'POST',
        handler: async (req, res, crossLayerProps) => {
          // eslint-disable-next-line functional/immutable-data
          captured.argCount = 3
          // eslint-disable-next-line functional/immutable-data
          captured.thirdArgType = typeof crossLayerProps
          // eslint-disable-next-line functional/immutable-data
          captured.crossLayerProps = crossLayerProps
          res.json({ ok: true, body: req.body })
        },
      })

      const app = await mcp.getApp(context)
      const response = await request(app)
        .post('/login')
        .set('x-client', 'sdk-test')
        .send({ sharedSecretAuth: { secret: 'abc' } })

      assert.equal(response.status, 200)
      assert.deepEqual(response.body, {
        ok: true,
        body: { sharedSecretAuth: { secret: 'abc' } },
      })
      assert.equal(captured.thirdArgType, 'object')
      assert.isArray(captured.crossLayerProps?.logging?.ids)
      assert.isAtLeast(captured.crossLayerProps?.logging?.ids?.length || 0, 1)
      assert.equal(
        captured.crossLayerProps?.requestInfo?.headers['x-client'],
        'sdk-test'
      )
      assert.equal(
        (captured.crossLayerProps as any)?.customProp,
        'from-middleware'
      )
    })

    it('should run afterRouteCallback for additionalRoutes', async () => {
      const context = createMockContext()
      const mcp = create(context)
      const calls: string[] = []

      mcp.addAdditionalRoute({
        path: '/health',
        method: 'GET',
        handler: async (_req, res) => {
          // eslint-disable-next-line functional/immutable-data
          calls.push('handler')
          res.json({ status: 'ok' })
        },
      })

      const app = await mcp.getApp(context, {
        afterRouteCallback: async () => {
          // eslint-disable-next-line functional/immutable-data
          calls.push('after')
        },
      })
      const response = await request(app).get('/health')

      assert.equal(response.status, 200)
      assert.deepEqual(calls, ['handler', 'after'])
    })
  })
})
