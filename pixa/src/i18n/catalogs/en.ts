import { pluralEn } from '../plural';
import type { Catalog } from '../types';
import { errorsEn } from './errors.en.generated';

/**
 * The English catalog: the same keys as ar.ts, in natural English rather
 * than word for word. Typed as `Catalog`, so a missing or extra key, or a
 * dropped `{placeholder}`, fails `tsc`.
 *
 * It loads on its own (a separate chunk), only when someone picks English.
 * British spelling ("Cancelled"), dates day first, a 12-hour clock: the
 * conventions of English in the Gulf.
 */
export const en: Catalog = {
  shell: {
    app: {
      name: 'PIXA',
      shortName: 'PIXA',
      description: 'Point of sale, inventory and repairs for mobile phone shops',
    },
    notFound: {
      title: 'Page not found',
      description: 'The link may have changed, or the page was removed.',
      action: 'Go back home',
    },
    routeError: {
      title: 'Something went wrong',
      fix: 'Reload PIXA. If it happens again, tell us what you were doing just before.',
      action: 'Reload PIXA',
    },
  },

  language: {
    label: 'Language',
    ar: 'العربية',
    en: 'English',
    switchFailed: 'Couldn’t change the language',
    switchFailedFix: 'Check the connection, then try again.',
  },

  nav: {
    today: 'Today',
    sell: 'Sell',
    sales: 'Sales',
    repairs: 'Repairs',
    inventory: 'Inventory',
    customers: 'Customers',
    reports: 'Reports',
    store: 'Online store',
    addons: 'Add-ons',
    settings: 'Settings',
    scan: 'Scan',
    more: 'More',
    account: 'Account',
    signOut: 'Sign out',
  },

  navShort: {
    store: 'Store',
  },

  screens: {
    sell: {
      parked: 'Parked sales',
      shift: 'Shift',
    },
    sales: {
      invoices: 'Invoices',
      returns: 'Returns',
      storeOrders: 'Store orders',
      repairInvoices: 'Repair invoices',
    },
    repairs: {
      tickets: 'Tickets',
      board: 'Technician board',
      warranties: 'Warranties',
    },
    inventory: {
      products: 'Products',
      devices: 'Devices',
      receiving: 'Receiving',
      stocktake: 'Stocktake',
      suppliers: 'Suppliers',
      purchaseOrders: 'Purchase orders',
      transfers: 'Transfers',
    },
    customers: {
      loyalty: 'Loyalty',
      campaigns: 'Campaigns',
    },
    reports: {
      salesProfit: 'Sales and profit',
      vat: 'VAT',
      inventoryValuation: 'Inventory valuation',
      shifts: 'Shifts',
      finance: 'Finance',
    },
    store: {
      storefront: 'Storefront',
      orders: 'Orders',
      shipping: 'Shipping',
    },
    addons: {
      monthlyBill: 'Your monthly bill',
    },
    settings: {
      shop: 'Shop',
      branches: 'Branches',
      team: 'Team and roles',
      subscription: 'Subscription',
      printing: 'Printing and devices',
      receipt: 'Receipt',
    },
    pages: {
      device: 'Device',
      deviceHistory: 'Device history',
      invoice: 'Invoice',
      customer: 'Customer',
      ticket: 'Ticket',
    },
  },

  frame: {
    documentTitle: '{screen} · PIXA',
    skipToContent: 'Skip to content',
    sections: 'Sections',
    notAdded: '{section}, add-on not active',
    search: {
      open: 'Search',
      title: 'Search PIXA',
      label: 'Search for a screen, device, invoice or customer',
      placeholder: 'A screen, an IMEI, an invoice number or a phone',
      screens: 'Screens',
      records: 'Records',
      inSection: '{screen}, in {section}',
      empty: 'Nothing matches “{query}”',
      emptyFix: 'Try another word, or type the whole number.',
      failed: 'Couldn’t search the records',
      failedFix: 'Check the connection, then search again.',
      types: {
        unit: 'Device',
        document: 'Document',
        customer: 'Customer',
        product: 'Product',
        repair: 'Repair ticket',
        order: 'Store order',
      },
    },
    scan: {
      description: 'Scan the barcode of a device, product or invoice, or type the number.',
      aim: 'Point the camera at the barcode',
      starting: 'Starting the camera',
      manual: 'Type the number',
      denied: 'The camera isn’t allowed',
      deniedFix: 'Allow it in the browser’s settings, or type the number.',
      unavailable: 'No camera is available',
      unavailableFix: 'Type the number, or scan it with the scanner.',
      failed: 'Couldn’t start the camera reader',
      failedFix: 'Check the connection, then open Scan again, or type the number.',
    },
    branch: {
      current: 'Branch: {branch}',
      choose: 'Choose a branch',
      switched: 'You’re now in {branch}',
      paused: 'Paused',
    },
    sell: {
      exit: 'Leave selling',
    },
    forbidden: {
      title: 'You can’t open {screen}',
      description: 'Your role doesn’t include this screen. Ask the owner for it if you need it.',
      back: 'Back to {screen}',
    },
    placeholder: {
      title: '{screen} is being built',
      description: 'This screen comes in a later stage of PIXA.',
    },
    update: {
      ready: 'A new version of PIXA is ready',
      action: 'Update',
    },
    noShop: {
      title: 'You haven’t joined a shop yet',
      description: 'Ask the shop’s owner to add you to their team.',
    },
  },

  roles: {
    owner: 'Owner',
    manager: 'Manager',
    cashier: 'Cashier',
    technician: 'Technician',
    accountant: 'Accountant',
  },

  addons: {
    base: 'PIXA plan',
    extra_branch: 'Extra branch',
    repairs: 'Repairs',
    online_store: 'Online store',
    loyalty_marketing: 'Loyalty and marketing',
    accounting: 'Accounting',
    message_credits: 'Message credits',
  },

  addonPitches: {
    extra_branch: 'A branch with its own shift, invoice sequence and issuing unit, and transfers between branches.',
    repairs: 'Tickets, customer approval, deposits, parts, the technician’s board and warranties.',
    online_store: 'A storefront in the shop’s brand, online payment, shipping and orders.',
    loyalty_marketing: 'Points in three tiers, coupons, offers and campaigns.',
    accounting: 'The accountant’s workspace, shift entries, expenses, financial reports and export to accounting software.',
    message_credits: 'WhatsApp receipts, repair updates and campaigns.',
  },

  actions: {
    save: { label: 'Save', done: 'Saved' },
    cancel: { label: 'Cancel', done: 'Cancelled' },
    close: { label: 'Close', done: 'Closed' },
    add: { label: 'Add', done: 'Added' },
    edit: { label: 'Edit', done: 'Edited' },
    delete: { label: 'Delete', done: 'Deleted' },
    search: {
      label: 'Search',
      done: pluralEn({ zero: 'No results', one: '1 result', other: '{count} results' }),
    },
    scan: { label: 'Scan', done: 'Scanned' },
    retry: { label: 'Try again', done: 'That worked' },
  },

  counts: {
    devices: pluralEn({ zero: 'No devices', one: '1 device', other: '{count} devices' }),
    items: pluralEn({ zero: 'No items', one: '1 item', other: '{count} items' }),
    invoices: pluralEn({ zero: 'No invoices', one: '1 invoice', other: '{count} invoices' }),
  },

  time: {
    justNow: 'just now',
    minutesAgo: pluralEn({ zero: 'less than a minute ago', one: '1 minute ago', other: '{count} minutes ago' }),
    hoursAgo: pluralEn({ zero: 'less than an hour ago', one: '1 hour ago', other: '{count} hours ago' }),
    daysAgo: pluralEn({ zero: 'today', one: 'yesterday', other: '{count} days ago' }),
    inMinutes: pluralEn({ zero: 'in less than a minute', one: 'in 1 minute', other: 'in {count} minutes' }),
    inHours: pluralEn({ zero: 'in less than an hour', one: 'in 1 hour', other: 'in {count} hours' }),
    inDays: pluralEn({ zero: 'today', one: 'tomorrow', other: 'in {count} days' }),
  },

  format: {
    date: '{day} {month} {year}',
    dayMonth: '{day} {month}',
    weekdayDate: '{weekday}, {day} {month} {year}',
    weekdayDayMonth: '{weekday}, {day} {month}',
    time: '{hour}:{minute} {dayPeriod}',
    dateTime: '{date}, {time}',
  },

  design: {
    currency: 'riyals',
    copy: 'Copy number',
    copied: 'Number copied',
    copyFailed: 'Couldn’t copy automatically. The number is selected, so copy it by hand.',
    loading: 'Loading',
    goBack: 'Go back',
    notifications: 'Notifications',

    table: {
      selectAll: 'Select all results',
      selectRow: 'Select {row}',
      selected: '{count} selected',
      clearSelection: 'Clear selection',
      results: pluralEn({ zero: 'No results', one: '1 result', other: '{count} results' }),
      shownOfTotal: '{shown} of {total}',
      sort: 'Sort',
      sortOption: '{column}: {order}',
      sortOrder: {
        text: { ascending: 'A to Z', descending: 'Z to A' },
        number: { ascending: 'Lowest first', descending: 'Highest first' },
        date: { ascending: 'Oldest first', descending: 'Newest first' },
      },
      noResults: 'No results',
      noResultsFix: 'Try another word, or remove some filters.',
      loadingMore: 'Loading more',
      loadMoreFailed: 'The rest of the results didn’t load. Check the connection, then try again.',
    },

    filters: {
      title: 'Filters',
      button: pluralEn({ zero: 'Filters', one: 'Filters, 1 active', other: 'Filters, {count} active' }),
      clearAll: 'Clear all',
      remove: 'Remove “{filter}”',
      search: 'Search: {query}',
      chip: '{filter}: {values}',
      separator: ',',
      showResults: 'Show results',
      active: 'Active filters',
      period: {
        all: 'All days',
        today: 'Today',
        yesterday: 'Yesterday',
        thisWeek: 'This week',
        thisMonth: 'This month',
        custom: 'Custom',
        from: 'From',
        to: 'To',
        range: '{from} – {to}',
        since: 'From {day}',
        until: 'Until {day}',
      },
    },

    stepper: {
      stepOf: 'Step {step} of {total}',
      done: 'Done',
      current: 'Current',
      upcoming: 'Not started',
    },

    numPad: {
      keys: 'Number pad',
      backspace: 'Delete last digit',
      clear: 'Clear',
      quickAmounts: 'Quick amounts',
      exact: 'Exact',
    },

    scan: {
      imeiInvalid: 'This IMEI isn’t valid.',
      imeiInvalidFix: 'One of its digits is wrong. Compare it with the number on the box, or dial *#06# on the device.',
    },

    access: {
      addAddon: 'Add {addon}',
      perMonth: 'a month, before VAT',
      notInShop: 'This feature isn’t on in your shop',
      notInShopFix: 'Ask the owner to turn it on.',
      ended: '{addon} has ended. Its data stays readable.',
      readOnly: 'The shop is read-only because the subscription has stopped',
      readOnlyFixOwner: 'Pay from {screen}, and everything comes back at once.',
      readOnlyFixTeam: 'The owner can pay from {screen}, and everything comes back at once.',
      renew: 'Pay the subscription',
      heldReadOnly: 'Paused in read-only mode',
      heldNeedsAddon: 'Needs the {addon} add-on',
      addAfterRenew: 'You can add it once the subscription is paid.',
    },
  },

  errors: errorsEn,

  entities: {
    shop: 'the shop',
    settings: 'the settings',
    role: 'the role',
    attachment: 'the attachment',
    invoice: 'the invoice',
    order: 'the order',
    product: 'the product',
    unit: 'the device',
    repair_ticket: 'the repair ticket',
    trade_in: 'the trade-in',
    stock_adjustment: 'the stock adjustment',
    expense: 'the expense',
  },

  statuses: {
    unit: {
      in_stock: 'In stock',
      reserved: 'Reserved',
      sold: 'Sold',
      in_repair: 'In repair',
      in_transfer: 'In transfer',
      faulty: 'Faulty',
      returned_to_supplier: 'With the supplier',
      written_off: 'Written off',
    },
    zatca: {
      queued: 'Waiting to be signed',
      signed: 'Signed',
      simulated: 'Simulated',
      reported: 'Reported',
      reported_with_warnings: 'Reported with warnings',
      cleared: 'Cleared',
      cleared_with_warnings: 'Cleared with warnings',
      reported_without_clearance: 'Reported without clearance',
      rejected: 'Rejected',
      not_applicable: 'No e-invoicing',
    },
  },

  demo: {
    title: 'The demo',
    description: 'A sample shop in a full Postgres database that runs in this browser. What you do here stays here and reaches no one.',
    opening: 'Getting the demo ready',
    openTime: 'Time to open',
    duration: '{duration} ms',
    fromSnapshot: 'First visit: from the snapshot',
    fromBrowser: 'From this browser’s data',
    thisTabRuns: 'This tab runs the database',
    otherTabRuns: 'Another tab runs the database',
    shop: 'Shop',
    role: 'Role',
    repairsPrice: 'The repairs add-on:',
    noPrices: 'Prices are the owner’s alone',
    clock: 'Demo clock',
    trialEnds: 'The trial ends {when}',
    readOnly: 'Read-only mode',
    shopName: 'Shop name',
    switchRole: { label: 'Switch role', done: 'Role switched' },
    advanceDay: { label: 'Move the clock a day ahead', done: 'The clock moved a day ahead' },
    reset: { label: 'Start the demo over', done: 'The demo started over' },
    boot: 'Getting the sample shop ready…',
    reload: 'Reload',
    tryAs: {
      owner: 'Try as the owner',
      manager: 'Try as a manager',
      cashier: 'Try as a cashier',
      technician: 'Try as a technician',
      accountant: 'Try as an accountant',
    },
    actingAs: {
      owner: 'You’re now trying it as the owner',
      manager: 'You’re now trying it as a manager',
      cashier: 'You’re now trying it as a cashier',
      technician: 'You’re now trying it as a technician',
      accountant: 'You’re now trying it as an accountant',
    },
    resetConfirm: {
      title: 'Start the demo over?',
      description: 'The sample shop goes back to how it was at first, in every tab, and you’re the owner again. What you changed in it is erased for good.',
    },
  },
};
