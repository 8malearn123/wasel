// With their extensions: vite.config.ts reads this catalog for the web app manifest (scripts/pwa.ts).
import { pluralAr } from '../plural.ts';
import { errorsAr } from './errors.ar.generated.ts';

/**
 * The Arabic catalog, and the source of every key. English (en.ts) must have
 * exactly the same keys: TypeScript fails until it does.
 *
 * - Each screen has one name, used in the menu, its title, search and
 *   messages (docs/design/ia.md). Take it from `nav` and `screens`; never
 *   write it again elsewhere.
 * - Buttons are verbs, and an action keeps its name from the button to its
 *   success message (`actions`).
 * - `{name}` is a placeholder; t() requires it. A counted phrase is a
 *   `pluralAr` with all six forms and `{count}` where the number goes.
 *
 * How to add a key: ../README.md.
 */
export const ar = {
  shell: {
    /** The app's own name, where the system shows it: the installed app (the web manifest) and the tab's title. */
    app: {
      name: 'PIXA',
      shortName: 'PIXA',
      description: 'نقطة البيع والمخزون والصيانة لمحلات الجوالات',
    },
    notFound: {
      title: 'الصفحة غير موجودة',
      description: 'ربما تغيّر الرابط أو حُذفت الصفحة.',
      action: 'ارجع إلى الرئيسية',
    },
    routeError: {
      title: 'حدث خطأ غير متوقع',
      fix: 'أعد تحميل PIXA. وإن تكرر الخطأ، فأخبرنا بما كنت تفعله قبله.',
      action: 'أعد تحميل PIXA',
    },
  },

  /** Each language by its own name, the same in every catalog. */
  language: {
    label: 'اللغة',
    ar: 'العربية',
    en: 'English',
    /** The other language did not load (offline): what happened, and how to fix it. */
    switchFailed: 'تعذّر تغيير اللغة',
    switchFailedFix: 'تأكد من الاتصال، ثم أعد المحاولة.',
  },

  /** The sections of docs/design/ia.md, and the mobile tab bar's own items. */
  nav: {
    today: 'اليوم',
    sell: 'البيع',
    sales: 'المبيعات',
    repairs: 'الصيانة',
    inventory: 'المخزون',
    customers: 'العملاء',
    reports: 'التقارير',
    store: 'المتجر الإلكتروني',
    addons: 'الإضافات',
    settings: 'الإعدادات',
    scan: 'مسح',
    more: 'المزيد',
    account: 'الحساب',
    signOut: 'سجّل الخروج',
  },

  /**
   * Shorter names, where a section's full name does not fit: the tab bar
   * below 1024px, an icon over its name. Only the names that need one; the
   * rest use `nav` as they are.
   */
  navShort: {
    store: 'المتجر',
  },

  /** The screens inside each section (one tab level at most), and the pages reached by search or scan. */
  screens: {
    sell: {
      parked: 'المعلّقة',
      shift: 'الوردية',
    },
    sales: {
      invoices: 'الفواتير',
      returns: 'المرتجعات',
      storeOrders: 'طلبات المتجر',
      repairInvoices: 'فواتير الصيانة',
    },
    repairs: {
      tickets: 'التذاكر',
      board: 'لوحة الفني',
      warranties: 'الضمانات',
    },
    inventory: {
      products: 'الأصناف',
      devices: 'الأجهزة',
      receiving: 'الاستلام',
      stocktake: 'الجرد',
      suppliers: 'الموردون',
      purchaseOrders: 'أوامر الشراء',
      transfers: 'التحويلات',
    },
    customers: {
      loyalty: 'الولاء',
      campaigns: 'الحملات',
    },
    reports: {
      salesProfit: 'المبيعات والربح',
      vat: 'الضريبة',
      inventoryValuation: 'تقييم المخزون',
      shifts: 'الورديات',
      finance: 'المالية',
    },
    store: {
      storefront: 'الواجهة',
      orders: 'الطلبات',
      shipping: 'الشحن',
    },
    addons: {
      monthlyBill: 'فاتورتك الشهرية',
    },
    settings: {
      shop: 'المحل',
      branches: 'الفروع',
      team: 'الفريق والأدوار',
      subscription: 'الاشتراك',
      printing: 'الطباعة والأجهزة',
      receipt: 'الإيصال',
    },
    pages: {
      device: 'الجهاز',
      deviceHistory: 'سيرة الجهاز',
      invoice: 'الفاتورة',
      customer: 'العميل',
      ticket: 'التذكرة',
    },
  },

  /**
   * The frame (plan 2.5): the navigation, search, scanning, the branch, and
   * the page around every screen. Screen and section names are `nav` and
   * `screens`, never written again here.
   */
  frame: {
    /** The browser tab's title: «المخزون · PIXA». */
    documentTitle: '{screen} · PIXA',
    /** The first thing the keyboard reaches: past the navigation, to the screen. */
    skipToContent: 'انتقل إلى المحتوى',
    /** The navigation, as screen readers name it: the sidebar and the tab bar. */
    sections: 'الأقسام',
    /** A section or tab of an add-on the shop does not have, as read to the owner beside its «+» (ia.md rule 4). */
    notAdded: '{section}، إضافة غير مفعّلة',
    search: {
      /** The button that opens search (⌘K). */
      open: 'ابحث',
      title: 'ابحث في PIXA',
      /** The field, as read: what can be found. */
      label: 'ابحث عن شاشة أو جهاز أو فاتورة أو عميل',
      placeholder: 'اسم شاشة، أو IMEI، أو رقم فاتورة، أو جوال',
      /** The two groups of results. */
      screens: 'الشاشات',
      records: 'السجلات',
      /** A screen inside a section, as read: «الجرد، في المخزون». */
      inSection: '{screen}، في {section}',
      empty: 'لا شيء يطابق «{query}»',
      emptyFix: 'جرّب كلمة أخرى، أو اكتب الرقم كاملًا.',
      /** `search_global` failed (offline, say): what happened, and how to fix it. */
      failed: 'تعذّر البحث في السجلات',
      failedFix: 'تأكد من الاتصال، ثم ابحث مرة أخرى.',
      /** What each record is, by `search_global`'s `type`. */
      types: {
        unit: 'جهاز',
        document: 'مستند',
        customer: 'عميل',
        product: 'صنف',
        repair: 'تذكرة صيانة',
        order: 'طلب من المتجر',
      },
    },
    /** «مسح» on a phone: the camera, and the number typed by hand. */
    scan: {
      description: 'امسح باركود الجهاز أو الصنف أو الفاتورة، أو اكتب الرقم.',
      /** Over the viewfinder. */
      aim: 'وجّه الكاميرا إلى الباركود',
      starting: 'جارٍ تشغيل الكاميرا',
      /** The field under the camera. */
      manual: 'اكتب الرقم',
      denied: 'لم يُسمح باستخدام الكاميرا',
      deniedFix: 'اسمح بها من إعدادات المتصفح، أو اكتب الرقم.',
      unavailable: 'لا توجد كاميرا متاحة',
      unavailableFix: 'اكتب الرقم، أو امسحه بالقارئ.',
      /** The camera reader did not load (offline, say). */
      failed: 'تعذّر تشغيل قارئ الكاميرا',
      failedFix: 'تأكد من الاتصال ثم افتح «مسح» مرة أخرى، أو اكتب الرقم.',
    },
    branch: {
      /** The switcher's button, as read: «الفرع: فرع العليا». */
      current: 'الفرع: {branch}',
      /** Its menu. */
      choose: 'اختر الفرع',
      /** After a switch. */
      switched: 'صرت في «{branch}»',
      /** A branch beyond the shop's branches quota: its data reads, its commands wait (contracts 1.9). */
      paused: 'متوقف',
    },
    /** Full-screen selling's one way out. */
    sell: {
      exit: 'اخرج من البيع',
    },
    /** A screen the member's role does not include, reached by its link. */
    forbidden: {
      title: 'لا تستطيع فتح «{screen}»',
      description: 'صلاحيات دورك لا تشمل هذه الشاشة. اطلبها من المالك إن كنت تحتاجها.',
      back: 'ارجع إلى «{screen}»',
    },
    /** A screen not built yet. */
    placeholder: {
      title: '«{screen}» قيد البناء',
      description: 'تصل هذه الشاشة في مرحلة قادمة من PIXA.',
    },
    /** A new version is installed and waiting (the service worker). */
    update: {
      ready: 'نسخة جديدة من PIXA جاهزة',
      action: 'حدّث',
    },
    /** Signed in, but not a member of any shop yet. */
    noShop: {
      title: 'لم تنضم إلى محل بعد',
      description: 'اطلب من مالك المحل أن يضيفك إلى فريقه.',
    },
  },

  /** The built-in roles, by their database keys (contracts 2.3). */
  roles: {
    owner: 'مالك',
    manager: 'مدير',
    cashier: 'كاشير',
    technician: 'فني',
    accountant: 'محاسب',
  },

  /** The plan and the add-ons, by their database keys (contracts 2.2). Prices live in the database. */
  addons: {
    base: 'باقة PIXA',
    extra_branch: 'فرع إضافي',
    repairs: 'الصيانة',
    online_store: 'المتجر الإلكتروني',
    loyalty_marketing: 'الولاء والتسويق',
    accounting: 'المحاسبة',
    message_credits: 'رصيد الرسائل',
  },

  /** What each add-on opens, in one sentence, from docs/pricing.md: its offer to the owner (AddonGate), and its page. */
  addonPitches: {
    extra_branch: 'فرع بورديته وتسلسل فواتيره ووحدة إصداره، والتحويلات بين الفروع.',
    repairs: 'التذاكر، وموافقة العميل، والعربون، والقطع، ولوحة الفني، والضمان.',
    online_store: 'واجهة بهوية المحل، والدفع الإلكتروني، والشحن، والطلبات.',
    loyalty_marketing: 'النقاط بثلاثة مستويات، والكوبونات، والعروض، والحملات.',
    accounting: 'مساحة المحاسب، وقيود الورديات، والمصروفات، والتقارير المالية، والتصدير لبرامج المحاسبة.',
    message_credits: 'إيصال واتساب، وتحديثات الصيانة، والحملات.',
  },

  /** Common actions: the button, then the success message in the same verb. */
  actions: {
    save: { label: 'احفظ', done: 'حُفظ' },
    cancel: { label: 'ألغِ', done: 'أُلغي' },
    close: { label: 'أغلق', done: 'أُغلق' },
    add: { label: 'أضف', done: 'أُضيف' },
    edit: { label: 'عدّل', done: 'عُدّل' },
    delete: { label: 'احذف', done: 'حُذف' },
    search: {
      label: 'ابحث',
      done: pluralAr({
        zero: 'لا نتائج',
        one: 'نتيجة واحدة',
        two: 'نتيجتان',
        few: '{count} نتائج',
        many: '{count} نتيجة',
        other: '{count} نتيجة',
      }),
    },
    scan: { label: 'امسح', done: 'مُسح' },
    retry: { label: 'أعد المحاولة', done: 'نجحت المحاولة' },
  },

  /** Counted things. Arabic picks the form by the last two digits: 3–10 few, 11–99 many. */
  counts: {
    devices: pluralAr({
      zero: 'لا أجهزة',
      one: 'جهاز واحد',
      two: 'جهازان',
      few: '{count} أجهزة',
      many: '{count} جهازًا',
      other: '{count} جهاز',
    }),
    items: pluralAr({
      zero: 'لا قطع',
      one: 'قطعة واحدة',
      two: 'قطعتان',
      few: '{count} قطع',
      many: '{count} قطعة',
      other: '{count} قطعة',
    }),
    invoices: pluralAr({
      zero: 'لا فواتير',
      one: 'فاتورة واحدة',
      two: 'فاتورتان',
      few: '{count} فواتير',
      many: '{count} فاتورة',
      other: '{count} فاتورة',
    }),
  },

  /** Relative time (format.relative). A day is a calendar day in the shop's time zone. */
  time: {
    justNow: 'الآن',
    minutesAgo: pluralAr({
      zero: 'منذ أقل من دقيقة',
      one: 'منذ دقيقة',
      two: 'منذ دقيقتين',
      few: 'منذ {count} دقائق',
      many: 'منذ {count} دقيقة',
      other: 'منذ {count} دقيقة',
    }),
    hoursAgo: pluralAr({
      zero: 'منذ أقل من ساعة',
      one: 'منذ ساعة',
      two: 'منذ ساعتين',
      few: 'منذ {count} ساعات',
      many: 'منذ {count} ساعة',
      other: 'منذ {count} ساعة',
    }),
    daysAgo: pluralAr({
      zero: 'اليوم',
      one: 'أمس',
      two: 'منذ يومين',
      few: 'منذ {count} أيام',
      many: 'منذ {count} يومًا',
      other: 'منذ {count} يوم',
    }),
    inMinutes: pluralAr({
      zero: 'بعد أقل من دقيقة',
      one: 'بعد دقيقة',
      two: 'بعد دقيقتين',
      few: 'بعد {count} دقائق',
      many: 'بعد {count} دقيقة',
      other: 'بعد {count} دقيقة',
    }),
    inHours: pluralAr({
      zero: 'بعد أقل من ساعة',
      one: 'بعد ساعة',
      two: 'بعد ساعتين',
      few: 'بعد {count} ساعات',
      many: 'بعد {count} ساعة',
      other: 'بعد {count} ساعة',
    }),
    inDays: pluralAr({
      zero: 'اليوم',
      one: 'غدًا',
      two: 'بعد يومين',
      few: 'بعد {count} أيام',
      many: 'بعد {count} يومًا',
      other: 'بعد {count} يوم',
    }),
  },

  /**
   * How a date and a time are put together from their parts (format-date.ts),
   * so every browser shows the same: Intl gives the words, the order is ours.
   */
  format: {
    date: '{day} {month} {year}',
    dayMonth: '{day} {month}',
    weekdayDate: '{weekday}، {day} {month} {year}',
    weekdayDayMonth: '{weekday}، {day} {month}',
    time: '{hour}:{minute} {dayPeriod}',
    dateTime: '{date}، {time}',
  },

  /**
   * The design system's own words (src/design/strings.ts, wired in
   * src/app/design-strings.ts). Its close button is `actions.close.label`,
   * its retry `actions.retry.label`.
   */
  design: {
    currency: 'ريال',
    copy: 'انسخ الرقم',
    copied: 'نُسخ الرقم',
    copyFailed: 'تعذّر النسخ تلقائيًا. الرقم محدد، فانسخه يدويًا.',
    loading: 'جارٍ التحميل',
    /** ConfirmDialog's way back. Not «ألغِ»: beside «ألغِ الطلب» it would read as the action itself. */
    goBack: 'تراجع',
    /** The region the toasts appear in (F6 reaches it). */
    notifications: 'الإشعارات',

    /** DataTable. */
    table: {
      selectAll: 'اختر كل النتائج',
      /** A row's checkbox, by the row's own name («الفاتورة 1024»). */
      selectRow: 'اختر {row}',
      /** The bulk bar. */
      selected: 'المحدد: {count}',
      clearSelection: 'ألغِ التحديد',
      /** Above the rows, when nothing narrows them. */
      results: pluralAr({
        zero: 'لا نتائج',
        one: 'نتيجة واحدة',
        two: 'نتيجتان',
        few: '{count} نتائج',
        many: '{count} نتيجة',
        other: '{count} نتيجة',
      }),
      /** Above the rows, when the search or the filters narrow them. */
      shownOfTotal: '{shown} من {total}',
      /** The sort menu on phones, where there are no column headers. */
      sort: 'الترتيب',
      /** One of its options: «الإجمالي: الأكثر أولًا». */
      sortOption: '{column}: {order}',
      sortOrder: {
        text: { ascending: 'من أ إلى ي', descending: 'من ي إلى أ' },
        number: { ascending: 'الأقل أولًا', descending: 'الأكثر أولًا' },
        date: { ascending: 'الأقدم أولًا', descending: 'الأحدث أولًا' },
      },
      noResults: 'لا توجد نتائج',
      noResultsFix: 'جرّب كلمة أخرى، أو أزل بعض الفلاتر.',
      loadingMore: 'جارٍ تحميل المزيد',
      loadMoreFailed: 'تعذّر تحميل بقية النتائج. تأكد من الاتصال، ثم أعد المحاولة.',
    },

    /** FilterBar. */
    filters: {
      /** The filters sheet's title on a phone. */
      title: 'الفلاتر',
      /** The button that opens it, as screen readers name it. */
      button: pluralAr({
        zero: 'الفلاتر',
        one: 'الفلاتر، فلتر واحد مفعّل',
        two: 'الفلاتر، فلتران مفعّلان',
        few: 'الفلاتر، {count} فلاتر مفعّلة',
        many: 'الفلاتر، {count} فلترًا مفعّلًا',
        other: 'الفلاتر، {count} فلتر مفعّل',
      }),
      clearAll: 'مسح الكل',
      /** A summary chip's remove button. */
      remove: 'أزل «{filter}»',
      /** The search, as a summary chip. */
      search: 'البحث: {query}',
      /** A filter, as a summary chip: «الحالة: مدفوعة، مسترجعة». */
      chip: '{filter}: {values}',
      /** Between the values of one filter; a space follows it. */
      separator: '،',
      showResults: 'اعرض النتائج',
      /** The summary's name. */
      active: 'الفلاتر المفعّلة',
      period: {
        all: 'كل الأيام',
        today: 'اليوم',
        yesterday: 'أمس',
        thisWeek: 'هذا الأسبوع',
        thisMonth: 'هذا الشهر',
        custom: 'مخصص',
        /** The custom range's two date fields. */
        from: 'من',
        to: 'إلى',
        /** The custom range as a summary chip. */
        range: '{from} – {to}',
        since: 'من {day}',
        until: 'حتى {day}',
      },
    },

    /** Stepper. */
    stepper: {
      /** The compact form on a phone. */
      stepOf: 'الخطوة {step} من {total}',
      done: 'مكتملة',
      current: 'الحالية',
      upcoming: 'لم تبدأ',
    },

    /** NumPad. */
    numPad: {
      keys: 'لوحة الأرقام',
      /** The ⌫ key. */
      backspace: 'امسح آخر رقم',
      /** Back to zero. Not «امسح»: that is the scan. */
      clear: 'صفّر',
      quickAmounts: 'مبالغ سريعة',
      /** Over the amount due, the first quick amount. */
      exact: 'بالضبط',
    },

    /** ScanInput: 15 digits whose check digit is wrong (contracts 2.4, `imei_invalid`). */
    scan: {
      imeiInvalid: 'رقم IMEI غير صحيح.',
      /** U+200E keeps «*#06#» in its order inside Arabic. */
      imeiInvalidFix: 'أحد أرقامه خطأ. قارنه بالرقم على العلبة، أو اطلب ‎*#06#‎ على الجهاز.',
    },

    /** AddonGate and PermissionGate. Add-on names are `addons`, their pitches `addonPitches`, the button `actions.add.label`. */
    access: {
      /** The add button, as read with the add-on's name. */
      addAddon: 'أضف {addon}',
      /** After the price, which is before VAT (contracts 2.2). */
      perMonth: 'شهريًا، قبل الضريبة',
      /** What the team sees, without prices (contracts 2.4, `feature_not_entitled`). */
      notInShop: 'هذه الميزة غير مفعّلة في محلك',
      notInShopFix: 'اطلب من المالك تفعيلها.',
      /** Over an add-on's data after it ended: the data stays (contracts 1.9). */
      ended: 'انتهت إضافة «{addon}»، وبياناتها باقية للقراءة.',
      /** Read-only mode (contracts 2.4, `subscription_read_only`). `{screen}` is «الاشتراك». */
      readOnly: 'المحل في وضع القراءة لأن الاشتراك متوقف',
      readOnlyFixOwner: 'ادفع من «{screen}»، فيعود كل شيء فورًا.',
      readOnlyFixTeam: 'يستطيع المالك الدفع من «{screen}»، فيعود كل شيء فورًا.',
      /** The owner's way to pay. */
      renew: 'ادفع الاشتراك',
      /** Under an action held in read-only mode: the notice at the top of the screen says why and how. */
      heldReadOnly: 'متوقف في وضع القراءة',
      /** Under an action held because its add-on is not on, to the owner. */
      heldNeedsAddon: 'يحتاج إضافة «{addon}»',
      /** To the owner, on an add-on they never had, in read-only mode: add_addon waits for the payment. */
      addAfterRenew: 'تُضاف بعد دفع الاشتراك.',
    },
  },

  /**
   * The error messages, by the database's keys (contracts 2.4): exported from
   * private.error_catalog at build time (scripts/build-demo-db.ts). Change
   * them in the migration, not here. PixaError shows them (src/backend).
   */
  errors: errorsAr,

  /** What an error names in `{entity}`, as the sentence needs it: «لم نجد الدور». By the database's keys. */
  entities: {
    shop: 'المحل',
    settings: 'الإعدادات',
    role: 'الدور',
    attachment: 'المرفق',
    invoice: 'الفاتورة',
    order: 'الطلب',
    product: 'الصنف',
    unit: 'الجهاز',
    repair_ticket: 'تذكرة الصيانة',
    trade_in: 'جهاز الاستبدال',
    stock_adjustment: 'تسوية المخزون',
    expense: 'المصروف',
  },

  /**
   * A status as its badge says it, by the database's codes (src/domain/statuses.ts).
   * The code itself never shows.
   */
  statuses: {
    /** A device (contracts 3.9). */
    unit: {
      in_stock: 'متوفر',
      reserved: 'محجوز',
      sold: 'مباع',
      in_repair: 'في الصيانة',
      in_transfer: 'قيد التحويل',
      faulty: 'معيب',
      returned_to_supplier: 'عند المورد',
      written_off: 'مشطوب',
    },
    /** A tax document at ZATCA, its last attempt (contracts 3.1). */
    zatca: {
      queued: 'بانتظار التوقيع',
      signed: 'تم التوقيع',
      /** The demo's: signed and stamped by a stand-in, not sent. */
      simulated: 'محاكاة',
      reported: 'تم الإبلاغ',
      reported_with_warnings: 'تم الإبلاغ مع تحذيرات',
      cleared: 'تم الاعتماد',
      cleared_with_warnings: 'تم الاعتماد مع تحذيرات',
      reported_without_clearance: 'تم الإبلاغ دون اعتماد',
      rejected: 'تم الرفض',
      /** A shop not registered for VAT. */
      not_applicable: 'بلا فوترة إلكترونية',
    },
  },

  /**
   * The demo (contracts, the demo section): its database in this browser, and
   * the tools that switch the role, move the clock and start over. Shown at
   * /v2/dev/demo for now.
   */
  demo: {
    title: 'الديمو',
    description: 'محل تجريبي في قاعدة Postgres كاملة تعمل في هذا المتصفح. ما تفعله هنا يبقى فيه، ولا يصل إلى أحد.',
    opening: 'نجهّز الديمو',
    openTime: 'زمن الفتح',
    duration: '{duration} ملّي ثانية',
    fromSnapshot: 'أول فتح: من اللقطة',
    fromBrowser: 'من بيانات هذا المتصفح',
    thisTabRuns: 'هذا التبويب يشغّل القاعدة',
    otherTabRuns: 'تبويب آخر يشغّل القاعدة',
    shop: 'المحل',
    role: 'الدور',
    /** Under the role: an answer that differs by persona (list_addons), the owner's price or none. */
    repairsPrice: 'إضافة الصيانة:',
    noPrices: 'الأسعار للمالك وحده',
    clock: 'ساعة الديمو',
    trialEnds: 'تنتهي التجربة {when}',
    readOnly: 'وضع القراءة',
    shopName: 'اسم المحل',
    switchRole: { label: 'بدّل الدور', done: 'تبدّل الدور' },
    advanceDay: { label: 'قدّم الساعة يومًا', done: 'تقدّمت الساعة يومًا' },
    reset: { label: 'ابدأ الديمو من جديد', done: 'بدأ الديمو من جديد' },
    /** The one line of the boot screen, while the demo's database opens (about 3 seconds the first time). */
    boot: 'نجهّز المحل التجريبي…',
    /** The way out when the database could not open here (demo_unavailable). */
    reload: 'أعد التحميل',
    /** The account menu's switch between the five personas, each by its role. */
    tryAs: {
      owner: 'جرّب كمالك',
      manager: 'جرّب كمدير',
      cashier: 'جرّب ككاشير',
      technician: 'جرّب كفني',
      accountant: 'جرّب كمحاسب',
    },
    /** Said once the switch is made. */
    actingAs: {
      owner: 'تجرّب الآن كمالك',
      manager: 'تجرّب الآن كمدير',
      cashier: 'تجرّب الآن ككاشير',
      technician: 'تجرّب الآن كفني',
      accountant: 'تجرّب الآن كمحاسب',
    },
    resetConfirm: {
      title: 'ابدأ الديمو من جديد؟',
      description: 'يعود المحل التجريبي كما كان أول مرة، في كل تبويب، وتعود مالكًا. وما غيّرته فيه يُمحى ولا يرجع.',
    },
  },
} as const;
