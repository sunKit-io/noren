# Noren

A standalone reseller storefront for **Misebako**, running on Cloudflare Workers under your own domain. Manage your catalog, retail prices, branding, promo codes, and payment channels in your Misebako workspace—Noren serves a fast storefront to your buyers worldwide.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/misebako/noren)

## What You Get

- **Fast, Global Storefront:** Your product catalog, search, help center, and custom homepage are served from Cloudflare's edge network for fast page loads anywhere.
- **Multi-Language & Multi-Currency:** Automatic language support (English, Simplified Chinese, and Traditional Chinese), display currency conversion, and light/dark appearance switching.
- **Complete Shopping Experience:** Fixed-price and live-quoted items, verification forms, shopping cart, promo codes, affiliate referral links, and seamless checkout handoff.
- **Buyer Accounts & Order Tracking:** Email verification-code sign-in, phone binding, live payment status updates, expandable order cards, delivered items, and self-service cancellation or refund requests.
- **Zero-Code Store Management:** Update products, retail prices, store notices, support links, payment methods, and your own About, Privacy Policy, and FAQ pages directly in Misebako—no redeployment required. You can also choose whether the main store's help articles appear on your storefront.

## Before You Start

You will need:

- A [Cloudflare](https://dash.cloudflare.com/) account (the free Workers plan works).
- A GitHub account (Cloudflare creates a copy of Noren in your account for automatic builds and updates).
- A reseller store in your Misebako main store under **Reseller Stores** (`/workspace/resellers`).

## Quick Start

### 1. Prepare Your Store in Misebako

1. Sign in to your Misebako main store and open **Reseller Stores** (`/workspace/resellers`).
2. Create a store (or open an existing one), set your **Store Name** and **Custom Domain** (for example, `shop.example.com`), and list the products you want to sell.
3. Open the **Deployment** tab and click **Generate & Bind Key**.
4. Keep this tab open—you will copy `UPSTREAM_ORIGIN` and `MIS_API_KEY` into Cloudflare in Step 3.

### 2. Deploy to Cloudflare

1. Click the **Deploy to Cloudflare** button at the top of this page and sign in to Cloudflare and GitHub.
2. Follow the setup wizard. Cloudflare will fork this repository to your GitHub account, automatically create the `NOREN_CACHE` KV namespace, and deploy your Worker.
3. If you open the Worker URL right away, you will see a **Store Coming Soon** page until you add your store credentials below.

### 3. Connect Your Misebako Store

1. In the Cloudflare Dashboard, open your newly created Worker and go to **Settings → Variables and Secrets**.
2. Add the following values from your Misebako **Deployment** tab:

| Name | Type | Description |
| --- | --- | --- |
| `UPSTREAM_ORIGIN` | Text or Secret | Your Misebako main store URL, including `https://` and no trailing path (e.g. `https://store.example.com`). |
| `MIS_API_KEY` | Secret | The store API key generated in your Misebako **Deployment** tab. |
| `MIS_WEBHOOK_SECRET` | Secret | Leave blank in most cases—Noren syncs it from your main store automatically. Set it only if you want to override it manually. |

3. Save and deploy. Refresh your Worker URL and your storefront will be live.

### 4. Connect Your Custom Domain

1. In your Worker's **Settings → Domains & Routes**, click **Add → Custom Domain**.
2. Enter the exact hostname you configured in Misebako (for example, `shop.example.com`).
3. Cloudflare automatically provisions an SSL certificate and routes traffic to your storefront.

## Instant Storefront Updates

Catalog, price, and storefront setting changes sync automatically within a few minutes. If you want changes made in Misebako to appear on your storefront immediately, add the **DNS TXT Verification Record** shown in your Misebako **Deployment** tab:

- **Type:** `TXT`
- **Name:** `_misebako.<your-domain>` (for example, `_misebako.shop.example.com`)
- **Content:** `misebako-reseller=<your-store-id>`

> [!IMPORTANT]
> Never place `MIS_API_KEY` or `MIS_WEBHOOK_SECRET` in DNS records. Only the `misebako-reseller=<your-store-id>` value belongs in the TXT record.

If this record is not configured (or if your domain is IPv6-only), your storefront continues to work normally and refreshes on its regular schedule.

## Keeping Your Store Up to Date

Because Cloudflare deploys from your forked GitHub repository, updating Noren takes one click:

1. Open your forked `noren` repository on GitHub.
2. Click **Sync fork → Update branch**.
3. Cloudflare Workers Builds automatically builds and deploys the new version to your live storefront.

## Troubleshooting

- **Storefront shows "Store Coming Soon":** Verify that both `UPSTREAM_ORIGIN` (with `https://`) and `MIS_API_KEY` are saved in your Worker's **Settings → Variables and Secrets** and deployed.
- **Price or catalog changes aren't showing yet:** Without the DNS TXT verification record, updates refresh automatically every few minutes. Add the TXT record above for instant updates.
- **Buyers can't check out or receive verification codes:** In your Misebako reseller workspace, make sure at least one payment method is enabled under **Payment Channels**, and configure **Human Verification** under **Deployment** if required by the main store.

<details>
<summary>Manual CLI deployment & local development</summary>

Requires **Node.js 24+** and **pnpm 12**.

```sh
pnpm install --frozen-lockfile
cp .dev.vars.example .dev.vars
# Fill in UPSTREAM_ORIGIN and MIS_API_KEY in .dev.vars

pnpm dev         # Run locally
pnpm typecheck   # Run TypeScript checks
pnpm build       # Build production Workers bundle
pnpm deploy      # Deploy with Wrangler / vinext
```

To set secrets via Wrangler CLI:

```sh
wrangler secret put UPSTREAM_ORIGIN
wrangler secret put MIS_API_KEY
```

</details>

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
