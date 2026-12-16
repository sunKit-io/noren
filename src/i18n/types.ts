import type { SharedBuyerMessages, SharedNotificationMessages, SharedProfileMessages } from '@misebako/i18n'
import type { ResellerCheckoutRecord, ResellerOrderState, ResellerOriginalRefundResponse, ResellerShortagePolicy } from '@misebako/sdk/schemas'
import type { OrderItemDisplayState } from '@misebako/ui/order-status'

export interface HelpFaqItem {
  id: string
  topic: string
  question: string
  answer: string
}

export interface NorenMessages {
  nav: {
    skip: string
    navLabel: string
    loadingPage: string
    defaultStoreName: string
    home: string
    products: string
    help: string
    about: string
    privacy: string
    orders: string
    account: string
    accountSettings: string
    signIn: string
    cart: string
    region: string
    close: string
  }
  account: {
    title: string
    securitySection: string
    signInTitle: string
    welcome: (store: string) => string
    signInSubtitle: string
    signedInAs: string
    mainAccountLinked: string
    guestOnlyBadge: string
    walletBalanceLabel: string
    walletManageHint: string
    sessionsTitle: string
    sessionsSubtitle: string
    staySignedIn: {
      title: string
      description: string
      dontAskAgain: string
      remember: string
      notNow: string
    }
    sessionsEmpty: string
    sessionsEmptyHint: string
    currentDevice: string
    otherDevice: string
    signedInAt: string
    expiresAt: string
    revoke: string
    revokeConfirm: string
    cancel: string
    revokeOthers: string
    revokeOthersConfirm: string
    revokeAll: string
    revokeAllTitle: string
    revokeAllHint: string
    revokeAllConfirm: string
    revokedOne: string
    revokedOthers: (count: number) => string
    actionError: string
    refresh: string
    openOrders: string
    openCart: string
  }
  appearance: {
    title: string
    auto: string
    light: string
    dark: string
  }
  region: {
    title: string
    ariaLabel: (language: string, currency: string) => string
    language: string
    currency: string
    back: string
    search: string
    clearSearch: string
    searchCurrency: string
    noLanguage: string
    noLanguageFor: (query: string) => string
    noCurrency: string
    noCurrencyFor: (query: string) => string
    missingFx: string
    missingRate: (currency: string, base: string) => string
  }
  storefront: {
    ordersNav: string
    searchPlaceholder: string
    searchAction: string
    allCategories: string
    categories: string
    viewAll: string
    featured: string
    emptyFeatured: string
    emptyCatalogHint: string
    inStock: string
    stockRemaining: (count: number) => string
    backorder: string
    outOfStock: string
    dynamicPriceLabel: string
    stalePriceLabel: string
    compareAtSave: string
    viewDetails: string
    emptyCatalog: string
    noSearchMatches: string
    noSearchMatchesFor: (query: string) => string
    clearSearch: string
    clearFilters: string
    supportLabel: string
    announcementLabel: string
    itemCount: (count: number) => string
    resultCount: (count: string) => string
    sortLabel: string
    sortFeatured: string
    sortPriceAsc: string
    sortPriceDesc: string
    inStockOnly: string
    homeGuidesHeading: string
    allGuides: string
    readMore: string
    featuredBadge: string
    updatedOn: (date: string) => string
    relatedGuidesHeading: string
    quickFaqHeading: string
  }
  unavailable: {
    suspendedTitle: string
    suspendedBody: string
    disabledTitle: string
    disabledBody: string
    unconfiguredTitle: string
    unconfiguredBody: string
    errorTitle: string
    errorBody: string
    retry: string
  }
  product: {
    backToStore: string
    backToProducts: string
    variant: string
    purchaseModeLabel: string
    productDetails: string
    quantity: string
    subtotal: string
    holdAmount: string
    total: string
    savings: string
    purchaseMode: string
    fulfillmentMode: {
      REDEEM_CODE: string
      DIRECT: string
      MANUAL: string
    }
    delivery: { instant: string; manual: string; supplier: string; backorder: string }
    proceedToCheckout: string
    addToCart: string
    addConfiguredToCart: string
    addedToCart: string
    inCart: (count: number) => string
    cartLimit: (max: number) => string
    cartRemaining: (remaining: number, inCart: number) => string
    cartLimitReached: (inCart: number) => string
    quantityOverMax: (max: number) => string
    checkoutRedirecting: string
    checkoutError: string
    quoteError: string
    requiredFieldError: (field: string) => string
    detailsHeading: string
    stockAvailable: (count: number) => string
    stockUnlimited: string
    outOfStock: string
    quotingStatus: string
    quoteDeclined: string
    quoteExpired: string
    reQuote: string
    cancelQuote: string
    credentialPrivacyNote: string
    backorderBadge: string
    targetAccount: string
    eligibility: string
    stepRange: (min: string, max: string, step: string) => string
    invalidStep: string
    toggleSecret: string
    selectPlaceholder: string
  }
  gallery: {
    title: string
    view: (index: number) => string
    previous: string
    next: string
  }
  cart: {
    title: string
    items: string
    configuredItemsHeading: string
    fixedItemsHeading: string
    summary: string
    selectAll: string
    select: (title: string) => string
    removeItemAria: (title: string) => string
    quantityAria: (title: string) => string
    empty: string
    emptyHint: string
    browse: string
    viewCart: string
    remove: string
    removed: (title: string) => string
    undo: string
    cancel: string
    removeConfiguredError: string
    addConfiguredError: string
    reQuote: string
    expiredBadge: string
    validUntilLabel: (time: string) => string
    total: string
    full: string
    unavailable: string
    checkout: string
    checkoutBusy: string
    maxStockHint: (max: number) => string
    adjustQuantity: (quantity: number) => string
    reviewQuantities: string
    promoCodeLabel: string
    applyPromo: string
    clearPromo: string
    checkingPromo: string
    validPromo: string
    promoApplied: (code: string) => string
    promoDiscountLabel: string
    count: (count: number) => string
    referralCodeLabel: string
    referralPlaceholder: string
    referralAppliedNote: (code: string) => string
  }
  help: {
    title: string
    subtitle: string
    searchPlaceholder: string
    allTopics: string
    noMatches: string
    noMatchesFor: (query: string) => string
    clearSearch: string
    clearFilters: string
    contactTitle: string
    contactHint: string
    faqs: HelpFaqItem[]
  }
  about: {
    title: string
    subtitle: string
    highlights: Array<{ title: string; body: string }>
    contactHeading: string
    contactBody: string
  }
  privacy: {
    title: string
    subtitle: string
    sections: Array<{ title: string; body: string }>
    contactHeading: string
  }
  footer: {
    shop: string
    resources: string
    support: string
    aboutUs: string
    helpCenter: string
    privacy: string
    description: string
  }
  notFound: {
    title: string
    description: string
    backHome: string
  }
  orders: {
    orderRef: (ref: string) => string
    paid: string
    searchLabel: string
    searchPlaceholder: string
    clearSearch: string
    searching: string
    searchMatches: SharedBuyerMessages['orders']['searchMatches']
    searchNoMatchTitle: string
    searchNoMatch: SharedBuyerMessages['orders']['searchNoMatch']
    autoRefresh: SharedBuyerMessages['orders']['autoRefresh']
    searchAll: string
    resumeCheckout: string
    resumeCheckoutHint: string
    checkoutOpen: string
    toPayTab: string
    moreItems: (count: number) => string
    showItems: (count: number) => string
    hideItems: string
    deliveredOf: (done: number, total: number) => string
    reorder: string
    pagination: string
    page: (current: number, total: number) => string
    previous: string
    next: string
    awaitingPayment: string
    checkoutRecordState: Record<ResellerCheckoutRecord['state'], string>
    resellerRefundStatus: Record<NonNullable<ResellerCheckoutRecord['refundStatus']>, string>
    resellerSettleFailedNote: string
    title: string
    backToStore: string
    signInTitle: string
    signInSubtitle: string
    emailLabel: string
    emailPlaceholder: string
    continueSignIn: string
    checkingEmail: string
    redirectingSignIn: string
    accountSignInNotice: string
    codeSentToast: string
    codeLabel: string
    verifyCode: string
    verifyingCode: string
    resendCode: string
    resendIn: (sec: number) => string
    startOver: string
    signedInAs: string
    signOut: string
    emptyOrders: string
    emptyOrdersHint: string
    noOrdersMatch: string
    filterLabel: string
    allStatuses: string
    openStatuses: string
    clearFilter: string
    browse: string
    searchOrderHint: string
    searchOrderPlaceholder: string
    searchOrderAction: string
    itemId: string
    copyOrderId: string
    orderIdCopied: string
    productLabel: string
    statusColumn: string
    amountColumn: string
    actionsColumn: string
    viewOrder: string
    viewOrderFor: (title: string) => string
    statusLabel: Record<OrderItemDisplayState<ResellerOrderState>, string>
    actionRequired: SharedBuyerMessages['orders']['actionRequired']
    fulfillmentModeLabel: string
    policyLabel: string
    policyValue: Record<ResellerShortagePolicy, string>
    deadlineLabel: string
    refundUntilLabel: string
    cartLabelTag: string
    accountMaskTag: string
    refundApproved: string
    refundNotice: string
    refundDeclinedNotice: string
    priceChangedNotice: string
    reQuoteProduct: string
    actionError: string
    loadError: string
    retryLoad: string
    reasonLabels: Record<string, string>
    unknownReason: string
    quantityLabel: string
    quantityText: (qty: number) => string
    totalPaidLabel: string
    createdAtLabel: string
    deliveriesTitle: string
    reveal: string
    hide: string
    copyCode: string
    copied: string
    copyAllCodes: string
    copiedAllCodes: string
    downloadCodes: string
    recentOnDeviceTitle: string
    recentOnDeviceHint: string
    forgetDeviceOrders: string
    promoCodeLabel: string
    originalTotalLabel: string
    discountLabel: string
    partialRefundedLabel: string
    refundedItemsLabel: string
    needsInputLabel: string
    needsInputNote: string
    needsInputSubmit: string
    needsInputSuccess: string
    needsInputUpdate: (label?: string) => string
    needsInputUpdateOptional: (label?: string) => string
    needsInputUpdateHint: string
    cancelOrder: string
    cancelOrderWarning: string
    cancelOrderConfirm: string
    requestRefund: string
    requestRefundWarning: string
    requestRefundConfirm: string
    submittingLabel: string
    exchangingGrant: string
    exchangeFailed: string
    authFailed: string
    invalidOtpLength: string
    botCheckRequired: string
    orderCount: (count: number) => string
  }
  originalRefund: {
    title: string
    request: string
    withdraw: string
    amount: string
    wire: string
    available: string
    hint: string
    closeHint: string
    closeRequest: string
    withdrawHint: string
    unavailable: string
    range: (minimum: string, maximum: string) => string
    states: Record<NonNullable<ResellerOriginalRefundResponse['details']>['state'], string>
  }
  botCheck: {
    failed: string
    unavailable: string
    retry: string
    reload: string
  }
  profile: SharedProfileMessages
  notifications: SharedNotificationMessages
  phone: {
    sectionTitle: string
    verifiedBadge: string
    unverifiedBadge: string
    currentPhone: string
    bindButton: string
    rebindButton: string
    changeNumber: string
    verifyEmailFirstHint: string
    verifyEmailFirstButton: string
    verifyEmailTitle: string
    verifyEmailSubtitle: string
    unavailableNotice: string
    modalBindTitle: string
    modalRebindTitle: string
    rebindStep1Title: string
    rebindStep1Desc: (mask: string) => string
    oldPhoneLostHint: string
    rebindStep2Title: string
    rebindStep2Desc: string
    callingCodeLabel: string
    phoneNumberLabel: string
    codeLabel: string
    sendCode: string
    resendIn: (sec: number) => string
    verifyAndBind: string
    verifyOldContinue: string
    verifyAndRebind: string
    codeSentHint: (mask: string) => string
    bindSuccess: string
    rebindSuccess: string
    failedFallback: string
  }
  errors: Record<string, string>
}
