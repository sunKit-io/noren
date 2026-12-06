'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import {
  ActionIcon,
  Avatar,
  Box,
  Button,
  Container,
  EmptyState,
  Flex,
  Group,
  Menu,
  Paper,
  Stack,
  Text,
  ThemeIcon,
} from '@mantine/core'
import { useMounted } from '@mantine/hooks'
import { formatPrice } from '@misebako/sdk/money'
import { mailtoHref, type ResellerLocale, type ResellerPublicInfo } from '@misebako/sdk/schemas'
import { AlertTriangle, CircleUserRound, ClipboardList, LogIn, LogOut, RefreshCw, Settings } from 'lucide-react'
import { AccountAvatar } from '@misebako/ui/account-avatar'
import { PersonName } from '@misebako/ui/person-name'
import { personName } from '@misebako/sdk/person-name'
import { AccountShell, accountNavCurrent } from '@misebako/ui/account-shell'
import {
  navCurrent,
  SkipLink,
  StoreFooter,
  StoreHeader,
  StoreNotice,
  type StoreFooterGroup,
} from '@misebako/ui/store-chrome'
import { CartLink } from '@/components/checkout/cart-provider'
import { useBuyer } from '@/components/orders/buyer-provider'
import { useNorenMessages, type NorenMessages } from '@/i18n/context'
import { activeSocialLinks } from '@/shared/catalog'
import { AppearanceMenu } from './appearance-menu'
import { RegionMenu } from './display-currency'

export type ResellerStoreHeaderInfo = Pick<
  ResellerPublicInfo,
  'name' | 'notice' | 'domain' | 'supportEmail' | 'socialLinks'
>

interface NorenAppShellProps {
  locale: ResellerLocale
  store?: ResellerStoreHeaderInfo | null
  children: ReactNode
}

