import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { client, ready, server } from '@serenity-kit/opaque'
import { TOTP } from 'otpauth'
import { database } from '../../../misebako/src/core/db'
import { ensureRuntimeConfig, sealSystemSecrets } from '../../../misebako/src/core/config/runtime-config'
import { postEntry } from '../../../misebako/src/modules/commerce/server/orders'
import { scale } from '../../../misebako/src/core/shared/money'
import { configuredOpaqueSetup } from '../../../misebako/src/modules/identity/server/auth/opaque-setup'
import { enrolledFactor } from '../../../misebako/tests/fixtures/totp-fixture'
import { manageOffer } from '../../../misebako/src/modules/catalog/server/local-offers'
import { registerProvider } from '../../../misebako/src/modules/plugins/server/jobs'
import { setPlatformRole } from '../../../misebako/scripts/lib/platform-role'
import { bindResellerKey, createReseller, saveResellerItems } from '../../../misebako/src/modules/resellers/server/workspace-service'
import { createResellerPromo } from '../../../misebako/src/modules/resellers/server/marketing'
import { human } from '../../../misebako/src/modules/identity/server/auth/session'

const db = database()
const currency = 'USD'
const unit = scale(currency)

async function createUser(opts: { email: string; name: string; accountName: string; password: string; balanceUsd: number; mfa?: boolean; platformRole?: string }) {
  await ready
  const reg = client.startRegistration({ password: opts.password })
  const { registrationResponse } = server.createRegistrationResponse({
    serverSetup: process.env.OPAQUE_SERVER_KEY!,
    userIdentifier: opts.email,
    registrationRequest: reg.registrationRequest,
  })
  const { registrationRecord } = client.finishRegistration({
    password: opts.password,
    registrationResponse,
    clientRegistrationState: reg.clientRegistrationState,
  })
  const identityId = randomUUID()
  const factor = opts.mfa ? new TOTP({ issuer: 'Misebako', label: opts.email }) : null
  const opaqueSetup = await configuredOpaqueSetup()
  const account = await db.account.create({ data: { name: opts.accountName } })
  await db.identity.create({
    data: {
      id: identityId,
      email: opts.email,
      name: opts.name,
      emailVerified: true,
      ...(factor && { totp: enrolledFactor(identityId, factor.secret.base32), lastCounter: BigInt(factor.counter() - 1) }),
      credentials: {
        create: {
          id: randomUUID(),
          accountId: identityId,
          providerId: 'opaque',
          registrationRecord,
          opaqueSetupId: opaqueSetup.setupId,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
    },
  })
  const member = await db.member.create({
    data: { accountId: account.id, identityId, role: 'OWNER', roleSlug: 'owner', name: opts.name },
  })
  await db.$transaction(tx => postEntry(tx, account.id, null, `NOREN_E2E_${account.id}`, 'CREDIT', BigInt(opts.balanceUsd) * unit, 0n))
  if (opts.platformRole) {
    await db.$transaction(tx => setPlatformRole(tx, 'grant', opts.email, opts.platformRole!, 'noren-e2e'))
  }
  return { identityId, accountId: account.id, memberId: member.id, email: opts.email, password: opts.password }
}

async function main() {
  try {
    await db.shop.upsert({ where: { id: 1 }, create: { id: 1, currency }, update: {} })
    const configs = [
      ['site', { titleEn: 'MainStore SecretBrand', titleZhCn: '主站保密品牌', titleZhHk: '主站保密品牌', subtitleEn: 'Upstream', supportEmail: 'up@main.invalid', privacyEmail: 'priv@main.invalid' }, {}],
      ['features', { guestCheckoutEnabled: true, resellersEnabled: true, resellerCoolingDays: 7, resellerMaxMarkupBps: 20000, userApiMode: 'open' }, {}],
      ['mail', { provider: 'resend', from: 'store@main.invalid', transactionalMailEnabled: true }, { resendApiKey: 're_test' }],
      ['security', { botCheckProvider: 'none', botCheckLogin: false, botCheckSignup: false, botCheckGuest: false, botCheckPayment: false }, {}],
    ] as const
    for (const [key, valueJson, secrets] of configs) {
      await db.systemConfig.upsert({
        where: { key },
        create: { key, valueJson, secretCiphertext: sealSystemSecrets(key, secrets), revision: 1 },
        update: { valueJson, secretCiphertext: sealSystemSecrets(key, secrets), revision: 1 },
      })
    }
    await ensureRuntimeConfig(true)

    await db.category.create({
      data: {
        slug: 'passes',
        name: 'Passes',
        translations: { create: [{ locale: 'en-US', name: 'Passes' }, { locale: 'zh-CN', name: '通行证' }, { locale: 'zh-HK', name: '通行證' }] },
      },
    })
    await db.sku.create({
      data: {
        id: 'studio-pass',
        categorySlug: 'passes',
        featuredRank: 1,
        title: 'Studio Pass',
        description: 'Instant encrypted digital pass.',
        unitMinor: 30n * unit,
        translations: {
          create: [
            { locale: 'en-US', title: 'Studio Pass', description: 'Instant encrypted digital pass.' },
            { locale: 'zh-CN', title: '工作室通行证', description: '即时加密数字通行证。' },
            { locale: 'zh-HK', title: '工作室通行證', description: '即時加密數碼通行證。' },
          ],
        },
      },
    })
    await db.sku.create({
      data: {
        id: 'manual-svc',
        categorySlug: 'passes',
        featuredRank: 2,
        fulfillmentMode: 'MANUAL',
        title: 'Concierge Setup',
        description: 'Manual hands-on onboarding.',
        unitMinor: 50n * unit,
      },
    })
    await db.$transaction(tx => registerProvider(tx, 'feedback-test'))
    await db.sku.create({ data: {
      id: 'session-quote', title: 'Session Quote', description: 'Direct quote fixture', unitMinor: unit, providerId: 'feedback-test',
      supplierPricingMode: 'FIXED', fulfillmentMode: 'DIRECT', merchantFixedPrice: true, allowBackorder: true,
      quoteForm: [{ key: 'plan', label: 'Plan' }, { key: 'session', label: 'ChatGPT Session', type: 'credential' }],
    } })
    await db.helpArticle.create({
      data: {
        slug: 'getting-started',
        published: true,
        featuredRank: 1,
        updatedBy: 'noren-e2e',
        translations: {
          create: [
            {
              locale: 'en-US',
              title: 'How Digital Delivery Works',
              summary: 'Instant encrypted codes and manual concierge delivery.',
              body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Open your order details after checkout and click Reveal to view your encrypted redeem code.' }] }] },
            },
            {
              locale: 'zh-CN',
              title: '数字商品发货说明',
              summary: '自动发放加密兑换码与人工履约说明。',
              body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '付款完成后前往订单详情页点击查看，即可解密领取您的数字凭证。' }] }] },
            },
          ],
        },
      },
    })

    const admin = await createUser({ email: 'admin@noren-e2e.test', name: 'Admin', accountName: 'Admin HQ', password: 'AdminPass!2026', balanceUsd: 500, mfa: true, platformRole: 'super_admin' })
    const buyer = await createUser({ email: 'buyer@noren-e2e.test', name: 'Buyer', accountName: 'Buyer Co', password: 'BuyerPass!2026', balanceUsd: 100 })
    const reseller = await createUser({ email: 'reseller@noren-e2e.test', name: 'Reseller', accountName: 'Reseller Co', password: 'ResellerPass!2026', balanceUsd: 200, mfa: true })

    const adminVer = (await db.identity.findUniqueOrThrow({ where: { id: admin.identityId }, select: { version: true } })).version
    const adminSess = randomUUID()
    await db.authSession.create({
      data: { id: adminSess, token: randomUUID(), userId: admin.identityId, memberId: admin.memberId, version: adminVer, mfa: true, verifiedFactor: 'totp', createdAt: new Date(), updatedAt: new Date(), expiresAt: new Date(Date.now() + 3600_000) },
    })
    const adminActor = await db.$transaction(tx => human(tx, { userId: admin.identityId, id: adminSess }))
    await db.$transaction(tx => manageOffer(tx, adminActor, { action: 'restock', skuId: 'studio-pass', codes: ['NOREN-CODE-001', 'NOREN-CODE-002', 'NOREN-CODE-003'], batchLabel: 'Noren E2E Batch' }))

    const resVer = (await db.identity.findUniqueOrThrow({ where: { id: reseller.identityId }, select: { version: true } })).version
    const resSess = randomUUID()
    await db.authSession.create({
      data: { id: resSess, token: randomUUID(), userId: reseller.identityId, memberId: reseller.memberId, version: resVer, mfa: true, verifiedFactor: 'totp', createdAt: new Date(), updatedAt: new Date(), expiresAt: new Date(Date.now() + 3600_000) },
    })
    const resActor = await db.$transaction(tx => human(tx, { userId: reseller.identityId, id: resSess }))
    const store = await db.$transaction(tx =>
      createReseller(tx, resActor, {
        name: 'Noren Digital',
        domain: 'noren-e2e.example.test',
        notice: '24/7 digital delivery',
        supportEmail: 'help@noren-e2e.example.test',
      }),
    )
    const { token } = await db.$transaction(tx => bindResellerKey(tx, resActor, store.id, { expectedKeyId: null }))
    await db.$transaction(tx =>
      saveResellerItems(tx, resActor, store.id, {
        items: [
          { skuId: 'studio-pass', retailUnitMinor: String(36n * unit), sortOrder: 1, active: true },
          { skuId: 'manual-svc', retailUnitMinor: String(60n * unit), sortOrder: 2, active: true },
          { skuId: 'session-quote', pricingMode: 'FIXED', retailUnitMinor: String(2n * unit), sortOrder: 3, active: true },
        ],
      }),
    )
    await db.$transaction(tx =>
      createResellerPromo(tx, resActor, store.id, {
        code: 'FLOORBLOCK',
        kind: 'PERCENT_OFF',
        discountBps: 2500, // $36 * 0.75 = $27 < $30 wholesale floor -> must be rejected
        minOrderMinor: '0',
        skuIds: [],
        maxUses: 10,
        active: true,
      }),
    )
    await db.$transaction(tx =>
      createResellerPromo(tx, resActor, store.id, {
        code: 'NOREN10',
        kind: 'PERCENT_OFF',
        discountBps: 1000, // $36 * 0.9 = $32.40 >= $30 wholesale floor -> valid
        minOrderMinor: '0',
        skuIds: [],
        maxUses: 10,
        active: true,
      }),
    )

    writeFileSync(
      process.env.NOREN_E2E_CREDS!,
      JSON.stringify({ buyer, resellerStore: { id: store.id, name: store.name, apiKey: token } }, null, 2),
    )
  } finally {
    await db.$disconnect()
  }
}

main().then(() => process.exit(0)).catch(err => { console.error(err); process.exit(1) })