export function NorenAppShell({ locale, store, children }: NorenAppShellProps) {
  const pathname = usePathname()
  const mounted = useMounted()
  const { session, signOut } = useBuyer()
  const msgs = useNorenMessages()
  const nav = msgs.nav
  const footer = msgs.footer
  const ordT = msgs.orders
  const storeName = store?.name ?? nav.defaultStoreName

  const accountName = session ? personName({ email: session.email, name: session.profile?.customName ?? null }, 'self') : null
  const walletLine = session && session.walletAvailableMinor !== null
    ? `${ordT.walletBalanceLabel}: ${formatPrice(BigInt(session.walletAvailableMinor), session.currency, locale)}`
    : null
  const accountAvatar = session ? (
    session.profile ? (
      <AccountAvatar profile={session.profile} size={28} />
    ) : (
      <Avatar size={28} radius="xl" color="blue" aria-hidden="true">
        {session.email[0]?.toUpperCase() ?? 'U'}
      </Avatar>
    )
  ) : (
    <CircleUserRound size={20} aria-hidden="true" />
  )

  // One list for the header menu and the account sidebar, so both name and mark the same pages.
  const accountEntries = accountNavEntries(nav, pathname)
  const accountIdentity = session ? (
    <Group gap="sm" wrap="nowrap">
      {session.profile ? (
        <AccountAvatar profile={session.profile} size={40} />
      ) : (
        <Avatar size={40} radius="xl" color="blue" aria-hidden="true">
          {session.email[0]?.toUpperCase() ?? 'U'}
        </Avatar>
      )}
      {accountName && <PersonName name={accountName} fw={600} notes={[walletLine]} />}
    </Group>
  ) : null

  const accountControl = !mounted ? (
    <ActionIcon
      component={Link}
      href={session ? '/orders' : '/account'}
      size="input-sm"
      variant="subtle"
      color="gray"
      aria-label={nav.account}
    >
      {accountAvatar}
    </ActionIcon>
  ) : (
    <Menu position="bottom-end" width={264} shadow="md" radius="md" returnFocus>
      <Menu.Target>
        <ActionIcon size="input-sm" variant="subtle" color="gray" aria-label={nav.account}>
          {accountAvatar}
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="account-menu">
        {!session ? (
          <>
            <Menu.Item component={Link} href="/account" leftSection={<LogIn size={16} aria-hidden />}>
              {nav.signIn}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item component={Link} href="/orders" leftSection={<ClipboardList size={16} aria-hidden />}>
              {nav.orders}
            </Menu.Item>
          </>
        ) : (
          <>
            <Menu.Label>
              <Group gap="sm" wrap="nowrap" py={4}>
                {session.profile ? (
                  <AccountAvatar profile={session.profile} size={38} />
                ) : (
                  <Avatar size={38} radius="xl" color="blue" aria-hidden="true">
                    {session.email[0]?.toUpperCase() ?? 'U'}
                  </Avatar>
                )}
                {accountName && <PersonName name={accountName} fw={600} notes={[walletLine]} />}
              </Group>
            </Menu.Label>
            <Menu.Divider />
            {accountEntries.map(({ href, label, Icon, current }) => (
              <Menu.Item
                key={href}
                component={Link}
                href={href}
                className="account-menu-item"
                aria-current={current}
                leftSection={<Icon size={16} strokeWidth={1.75} aria-hidden />}
              >
                {label}
              </Menu.Item>
            ))}
            <Menu.Divider />
            <Menu.Item
              onClick={() => void signOut({ scope: 'current' })}
              leftSection={<LogOut size={16} aria-hidden />}
            >
              {ordT.signOut}
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  )

  const links = [
    { href: '/', label: nav.home },
    { href: '/products', label: nav.products },
    { href: '/help', label: nav.help },
    { href: '/about', label: nav.about },
  ].map(link => ({ ...link, current: navCurrent(pathname, link.href) }))

  const activeSocials = activeSocialLinks(store?.socialLinks)
  const footerGroups: StoreFooterGroup[] = [
    {
      title: footer.shop,
      links: [
        { href: '/products', label: nav.products },
        { href: '/cart', label: nav.cart },
        { href: '/orders', label: nav.orders },
      ],
    },
    {
      title: footer.resources,
      links: [
        { href: '/help', label: footer.helpCenter },
        ...activeSocials.map(social => ({ href: social.href, label: social.label, external: true })),
      ],
    },
    {
      title: nav.about,
      links: [
        { href: '/about', label: footer.aboutUs },
        { href: '/privacy', label: footer.privacy },
      ],
    },
  ]

  return (
    <Flex direction="column" mih="100dvh">
      <SkipLink href="#main-content">{nav.skip}</SkipLink>

      {store?.notice && pathname !== '/account' && !pathname.startsWith('/orders') && (
        <StoreNotice label={msgs.storefront.announcementLabel}>{store.notice}</StoreNotice>
      )}

      <StoreHeader
        LinkComponent={Link}
        title={storeName}
        navLabel={nav.navLabel}
        links={links}
        tools={
          <>
            <Group gap="xs" wrap="nowrap">
              <AppearanceMenu locale={locale} />
              <RegionMenu />
            </Group>
            <Group gap="xs" wrap="nowrap">
              <CartLink locale={locale} active={pathname === '/cart'} />
              {accountControl}
            </Group>
          </>
        }
      />

      <Box component="main" id="main-content" tabIndex={-1} flex={1}>
        <Container size="lg" py="xl">
          {session && (pathname === '/account' || pathname === '/orders' || pathname.startsWith('/orders/')) ? (
            <AccountShell
              LinkComponent={Link}
              navLabel={nav.account}
              identity={accountIdentity}
              groups={[{
                key: 'account',
                items: accountEntries.map(({ href, label, Icon, current }) => ({ href, label, current, icon: <Icon strokeWidth={1.75} /> })),
              }]}
            >
              {children}
            </AccountShell>
          ) : children}
        </Container>
      </Box>

      <StoreFooter
        LinkComponent={Link}
        title={storeName}
        description={footer.description}
        supportEmail={store?.supportEmail ? { href: mailtoHref(store.supportEmail), label: store.supportEmail } : null}
        groups={footerGroups}
      />
    </Flex>
  )
}

/** The signed-in buyer's own pages, in the order the sidebar and the header menu show them. */
function accountNavEntries(nav: NorenMessages['nav'], pathname: string) {
  const entries = [
    { href: '/orders', label: nav.orders, Icon: ClipboardList },
    { href: '/account', label: nav.accountSettings, Icon: Settings },
  ]
  const active = accountNavCurrent(pathname, entries)
  return entries.map(entry => ({ ...entry, current: active?.href === entry.href ? active.current : undefined }))
}

export function UnavailableView({
  reason,
}: {
  locale?: ResellerLocale
  reason: 'suspended' | 'disabled' | 'unconfigured' | 'error'
}) {
  const msgs = useNorenMessages()
  const t = msgs.unavailable
  const title =
    reason === 'suspended'
      ? t.suspendedTitle
      : reason === 'disabled'
        ? t.disabledTitle
        : reason === 'unconfigured'
          ? t.unconfiguredTitle
          : t.errorTitle
  const body =
    reason === 'suspended'
      ? t.suspendedBody
      : reason === 'disabled'
        ? t.disabledBody
        : reason === 'unconfigured'
          ? t.unconfiguredBody
          : t.errorBody

  return (
    <Paper withBorder radius="md" p="xl" maw={560} mx="auto" mt="xl">
      <EmptyState
        icon={(
          <ThemeIcon
            size={48}
            radius="xl"
            variant="light"
            color={reason === 'unconfigured' ? 'gray' : reason === 'suspended' ? 'orange' : 'red'}
          >
            <AlertTriangle size={24} aria-hidden />
          </ThemeIcon>
        )}
      >
        <EmptyState.Title order={1}>{title}</EmptyState.Title>
        <EmptyState.Description>{body}</EmptyState.Description>
        <EmptyState.Actions>
          {reason === 'suspended' ? (
            <Button component={Link} href="/orders" variant="light">
              {msgs.account.openOrders}
            </Button>
          ) : (
            <Button
              variant="light"
              size="xs"
              leftSection={<RefreshCw size={14} aria-hidden />}
              onClick={() => window.location.reload()}
            >
              {t.retry}
            </Button>
          )}
        </EmptyState.Actions>
      </EmptyState>
    </Paper>
  )
}
