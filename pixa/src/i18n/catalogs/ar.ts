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
      product: 'الصنف',
      receipt: 'سند الاستلام',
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

  /** «اليوم» (src/features/today): what the day needs, each part by permission. */
  today: {
    /** For the owner, while the shop's trial runs (get_session's trial_ends_at, on the database's clock). */
    trial: {
      title: 'تجربتك المجانية',
      daysLeft: pluralAr({
        zero: 'تنتهي اليوم',
        one: 'باقي يوم واحد',
        two: 'باقي يومان',
        few: 'باقي {count} أيام',
        many: 'باقي {count} يومًا',
        other: 'باقي {count} يوم',
      }),
      ends: 'تنتهي {date}.',
      after: 'بعدها يصير المحل للقراءة حتى تشترك: تبقى بياناتك كلها، ولا بيع جديد ولا تعديل.',
      addons: 'الإضافات وأسعارها',
    },
    /** What is left to set the shop up, from its own data: shown until it is all done. */
    setup: {
      title: 'جهّز محلك',
      progress: '{done} من {total}',
      done: 'تم',
      profile: {
        title: 'أكمل بيانات المحل للفاتورة الضريبية',
        missing: 'ينقص: {fields}.',
        action: 'أكملها',
      },
      products: {
        title: 'أضف أصنافك',
        detail: 'ما تبيعه: الأجهزة والإكسسوارات وقطع الغيار.',
        action: 'افتح الأصناف',
      },
      receiving: {
        title: 'سجّل أول استلام',
        detail: 'البضاعة التي وصلتك، أو رصيدك الافتتاحي.',
        action: 'افتح الاستلام',
      },
      /** get_shop's `missing`, by the database's names. */
      fields: {
        legal_name: 'الاسم النظامي',
        vat_number: 'الرقم الضريبي',
        cr_number: 'السجل التجاري',
        address: 'العنوان الوطني',
      },
    },
    /** The day's sales: their places, until api.get_today (M2) fills them. */
    sales: {
      title: 'مبيعات اليوم',
      amount: 'المبيعات',
      count: 'الفواتير',
      average: 'متوسط الفاتورة',
      returns: 'المرتجعات',
      /** Read out in place of a number that is not there yet. */
      notYet: 'لم تصل بعد',
      soon: 'تظهر أرقامها هنا في تحديث قادم، مع شاشة البيع.',
    },
    /** get_stock_levels with low_stock_only, in the branch the member works in. */
    lowStock: {
      title: 'المخزون المنخفض',
      label: 'عند حد الطلب أو تحته',
      count: pluralAr({
        zero: 'لا أصناف',
        one: 'صنف واحد',
        two: 'صنفان',
        few: '{count} أصناف',
        many: '{count} صنفًا',
        other: '{count} صنف',
      }),
      more: 'أكثر من {count} صنف',
      where: 'في {branch}',
      action: 'افتح الأصناف',
    },
    /** A member whose permissions show none of its parts. */
    nothing: {
      title: 'لا شيء لك في «اليوم» بعد',
      description: 'يظهر هنا ما تسمح به صلاحياتك: المبيعات، والمخزون، وتجهيز المحل.',
    },
  },

  /** «الإعدادات ← المحل» (src/features/settings): the shop's profile, as its invoices show it. */
  shopSettings: {
    lead: 'ما يظهر على إيصالاتك وفواتيرك الضريبية. والمستندات التي صدرت تبقى كما صدرت.',
    sections: {
      shop: 'المحل',
      tax: 'الضريبة والسجل',
      address: 'العنوان الوطني',
    },
    fields: {
      trade_name: 'اسم المحل',
      legal_name: 'الاسم النظامي',
      vat_registered: 'المحل مسجّل في ضريبة القيمة المضافة',
      vat_number: 'الرقم الضريبي',
      cr_number: 'السجل التجاري',
      building_no: 'رقم المبنى',
      street: 'الشارع',
      district: 'الحي',
      city: 'المدينة',
      postal_code: 'الرمز البريدي',
      additional_no: 'الرقم الإضافي',
      short_address: 'العنوان المختصر',
      logo: 'الشعار',
    },
    hints: {
      trade_name: 'كما يراه عملاؤك على الإيصال.',
      legal_name: 'كما في السجل التجاري. تحتاجه الفاتورة الضريبية.',
      vat_number: '15 رقمًا، يبدأ بـ3 وينتهي بـ3.',
      cr_number: '10 أرقام.',
      address: 'كما في عنوانك الوطني من «سبل». تحتاجه الفاتورة الضريبية: املأ حقوله المطلوبة كلها، أو اتركه فارغًا.',
      building_no: '4 أرقام.',
      postal_code: '5 أرقام.',
      additional_no: '4 أرقام. اختياري.',
      short_address: '4 أحرف إنجليزية ثم 4 أرقام، مثل RAAB7284. اختياري.',
      logo: 'PNG أو JPG أو WebP، حتى 1 ميغابايت. يظهر على الإيصال.',
      logoDemo: 'في الديمو تبقى الصورة في هذا المتصفح.',
    },
    /** Under a field, what is wrong and how to fix it: the screen's own check, and the database's (validation_failed and its kin). */
    errors: {
      required: 'اكتب {field}.',
      tooLong: '{field} أطول من 120 حرفًا.',
      vatRequired: 'اكتب الرقم الضريبي، أو ألغِ تسجيل المحل في الضريبة.',
      vat_number: 'الرقم الضريبي 15 رقمًا، يبدأ بـ3 وينتهي بـ3.',
      cr_number: 'السجل التجاري 10 أرقام.',
      building_no: 'رقم المبنى 4 أرقام.',
      postal_code: 'الرمز البريدي 5 أرقام.',
      additional_no: 'الرقم الإضافي 4 أرقام.',
      short_address: 'العنوان المختصر 4 أحرف إنجليزية ثم 4 أرقام، مثل RAAB7284.',
      logoType: 'اختر صورة PNG أو JPG أو WebP.',
      logoSize: 'الصورة أكبر من 1 ميغابايت. اختر أصغر منها.',
    },
    logo: {
      choose: 'اختر صورة',
      remove: 'أزل الشعار',
      none: 'لا شعار بعد',
      alt: 'شعار {shop}',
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

  /**
   * The permissions of contracts 2.3, by their database keys: `pos.discount`
   * is `permissions.pos.discount`. In plain words, for a role's editor and for
   * the errors that name one (`permission_denied`, `role_permission_forbidden`).
   */
  permissions: {
    shop: { settings: 'ملف المحل والإيصال والإعدادات' },
    team: { manage: 'دعوة الأعضاء وأدوارهم وفروعهم' },
    roles: { manage: 'الأدوار المخصصة' },
    billing: { manage: 'الاشتراك والإضافات والدفع' },
    branches: { manage: 'إنشاء الفروع وتعديلها وإيقافها' },
    audit: { view: 'سجل التدقيق' },
    data: { export: 'تصدير بيانات المحل' },
    catalog: { view: 'رؤية الأصناف وأسعارها', manage: 'إضافة الأصناف وتعديل أسعارها وتصنيفاتها' },
    inventory: {
      view: 'رؤية المخزون والأجهزة وسيرتها',
      receive: 'استلام البضاعة',
      adjust: 'تسوية المخزون والإتلاف وتصحيح الـIMEI',
    },
    stocktake: { count: 'بدء الجرد والعدّ', apply: 'اعتماد فروق الجرد' },
    cost: { view: 'رؤية التكلفة والربح وقيمة المخزون' },
    import: { run: 'الاستيراد من Excel' },
    pos: { sell: 'البيع وتعليق السلة', discount: 'الخصم على البيع', price_override: 'تغيير سعر الصنف عند البيع' },
    shift: {
      open: 'فتح الوردية',
      cash_move: 'إدخال النقد إلى الدرج وإخراجه',
      close: 'عدّ الدرج وإقفال الوردية بلا فرق',
      review: 'مراجعة فروق الورديات وإقفال ورديات غيره',
    },
    sales: { view_all: 'كل المبيعات، لا مبيعات ورديته وحدها' },
    invoices: { adjust: 'تعديل فاتورة صدرت بإشعار دائن أو مدين' },
    returns: { create: 'المرتجع ورد المال' },
    customers: {
      view: 'رؤية العملاء وسجلهم',
      manage: 'إضافة العملاء وتعديلهم',
      privacy: 'تصدير بيانات العميل وإخفاء هويته',
    },
    trade_in: {
      create: 'بدء شراء المستعمل وتقييمه',
      accept: 'قبول شراء المستعمل ودفع ثمنه',
      prices: 'أسعار شراء المستعمل',
    },
    repairs: {
      view: 'رؤية تذاكر الصيانة ولوحتها',
      intake: 'استلام جهاز للصيانة',
      diagnose: 'التشخيص والتقدير',
      work: 'الإصلاح والقطع ورمز القفل',
      qc: 'فحص الجودة',
      deliver: 'العربون والتسليم والإغلاق بلا إصلاح',
      manage: 'توزيع التذاكر وأولويتها وإعدادات الصيانة',
    },
    suppliers: { view: 'رؤية الموردين وكشوفهم', manage: 'إضافة الموردين وتعديلهم' },
    purchasing: { order: 'أوامر الشراء', bill: 'فواتير الموردين', pay: 'دفعات الموردين', return: 'المرتجع للمورد' },
    transfers: { create: 'إنشاء تحويل بين الفروع', ship: 'شحن التحويل', receive: 'استلام التحويل' },
    reports: { view: 'تقارير المبيعات والورديات', vat: 'تقرير الضريبة' },
    accounting: { view: 'القيود والتقارير المالية', manage: 'القيود اليدوية وربط الحسابات والإقفال والتصدير' },
    expenses: { manage: 'المصروفات' },
    store: { manage: 'إعداد المتجر وعرض الأصناف والشحن' },
    orders: { view: 'رؤية طلبات المتجر', manage: 'تجهيز الطلبات وشحنها وتسليمها وإلغاؤها' },
    loyalty: { manage: 'برنامج الولاء وتعديل النقاط' },
    promotions: { manage: 'الكوبونات والعروض' },
    campaigns: { manage: 'الحملات وإرسالها' },
    messages: { send: 'إرسال الإيصال والتحديثات بواتساب' },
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

  /**
   * «الإضافات» (ia.md), the owner's: each add-on with how it stands and its
   * price, its own page, and «فاتورتك الشهرية» (`screens.addons.monthlyBill`).
   * Prices and amounts come from the database: none is written here.
   */
  addonPages: {
    /** Under the section's title. */
    intro: 'الباقة تكفي يوم المحل كاملًا. أضف ما يحتاجه محلك، وأزله متى شئت.',
    /** The list of add-ons, as read. */
    list: 'إضافات PIXA',
    /** How an add-on stands (`list_addons`' `effective_status`), on its badge. */
    state: {
      off: 'غير مفعّلة',
      trial: 'في التجربة',
      active: 'مفعّلة',
      ending: 'تنتهي بنهاية الدورة',
      pastDue: 'الدفع متأخر',
      lapsed: 'متوقفة',
      removed: 'أُزيلت',
    },
    /** One line under the badge. */
    detail: {
      /** Calendar days in the shop's time zone, by the database's clock. */
      trialDays: pluralAr({
        zero: 'تنتهي تجربتها اليوم',
        one: 'تنتهي تجربتها غدًا',
        two: 'تنتهي تجربتها بعد يومين',
        few: 'تنتهي تجربتها بعد {count} أيام',
        many: 'تنتهي تجربتها بعد {count} يومًا',
        other: 'تنتهي تجربتها بعد {count} يوم',
      }),
      renews: 'تتجدد في {date}',
      endsOn: 'تعمل حتى {date}، ولا تتجدد',
      /** `{screen}` is «الاشتراك». */
      pastDue: 'تعمل في مهلة الدفع. ادفع من «{screen}» قبل أن تتوقف.',
      /** An add-on that ended: its data stays (contracts 1.9). */
      kept: 'بياناتها باقية للقراءة',
      /** «فرع إضافي»: how many the shop pays for. */
      branches: pluralAr({
        zero: 'بلا فروع مدفوعة',
        one: 'فرع واحد مدفوع',
        two: 'فرعان مدفوعان',
        few: '{count} فروع مدفوعة',
        many: '{count} فرعًا مدفوعًا',
        other: '{count} فرع مدفوع',
      }),
    },
    /** After the price of «فرع إضافي». */
    perBranch: 'لكل فرع شهريًا، قبل الضريبة',
    /** «رصيد الرسائل» has no monthly price. */
    byUse: 'بالاستهلاك',
    /** What the database counts for an add-on (`usage_hint`). */
    usage: {
      activeBranches: 'الفروع العاملة: {count}، والباقة تشمل فرعًا منها.',
      creditBalance: 'الرصيد المتبقي: {count}',
    },
    creditsNote: 'رسالة الخدمة برصيد واحد، والتسويقية بخمسة. وأسعار باقات الرصيد تُحدد عند ربط واتساب.',

    /** «فاتورتك الشهرية»: beside the list, and its own screen. */
    bill: {
      /** A line of «فرع إضافي»: «فرع إضافي × 2». */
      quantity: '{name} × {count}',
      subtotal: 'قبل الضريبة',
      vat: 'ضريبة القيمة المضافة',
      total: 'الإجمالي',
      /** When the shop pays next (`next_charge_at`): in the trial, at its end. */
      firstCharge: 'أول دفعة في {date}، عند نهاية التجربة، بما تبقيه منها.',
      nextCharge: 'الدفعة القادمة في {date}.',
      noCharge: 'لا دفعة قادمة.',
      /** Under the total: how often it is paid, as `cycle` says. */
      perMonth: 'كل شهر، شاملًا الضريبة',
      perYear: 'كل سنة، شاملًا الضريبة',
      /** The way from the summary to the bill's screen; read with the screen's name. */
      details: 'التفاصيل',
      detailsLabel: 'تفاصيل «{screen}»',
      /** The bill's screen. */
      lines: 'البنود',
      about: 'عن الاشتراك',
      cycle: 'الدورة',
      monthly: 'شهرية',
      annual: 'سنوية، بسعر عشرة أشهر',
      nextChargeLabel: 'الدفعة القادمة',
      atTrialEnd: '{date}، عند نهاية التجربة',
      none: 'لا دفعة قادمة',
      lockedLabel: 'الأسعار ثابتة',
      lockedUntil: 'حتى {date}',
      lockedFromFirst: '12 شهرًا من أول دفعة',
      credits: 'رصيد الرسائل',
      taxInvoice: 'تصلك فاتورة ضريبية مع كل دفعة.',
      failed: 'تعذّر تحميل الفاتورة',
      failedFix: 'تأكد من الاتصال، ثم أعد المحاولة.',
    },

    /** An add-on's page. */
    page: {
      does: 'ما تفعله',
      sample: 'من شاشاتها',
      /** Under the illustration: which screen it is drawn from. */
      sampleOf: 'مثال من «{screen}»',
      sampleOfMessages: 'مثال من محادثة العميل على واتساب',
      failed: 'تعذّر تحميل الإضافات',
      failedFix: 'تأكد من الاتصال، ثم أعد المحاولة.',
    },

    /** What each add-on does, concretely: four points, by its key. */
    points: {
      extra_branch: {
        first: 'فرع بورديته ودرجه، يبيع من مخزونه.',
        second: 'لكل فرع تسلسل فواتيره ووحدة إصداره لدى الهيئة.',
        third: 'تحويل الأجهزة والقطع بين الفروع: يُشحن من فرع ويُستلم في الآخر.',
        fourth: 'تقارير لكل فرع، وللمحل كله.',
      },
      repairs: {
        first: 'تذكرة لكل جهاز: العطل، ورمز القفل، وحاله عند الاستلام.',
        second: 'تقدير يوافق عليه العميل قبل الإصلاح، وعربون مسجّل.',
        third: 'لوحة الفني من الاستلام إلى الجاهز، والقطع من المخزون.',
        fourth: 'ضمان الإصلاح محفوظ في سيرة الجهاز.',
      },
      online_store: {
        first: 'واجهة بهوية محلك، تعرض أصنافك من مخزونك نفسه.',
        second: 'الدفع الإلكتروني مع الطلب.',
        third: 'الشحن إلى العميل، أو الاستلام من الفرع.',
        fourth: 'الطلبات تصل إلى «المبيعات» بفواتيرها.',
      },
      loyalty_marketing: {
        first: 'نقاط على كل شراء، بثلاثة مستويات.',
        second: 'كوبونات وعروض تُطبّق عند البيع.',
        third: 'حملات للعملاء الذين وافقوا على التواصل.',
        fourth: 'نقاط كل عميل في ملفه.',
      },
      accounting: {
        first: 'مساحة للمحاسب، بلا صلاحيات البيع.',
        second: 'قيد لكل وردية عند إقفالها.',
        third: 'المصروفات والتقارير المالية.',
        fourth: 'التصدير لبرامج المحاسبة.',
      },
      message_credits: {
        first: 'إيصال البيع إلى جوال العميل بواتساب.',
        second: 'تحديثات الصيانة: استُلم جهازك، وصار جاهزًا.',
        third: 'رسائل الحملات لمن وافق عليها.',
        fourth: 'رسالة الخدمة برصيد واحد، والتسويقية بخمسة.',
      },
    },

    /** The owner's actions, and the success message in the same verb. */
    add: { label: 'أضف {addon}', done: 'أُضيفت إضافة «{addon}»' },
    remove: { label: 'أزل {addon}', done: 'أُزيلت إضافة «{addon}»' },
    addBranch: { label: 'أضف فرعًا', done: 'أُضيف فرع' },
    removeBranch: { label: 'أزل فرعًا', done: 'أُزيل فرع' },
    /** The question before each, and what follows. */
    confirm: {
      addTitle: 'أضف «{addon}»؟',
      addInTrial: 'تدخل تجربتك المجانية حتى {date}، وتُفتح شاشاتها الآن.',
      addPaid: 'تُفتح شاشاتها الآن. وفي محل حقيقي تدفع عنها مبلغًا نسبيًا حتى نهاية الدورة، ثم سعرها كل شهر.',
      removeTitle: 'أزل «{addon}»؟',
      removeInTrial: 'تُقفل شاشاتها الآن، وتبقى بياناتها للقراءة. وتستطيع إضافتها من جديد ما دامت التجربة.',
      removePaid: 'تُقفل شاشاتها، وتبقى بياناتها للقراءة. وفي محل حقيقي تبقى حتى نهاية الدورة المدفوعة، وهنا تُزال الآن.',
      addBranchTitle: 'أضف فرعًا؟',
      /** `{screen}` is «الفروع». */
      addBranch: 'تصير الفروع المدفوعة: {count}. ثم أنشئ الفرع من «{screen}».',
      removeBranchTitle: 'أزل فرعًا؟',
      removeBranch: 'تصير الفروع المدفوعة: {count}، مع فرع الباقة. وإن كانت فروعك العاملة أكثر، فأوقف فرعًا أولًا.',
      /** Under each of them, in the demo: real billing comes later (contracts M8). */
      demo: 'هذا ديمو: لا يُخصم شيء، ولا تصدر فاتورة.',
    },

    /**
     * The illustrations on each add-on's page, drawn with the design system's
     * pieces: sample words, never the shop's data.
     */
    samples: {
      devices: {
        iphone13: 'iPhone 13',
        galaxy: 'Galaxy S23',
        iphone11: 'iPhone 11',
        iphone15: 'iPhone 15',
        airpods: 'AirPods Pro',
      },
      repairs: {
        received: 'استُلم',
        working: 'عند الفني',
        ready: 'جاهز',
        ticket: 'تذكرة {number}',
        screen: 'تغيير الشاشة',
        battery: 'تغيير البطارية',
        port: 'منفذ الشحن',
        awaitingApproval: 'ينتظر موافقة العميل',
        inRepair: 'قيد الإصلاح',
        readyForPickup: 'جاهز للتسليم',
      },
      branches: {
        olaya: 'فرع العليا',
        malaz: 'فرع الملز',
        salesToday: 'مبيعات اليوم',
        transfer: 'تحويل {number}',
        devices: '7 أجهزة',
        onTheWay: 'في الطريق',
      },
      store: {
        addToCart: 'أضف إلى السلة',
        newOrder: 'طلب جديد {number}',
        preparing: 'يُجهَّز',
        paid: 'مدفوع',
      },
      loyalty: {
        tier: 'المستوى',
        bronze: 'برونزي',
        silver: 'فضي',
        gold: 'ذهبي',
        points: '{count} نقطة',
        coupon: 'خصم 10% على الإكسسوارات',
        campaign: 'حملة نهاية الأسبوع',
        reached: 'وصلت إلى {count} عميلًا',
      },
      accounting: {
        entry: 'قيد وردية {date}',
        account: 'الحساب',
        debit: 'مدين',
        credit: 'دائن',
        cash: 'الصندوق',
        mada: 'مدى',
        sales: 'المبيعات',
        vatOut: 'ضريبة المخرجات',
      },
      messages: {
        receipt: 'شكرًا لتسوقك. فاتورتك جاهزة، وضمانك سنة كاملة من اليوم.',
        repair: 'جهازك جاهز للتسليم، وتستطيع استلامه اليوم.',
        cost: 'رصيد واحد',
      },
    },
  },

  /** «الفريق والأدوار» (`screens.settings.team`): the members, and the roles they work in (contracts 2.3). */
  team: {
    members: {
      title: 'الأعضاء',
      soonTitle: 'دعوة الأعضاء وقائمتهم قادمة',
      soon: 'ستدعو فريقك برقم الجوال، وتختار لكل عضو دوره وفروعه. وتستطيع تجهيز الأدوار من الآن.',
      /** In the demo, where the personas stand in for the team. */
      demo: 'وفي الديمو، جرّب كل دور من شريط الديمو أعلى الشاشة.',
    },
    roles: {
      title: 'الأدوار',
      intro: 'الدور يحدد ما يراه العضو وما يفعله. الأدوار الجاهزة لا تتغير: انسخ أحدها إلى دور جديد وعدّله.',
      builtIn: 'الأدوار الجاهزة',
      custom: 'أدوار محلك',
      customEmpty: 'لا أدوار خاصة بمحلك بعد',
      customEmptyFix: 'أنشئ دورًا، أو انسخ دورًا جاهزًا وعدّله.',
      /** Who works in it. */
      members: pluralAr({
        zero: 'لا أعضاء فيه',
        one: 'عضو واحد',
        two: 'عضوان',
        few: '{count} أعضاء',
        many: '{count} عضوًا',
        other: '{count} عضو',
      }),
      permissions: pluralAr({
        zero: 'بلا صلاحيات',
        one: 'صلاحية واحدة',
        two: 'صلاحيتان',
        few: '{count} صلاحيات',
        many: '{count} صلاحية',
        other: '{count} صلاحية',
      }),
      /** What each built-in role is for, in a line, by its key. */
      about: {
        manager: 'يدير عمل المحل كله، ويوافق على ما يحتاج موافقة. لا الاشتراك ولا الفريق ولا المحاسبة.',
        cashier: 'يبيع ويدير ورديته، ويستلم أجهزة الصيانة ويسلّمها. الخصم والنقد بحد، والمرتجع بموافقة مدير.',
        technician: 'يستلم أجهزة الصيانة ويشخّصها ويصلحها ويفحصها. لا يبيع، ولا يرى التكلفة.',
        accountant: 'التقارير والمحاسبة والمصروفات وفواتير الموردين، ويرى التكلفة. لا يبيع.',
      },
      /** On a built-in role: its permissions, read only, and a copy to start from. */
      view: 'اعرض الصلاحيات',
      viewLabel: 'اعرض صلاحيات «{role}»',
      viewTitle: 'صلاحيات «{role}»',
      viewDescription: 'دور جاهز لا يتغير. انسخه إلى دور جديد لتعدّله.',
      copy: 'انسخ إلى دور جديد',
      copyLabel: 'انسخ «{role}» إلى دور جديد',
      create: { label: 'أنشئ دورًا', done: 'أُنشئ الدور «{role}»' },
      edit: 'عدّل',
      editLabel: 'عدّل «{role}»',
      save: { label: 'احفظ الدور', done: 'حُفظ الدور «{role}»' },
      delete: { label: 'احذف', done: 'حُذف الدور «{role}»' },
      deleteLabel: 'احذف «{role}»',
      deleteTitle: 'احذف الدور «{role}»؟',
      deleteText: 'يُحذف الدور وصلاحياته، ولا يرجع.',
      deleteConfirm: 'احذف الدور',
      failed: 'تعذّر تحميل الأدوار',
      failedFix: 'تأكد من الاتصال، ثم أعد المحاولة.',
    },
    /** The sheet that creates or edits a role. */
    editor: {
      createTitle: 'دور جديد',
      copyTitle: 'دور جديد من «{role}»',
      editTitle: 'عدّل «{role}»',
      description: 'اختر ما يراه العضو وما يفعله. ما لا تختاره لا يظهر له.',
      name: 'اسم الدور',
      nameHint: 'مثل «مشرف مبيعات» أو «أمين المخزن».',
      nameRequired: 'اكتب اسم الدور.',
      permissions: 'الصلاحيات',
      chosen: pluralAr({
        zero: 'لم تختر صلاحية بعد',
        one: 'صلاحية واحدة مختارة',
        two: 'صلاحيتان مختارتان',
        few: '{count} صلاحيات مختارة',
        many: '{count} صلاحية مختارة',
        other: '{count} صلاحية مختارة',
      }),
      /** How a permission that can ask for approval runs (contracts 1.6), as read with its name. */
      modeLabel: 'كيف تعمل «{permission}»',
      allow: 'بلا موافقة',
      upTo: 'حتى حد، وما فوقه بموافقة مدير',
      approval: 'بموافقة مدير دائمًا',
      limitPercent: 'الحد بلا موافقة، نسبة مئوية',
      limitMoney: 'الحد بلا موافقة، بالريال',
      limitRequired: 'اكتب الحد.',
      limitInvalid: 'اكتب رقمًا، مثل 15 أو 15.5.',
      limitTooHigh: 'النسبة لا تزيد على 100.',
      /** A grant, as a built-in role's permissions show it. */
      withApproval: 'بموافقة مدير',
      /** Before the limit, a percentage or an amount: «بلا موافقة حتى 5%». */
      limitUpTo: 'بلا موافقة حتى',
      ownerOnly: 'للمالك وحده',
      ownerOnlyNote: 'الاشتراك، والفريق والأدوار، والفروع للمالك وحده، ولا تدخل في أي دور.',
      /** A permission that exposes money or data (contracts 2.3), and what it exposes. */
      sensitive: 'حساسة: {what}',
      exposes: {
        cost: 'تكشف التكلفة والربح',
        discount: 'تُنقص سعر البيع',
        price: 'تغيّر سعر البيع',
        refund: 'ترد المال للعميل',
        cash: 'تحرّك نقد الدرج',
        tradeIn: 'تدفع من الدرج',
        invoices: 'تعدّل فواتير صدرت',
        data: 'تُخرج بيانات المحل كلها',
        customers: 'تُخرج بيانات العملاء',
        billing: 'الاشتراك والدفع',
        team: 'الفريق وصلاحياته',
        branches: 'فروع المحل',
      },
      profitNeedsCost: 'الربح يحتاج معها «رؤية التكلفة والربح وقيمة المخزون».',
      /** A permission of an add-on the shop does not have now. */
      needsAddon: 'تعمل مع إضافة «{addon}»',
    },
    /** The areas the permissions are grouped in, beside the sections' own names (`nav`). */
    areas: {
      tradeIn: 'شراء المستعمل',
      other: 'أخرى',
    },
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
      /** From 50rem, after the filters' buttons: the filters go, the search stays. */
      clearFilters: 'امسح الفلاتر',
      /** A filter of several values with none picked, on its button: «النوع: الكل». */
      all: 'الكل',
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
      /** After the same price with VAT, shown beside it (D13). */
      withVat: 'شاملة الضريبة',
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

    /** ChipInput: a few short values typed one after another. */
    chips: {
      remove: 'احذف «{value}»',
      suggestions: 'اقتراحات {label}',
    },
  },

  /**
   * The error messages, by the database's keys (contracts 2.4): exported from
   * private.error_catalog at build time (scripts/build-demo-db.ts). Change
   * them in the migration, not here. PixaError shows them (src/backend).
   */
  errors: errorsAr,

  /**
   * The port's own refusals (src/backend/port.ts), by their `details.reason`:
   * an internal_error the database never sends, with words of its own.
   */
  portErrors: {
    /** A call made as a persona the demo no longer acts as: a switch or a start over came first. */
    acting_as_another: {
      message: 'لم يُرسل: تبدّل الدور أو بدأ الديمو من جديد قبل إرساله.',
      hint: 'لم يتغير شيء. أعده إن كنت ما زلت تحتاجه.',
    },
  },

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
    variant: 'الخيار',
    category: 'التصنيف',
    goods_receipt: 'سند الاستلام',
    stocktake: 'الجرد',
    supplier: 'المورد',
  },

  /**
   * المخزون (M1): the catalog, the devices and their lifeline. A product is
   * «صنف»; its variants are «خيارات», as Saudi merchants know them from their
   * online stores; «النوع» is the product's kind (device, accessory…).
   */
  inventory: {
    /** A product's kind (create_product.kind). */
    kinds: {
      device: 'جهاز',
      accessory: 'إكسسوار',
      part: 'قطعة غيار',
      service: 'خدمة',
    },
    /** The kind filter's chips, a group of products each. */
    kindGroups: {
      device: 'أجهزة',
      accessory: 'إكسسوارات',
      part: 'قطع غيار',
      service: 'خدمات',
    },
    /** How a product's stock is kept (create_product.tracking). */
    tracking: {
      serialized: 'كل قطعة برقمها',
      quantity: 'بالعدد',
      none: 'بلا مخزون',
    },
    /** What each device of an option is known by (Variant.identity). */
    identity: {
      imei: 'رقم IMEI واحد',
      imei_dual: 'رقما IMEI',
      serial: 'رقم تسلسلي',
      none: 'بلا رقم',
    },
    /** A device's condition (UnitSummary.condition). */
    conditions: {
      new: 'جديد',
      open_box: 'مفتوح الكرتون',
      used: 'مستعمل',
      refurbished: 'مجدَّد',
    },
    /** An option's VAT, by ZATCA's codes (Variant.tax_category). */
    taxCategories: {
      S: 'خاضع للضريبة',
      Z: 'بنسبة صفر',
      E: 'معفى من الضريبة',
      O: 'خارج نطاق الضريبة',
    },
    /** How a device came to the shop (get_unit: unit.acquisition). */
    acquisitions: {
      purchase: 'شراء',
      opening_balance: 'رصيد افتتاحي',
      trade_in: 'استبدال من عميل',
    },
    /** Why stock moved, by the adjustment's reason (contracts adjust_stock). */
    reasons: {
      damaged: 'تالف',
      lost: 'مفقود',
      stolen: 'مسروق',
      found: 'عُثر عليه',
      correction: 'تصحيح',
      internal_use: 'للاستعمال في المحل',
      mark_faulty: 'معيب',
      cleared: 'سليم بعد الفحص',
      stocktake: 'الجرد',
    },

    /** Words for what the database's errors name by a code (contracts 2.4), never the code itself. */
    errorWords: {
      /** A field this screen does not name. */
      field: 'هذا الحقل',
      archived: 'مؤرشف',
      /** A state this version does not name. */
      state: 'حالته الآن',
      actions: {
        create_product: 'إضافة الصنف',
        update_product: 'تعديل الصنف',
        save_variant: 'حفظ الخيار',
        archive_catalog_item: 'الأرشفة',
        save_category: 'حفظ التصنيف',
        update_unit: 'تعديل الجهاز',
        correct_unit_imei: 'تصحيح الـIMEI',
        other: 'هذا',
      },
    },

    /** «الأصناف» (screens.inventory.products). */
    products: {
      /** Opens the new product's sheet (productForm.create). */
      add: 'أضف صنفًا',
      /** Opens the categories' sheet. */
      categories: 'التصنيفات',
      search: 'ابحث في الأصناف',
      searchPlaceholder: 'الاسم، أو العلامة، أو الموديل، أو الرمز، أو الباركود',
      columns: {
        name: 'الصنف',
        category: 'التصنيف',
        kind: 'النوع',
        options: 'الخيارات',
        stock: 'المخزون',
        price: 'السعر',
      },
      filters: {
        kind: 'النوع',
        category: 'التصنيف',
        /** Stock as of one branch, or the shop's (list_products). */
        stockIn: 'المخزون في',
        allBranches: 'كل الفروع',
        show: 'العرض',
        current: 'القائمة',
        archived: 'المؤرشفة',
      },
      /** Before the lowest of a product's prices, when its options differ. */
      priceFrom: 'من',
      archived: 'مؤرشف',
      noCategory: 'بلا تصنيف',
      empty: {
        title: 'لا أصناف بعد',
        description: 'أضف أول صنف بخياراته وأسعاره، ثم استلم مخزونه.',
      },
      optionCount: pluralAr({
        zero: 'بلا خيارات',
        one: 'خيار واحد',
        two: 'خياران',
        few: '{count} خيارات',
        many: '{count} خيارًا',
        other: '{count} خيار',
      }),
    },

    /** A product's page (screens.pages.product). */
    product: {
      /** Opens the product's sheet. */
      edit: 'عدّل الصنف',
      archive: { label: 'أرشف الصنف', done: 'أُرشف الصنف' },
      restore: { label: 'أعد الصنف إلى القائمة', done: 'أُعيد الصنف إلى القائمة' },
      archiveConfirm: {
        title: 'أرشف «{name}»؟',
        description: 'يختفي من القوائم والبيع والاستلام، وتبقى مستنداته وسيرة أجهزته. وتعيده متى شئت.',
      },
      archivedNotice: 'هذا الصنف مؤرشف: لا يُباع ولا يُستلم حتى تعيده إلى القائمة.',
      /** Stock on hand in every branch: «12 جهازًا في المخزون». */
      inStock: '{stock} في المخزون',
      options: 'الخيارات',
      /** Opens the sheet that adds options (addOptions). */
      addOptions: 'أضف خيارات',
      details: 'التفاصيل',
      fields: {
        kind: 'النوع',
        brand: 'العلامة',
        model: 'الموديل',
        category: 'التصنيف',
        tracking: 'التتبع',
        warranty: 'الضمان',
        tac: 'رموز الطراز (TAC)',
      },
      warrantyMonths: pluralAr({
        zero: 'بلا ضمان',
        one: 'شهر واحد',
        two: 'شهران',
        few: '{count} أشهر',
        many: '{count} شهرًا',
        other: '{count} شهر',
      }),
      /** An option with no color, storage or region: the product's one option. */
      onlyOption: 'الخيار الوحيد',
      columns: {
        option: 'الخيار',
        sku: 'الرمز',
        barcode: 'الباركود',
        price: 'السعر',
        cost: 'التكلفة',
      },
      /** One branch's stock, on a phone's row: «فرع العليا: 4». */
      branchStock: '{branch}: {count}',
    },

    /** An option's sheet, from the product's page. */
    option: {
      save: { label: 'احفظ الخيار', done: 'حُفظ الخيار' },
      archive: { label: 'أرشف الخيار', done: 'أُرشف الخيار' },
      restore: { label: 'أعد الخيار', done: 'أُعيد الخيار' },
      archiveConfirm: {
        title: 'أرشف «{label}»؟',
        description: 'لا يُباع ولا يُستلم بعدها، ويبقى في سجلات الصنف. وتعيده متى شئت.',
      },
      archived: 'مؤرشف',
      stock: 'المخزون',
      buckets: {
        onHand: 'في المخزون',
        reserved: 'محجوز',
        faulty: 'معيب',
        inTransit: 'قيد التحويل',
      },
      priceHistory: 'سجل الأسعار',
      reorderInvalid: 'اكتب عددًا صحيحًا من 0 إلى مليون، أو اتركه فارغًا.',
      /** Who set a price, and when: «نورة، 3 ديسمبر 2026». */
      priceSet: '{by}، {when}',
      fields: {
        color: 'اللون',
        storage: 'السعة',
        region: 'المنطقة',
        sku: 'الرمز (SKU)',
        barcode: 'الباركود',
        price: 'السعر',
        cost: 'متوسط التكلفة',
        tax: 'الضريبة',
        reorderPoint: 'حد إعادة الطلب',
        identity: 'رقم الجهاز',
      },
      hints: {
        price: 'يسري على ما يُباع بعد الحفظ.',
        region: 'إن اختلف الطراز بين البلدان.',
        barcode: 'كما على العلبة، ليُمسح عند البيع.',
        reorderPoint: 'ينبّهك PIXA حين يقل المخزون عنه.',
      },
    },

    /** A new product, and a product's own fields. */
    productForm: {
      createTitle: 'صنف جديد',
      editTitle: 'عدّل الصنف',
      create: { label: 'أضف الصنف', done: 'أُضيف الصنف «{name}»' },
      save: { label: 'احفظ الصنف', done: 'حُفظ الصنف' },
      kind: 'النوع',
      name: 'الاسم',
      nameHint: 'كما يعرفه عملاؤك: «iPhone 16 Pro».',
      brand: 'العلامة',
      model: 'الموديل',
      category: 'التصنيف',
      noCategory: 'بلا تصنيف',
      tracking: 'التتبع',
      trackingHint: '«كل قطعة برقمها» للقطع الغالية التي لكل منها رقم تسلسلي.',
      identity: 'رقم الجهاز',
      identityHint: 'الجوال بشريحتين له رقما IMEI، فيُمسح كلاهما عند الاستلام.',
      warranty: 'الضمان بالأشهر',
      tac: 'رموز الطراز (TAC)',
      tacHint: 'أول 8 أرقام من الـIMEI: يقترح PIXA هذا الصنف عند مسح جهاز يبدأ بها.',
      options: 'الخيارات',
      optionsHint: 'لكل لون وسعة خيار بسعره: اكتب الألوان والسعات، ثم سعر كل سعة.',
      colors: 'الألوان',
      colorsPlaceholder: 'أسود',
      storages: 'السعات',
      storagesPlaceholder: '256GB',
      price: 'السعر',
      /** The price of every option of one storage. */
      priceOf: 'سعر {storage}',
      sku: 'الرمز (SKU)',
      barcode: 'الباركود',
      /** The options it will add, each removable. */
      preview: 'ستُضاف هذه الخيارات',
      removeOption: 'احذف «{label}»',
      restoreRemoved: pluralAr({
        zero: 'لا محذوف',
        one: 'أعد الخيار المحذوف',
        two: 'أعد الخيارين المحذوفين',
        few: 'أعد الخيارات المحذوفة ({count})',
        many: 'أعد الخيارات المحذوفة ({count})',
        other: 'أعد الخيارات المحذوفة ({count})',
      }),
      /** An option the product has already, left out. */
      exists: 'موجود',
      errors: {
        nameRequired: 'اكتب اسم الصنف.',
        priceRequired: 'اكتب السعر.',
        priceInvalid: 'اكتب السعر بالأرقام، مثل 3499 أو 3499.50.',
        priceOver: 'السعر أكثر من الحد، وهو {max} ريال.',
        noOptions: 'أبقِ خيارًا واحدًا على الأقل.',
        tooMany: 'مئة خيار على الأكثر في الصنف الواحد، وهنا {count}.',
        tacInvalid: 'رمز الطراز 8 أرقام، و«{value}» ليس كذلك.',
        warrantyInvalid: 'الضمان من 0 إلى 120 شهرًا.',
        duplicate: 'خياران بالصفات نفسها: «{label}».',
        codeFormat: 'بلا مسافات، و64 حرفًا على الأكثر.',
      },
    },

    /** Options added to a product that has some. */
    addOptions: {
      title: 'أضف خيارات',
      submit: {
        label: 'أضف الخيارات',
        done: pluralAr({
          zero: 'لم يُضف خيار',
          one: 'أُضيف خيار واحد',
          two: 'أُضيف خياران',
          few: 'أُضيفت {count} خيارات',
          many: 'أُضيف {count} خيارًا',
          other: 'أُضيف {count} خيار',
        }),
      },
      nothingNew: 'كل هذه الخيارات في الصنف من قبل.',
      /** After a failure part of the way: the rest stays in the sheet, to send again. */
      partly: 'أُضيف {done} من {total}، وبقي الباقي هنا.',
    },

    /** The categories' sheet (save_category, archive_catalog_item). */
    categories: {
      title: 'التصنيفات',
      description: 'رتّب الأصناف في شجرة: «جوالات»، وتحته «آيفون».',
      new: 'تصنيف جديد',
      name: 'الاسم',
      parent: 'تحت',
      topLevel: 'في الأعلى',
      add: { label: 'أضف التصنيف', done: 'أُضيف التصنيف «{name}»' },
      save: { label: 'احفظ التصنيف', done: 'حُفظ التصنيف' },
      edit: 'عدّل «{name}»',
      archive: { label: 'أرشف «{name}»', done: 'أُرشف التصنيف «{name}»' },
      restore: { label: 'أعد «{name}»', done: 'أُعيد التصنيف «{name}»' },
      show: 'العرض',
      current: 'القائمة',
      archived: 'المؤرشفة',
      empty: 'لا تصنيفات بعد. أضف أولها أعلاه.',
      emptyArchived: 'لا تصنيفات مؤرشفة.',
      nameRequired: 'اكتب اسم التصنيف.',
      cycle: 'لا يكون التصنيف تحت نفسه، ولا تحت ما تحته.',
    },

    /** «الأجهزة» (screens.inventory.devices). */
    devices: {
      search: 'ابحث في الأجهزة',
      searchPlaceholder: 'IMEI أو الرقم التسلسلي',
      /** The search runs from 4 digits (list_units). */
      shortQuery: 'اكتب 4 أرقام أو أكثر من الـIMEI أو الرقم التسلسلي.',
      columns: {
        number: 'الرقم',
        device: 'الجهاز',
        status: 'الحالة',
        branch: 'الفرع',
        received: 'الاستلام',
        price: 'السعر',
        cost: 'التكلفة',
      },
      filters: {
        status: 'الحالة',
        branch: 'الفرع',
        allBranches: 'كل الفروع',
        condition: 'جديد أو مستعمل',
        anyCondition: 'الكل',
      },
      empty: {
        title: 'لا أجهزة بعد',
        description: 'الأجهزة تدخل المخزون بالاستلام، كل جهاز برقمه.',
      },
      serial: 'الرقم التسلسلي {serial}',
    },

    /** A device's page (screens.pages.device), and its lifeline (screens.pages.deviceHistory). */
    unit: {
      conditionGrade: '{condition}، الدرجة {grade}',
      in: 'في {branch}',
      price: 'سعر البيع',
      /** The price of a device that has left the shop: what it was listed at. */
      listedPrice: 'السعر المعروض',
      /** Under a sold device's listed price: it may have sold for less. */
      soldPriceOn: 'سعر بيعه في فاتورته',
      cost: 'التكلفة',
      /** Under the cost of a new device: its option's average (D9). */
      costOfNew: 'متوسط تكلفة خياره',
      /** Under the cost of any other: what this one cost. */
      costOfOwn: 'تكلفة هذا الجهاز بعينه',
      numbers: 'أرقام الجهاز',
      imei1: 'IMEI',
      imei2: 'IMEI الثاني',
      serial: 'الرقم التسلسلي',
      details: 'التفاصيل',
      fields: {
        product: 'الصنف',
        condition: 'جديد أو مستعمل',
        grade: 'الدرجة',
        battery: 'صحة البطارية',
        acquisition: 'مصدره',
        received: 'استُلم',
        supplierWarranty: 'ضمان المورد حتى',
        customerWarranty: 'ضمان العميل حتى',
        notes: 'ملاحظات',
      },
      /** Opens the device's sheet (unitEdit). */
      edit: 'عدّل الجهاز',
      /** Opens the IMEI's correction (imeiFix). */
      correct: 'صحّح الـIMEI',
      /** correct_unit_imei runs in the device's branch only. */
      correctInBranch: 'يُصحَّح الرقم في فرع الجهاز: انتقل إلى {branch} لتصحيحه.',
      /** Each event of the lifeline: one word on the track, and a title in the list. */
      events: {
        received: { label: 'استلام', title: 'استُلم في {branch}' },
        updated: { label: 'تعديل', title: 'عُدّلت صفاته' },
        imeiCorrected: { label: 'تصحيح', title: 'صُحّح رقمه' },
        markedFaulty: { label: 'عطل', title: 'سُجّل معيبًا في {branch}' },
        cleared: { label: 'فحص', title: 'عاد سليمًا إلى المخزون في {branch}' },
        writtenOff: { label: 'شطب', title: 'شُطب من المخزون في {branch}' },
        found: { label: 'عثور', title: 'عُثر عليه في {branch}' },
        sold: { label: 'بيع', title: 'بِيع في {branch}' },
        /** A kind of event this version does not know: what it became. */
        other: { label: 'تغيّر', title: 'صار «{status}» في {branch}' },
      },
      /** The hollow step, while the device is the shop's to sell. */
      next: { label: 'بيع', title: 'البيع', detail: 'لم يُبع بعد' },
      by: 'بواسطة {name}',
      reason: 'السبب: {reason}',
      priceChange: 'السعر من {from} إلى {to}',
      gradeChange: 'الدرجة من {from} إلى {to}',
      numberChange: 'كان {before}، وصار {after}',
      /** A price or grade that was empty. */
      noValue: 'بلا',
      /** A device without a price of its own, in a price change: it sells at its option's. */
      optionPrice: 'سعر خياره',
      acquisitionCost: 'تكلفة الشراء',
      documents: {
        goods_receipt: 'سند الاستلام {no}',
        stock_adjustment: 'تسوية المخزون {no}',
        sale: 'الفاتورة {no}',
        other: 'المستند {no}',
      },
      /** A document of a branch the member does not work in (D32): shown, not opened. */
      otherBranch: 'في {branch}، وليس من فروعك، فلا يُفتح من هنا.',
    },

    /** update_unit's sheet. */
    unitEdit: {
      title: 'عدّل الجهاز',
      save: { label: 'احفظ', done: 'حُفظت صفات الجهاز' },
      grade: 'الدرجة',
      gradeHint: 'كما تصنّف الأجهزة في محلك: A أو B أو C.',
      price: 'سعر البيع',
      newPrice: 'سعر الجهاز الجديد سعر خياره، ويُعدَّل من صفحة الصنف.',
      priceHint: 'اتركه فارغًا ليُباع بسعر خياره.',
      battery: 'صحة البطارية (%)',
      batteryInvalid: 'صحة البطارية من 0 إلى 100.',
      supplierWarranty: 'ضمان المورد حتى',
      notes: 'ملاحظات',
    },

    /** correct_unit_imei's sheet, with check_imei as the number is typed. */
    imeiFix: {
      title: 'صحّح الـIMEI',
      description: 'لرقم أُدخل خطأ عند الاستلام. ويبقى الرقم القديم في سيرة الجهاز.',
      submit: { label: 'صحّح الـIMEI', done: 'صُحّح الـIMEI' },
      reason: 'السبب',
      reasonHint: 'ما الذي حدث: «خطأ في المسح عند الاستلام».',
      imeiHint: '15 رقمًا، كما على العلبة أو بطلب ‎*#06#‎ على الجهاز.',
      checking: 'نفحص الرقم…',
      valid: 'رقم صحيح، وغير مسجل لجهاز آخر.',
      taken: 'هذا الرقم مسجل لجهاز آخر في محلك.',
      openTaken: 'افتح ذلك الجهاز',
      same: 'هذا رقمه الآن.',
      unchanged: 'لم يتغير شيء: اكتب الرقم الصحيح.',
    },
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
   * Selling (M2, src/features/sell): the till, the cart, paying, the receipt
   * and the parked carts. Its screens' names are `nav.sell` and
   * `screens.sell`; the database's errors are `errors`.
   */
  sell: {
    /** The row over the search: which drawer, and its shift. */
    till: {
      /** The drawer picker, as read. */
      chooseRegister: 'اختر الدرج',
      shift: 'وردية {no}',
      /** «فتحها فهد 9:02 ص». */
      openedBy: 'فتحها {name} {time}',
      loadFailed: 'تعذّر تحميل الدرج',
      loadFailedFix: 'تأكد من الاتصال، ثم أعد المحاولة.',
    },

    /** No open shift on the drawer: every in-store sale needs one, whatever the tender (contracts 1.12). */
    shiftGate: {
      title: 'لا وردية مفتوحة على {register}',
      description: 'كل بيع في المحل يحتاج وردية مفتوحة على درجه، نقدًا كان أو بالبطاقة. عُدّ النقد في الدرج، ثم افتح الوردية.',
      float: 'النقد في الدرج الآن',
      floatHint: 'عُدّه قبل أول بيع. صفر إن كان الدرج فارغًا.',
      note: 'ملاحظة',
      noteHint: 'اختيارية: ما يحتاج المراجع أن يعرفه.',
      open: { label: 'افتح الوردية', done: 'فُتحت الوردية {no}' },
      cannotOpen: 'فتح الوردية لمن يملك صلاحيتها.',
      cannotOpenFix: 'اطلب من المدير أن يفتحها على هذا الدرج، ثم يبدأ البيع.',
      counted: 'عُدّت وردية {no} على {register} ولم تُقفل، فلا بيع عليها.',
      countedFix: 'أقفلها من «{screen}»، ثم افتح وردية جديدة.',
      /** The way to the shift screen. */
      toShift: 'افتح «{screen}»',
      noRegisters: 'لا درج في هذا الفرع',
      noRegistersFix: 'يضيف المالك أو المدير درجًا من الإعدادات، ثم يبدأ البيع.',
    },

    search: {
      label: 'امسح الباركود أو الـIMEI، أو اكتب اسم المنتج',
      /** The field's hint on a phone, where the label does not fit. */
      short: 'امسح، أو اكتب اسم المنتج',
      /** The chips over the results. */
      groups: {
        label: 'اعرض',
        all: 'الكل',
        device: 'أجهزة',
        used: 'مستعمل',
        accessory: 'إكسسوارات',
        other: 'قطع وخدمات',
      },
      /** A tile's kind, over its name. */
      kind: {
        device: 'جهاز',
        accessory: 'إكسسوار',
        part: 'قطعة غيار',
        service: 'خدمة',
      },
      condition: {
        new: 'جديد',
        open_box: 'مفتوح العلبة',
        used: 'مستعمل',
        refurbished: 'مجدّد',
      },
      grade: 'درجة {grade}',
      available: 'المتوفر {count}',
      soldOut: 'نفد هنا',
      /** Under the results when there are more than shown. */
      more: 'تظهر أول {shown} من {total}. اكتب أكثر لتضييق البحث.',
      empty: 'لا شيء بهذا الاسم أو الرقم',
      emptyFix: 'جرّب جزءًا من الاسم، أو امسح الباركود.',
      nothingHere: 'لا أصناف للبيع في هذا الفرع بعد',
      nothingHereFix: 'تُضاف الأصناف وتُستلم من «المخزون».',
      loading: 'نحمّل الأصناف',
      loadFailed: 'تعذّر تحميل الأصناف',
      loadFailedFix: 'المسح بالباركود والـIMEI يعمل. أعد المحاولة للبحث بالاسم.',
      notFound: 'لا صنف بالرقم {code} في المحل',
      notFoundFix: 'تأكد من الرقم، أو ابحث بالاسم.',
      /** A device scanned that is not for sale here: the database's reason follows. */
      notHere: '{label} لا يُباع هنا',
      added: 'أُضيف {label}',
      already: '{label} في السلة',
    },

    cart: {
      title: 'السلة',
      empty: 'السلة فارغة',
      emptyHint: 'امسح جهازًا أو صنفًا، أو اختره من القائمة.',
      /** A parked cart back in the till. */
      resumed: 'من المعلّقة: {label}',
      resumedUnnamed: 'سلة معلّقة',
      /** Before the database prices a new line. */
      pricing: 'يُسعَّر',
      /** «2 × 49.00» under a line: the quantity, then its price for one. */
      times: '{qty} ×',
      lineDiscount: 'خصم',
      subtotal: 'المجموع',
      discount: 'الخصم',
      total: 'الإجمالي',
      /** Prices with their VAT: how much of the total is VAT. */
      vatIncluded: 'منه ضريبة القيمة المضافة',
      vat: 'ضريبة القيمة المضافة',
      approvalDiscount: 'الخصم {requested} فوق حدك {limit}، فيطلب الإتمام موافقة مدير.',
      approvalDiscountAny: 'الخصم يحتاج موافقة مدير عند الإتمام.',
      approvalOverride: 'تغيير السعر يحتاج موافقة مدير عند الإتمام.',
      /** A line's button, as read. */
      editLine: 'عدّل {label}',
      decrease: 'أنقص {label}',
      increase: 'زد {label}',
      quantityOf: 'كمية {label}',
      docDiscount: 'خصم على الفاتورة',
      park: { label: 'علّق', done: 'عُلّقت السلة' },
      parkTitle: 'علّق السلة',
      parkDescription: 'تبقى في «{screen}» ليكملها أي جهاز في الفرع. لا تحجز شيئًا من المخزون.',
      parkDropsDocDiscount: { title: 'الخصم على الفاتورة لا يُعلَّق معها.', description: 'أعده حين تكملها. وخصم كل سطر يبقى معه.' },
      parkName: 'اسم للسلة',
      parkNameHint: 'ليعرفها من يكملها: اسم الزبون مثلًا.',
      clear: { label: 'أفرغ السلة', done: 'أُفرغت السلة' },
      clearConfirm: {
        title: 'أفرغ السلة؟',
        description: 'تُحذف أسطرها من هذا الجهاز. وإن عادت من المعلّقة فتبقى هناك.',
      },
      /** The phone's bar: the cart's button. */
      open: 'السلة، {count}',
      /** The way to pay picked before «ادفع». */
      payWith: 'طريقة الدفع',
      modes: {
        cash: 'نقد',
        mada: 'مدى',
        split: 'قسّم الدفع',
      },
      pay: 'ادفع',
      /** Why «ادفع» waits. */
      fixLines: 'صحّح الأسطر المعلّمة أولًا.',
    },

    /** One line's sheet: its quantity, discount and price. */
    line: {
      qty: 'الكمية',
      discount: 'خصم السطر',
      discountKind: { amount: 'مبلغ', percent: 'نسبة' },
      discountAmount: 'مبلغ الخصم',
      discountPercent: 'نسبة الخصم',
      /** Under the discount: the cashier's own limit (pos.discount). */
      limit: 'حدك {limit} بلا موافقة.',
      limitNone: 'كل خصم منك يحتاج موافقة مدير.',
      reason: 'سبب الخصم',
      reasonHint: 'اختياري، ويظهر في الفاتورة.',
      price: 'سعر القطعة',
      priceHint: 'سعر الرف',
      priceApproval: 'تغيير السعر يحتاج موافقة مدير عند الإتمام.',
      apply: { label: 'طبّق', done: 'تغيّر السطر' },
      remove: { label: 'احذف من السلة', done: 'حُذف من السلة' },
      qtyInvalid: 'اكتب كمية من 1 إلى 9,999.',
      discountInvalid: 'اكتب نسبة حتى 100، أو مبلغًا أكبر من صفر.',
      priceInvalid: 'اكتب السعر بالريال، مثل 3,499 أو 3,499.50.',
    },

    /** «خصم على الفاتورة». */
    docDiscount: {
      title: 'خصم على الفاتورة',
      description: 'يتوزع على الأسطر بنسبها، بعد خصوماتها.',
      apply: { label: 'طبّق', done: 'تغيّر الخصم' },
      remove: { label: 'أزل الخصم', done: 'أُزيل الخصم' },
    },

    pay: {
      title: 'الدفع',
      due: 'المستحق',
      paid: 'المدفوع',
      remaining: 'المتبقي',
      change: 'الباقي للزبون',
      over: 'المبالغ أكثر من المستحق. صحّح أحدها.',
      tender: {
        cash: 'نقد',
        card: 'بطاقة',
        bank_transfer: 'تحويل بنكي',
      },
      /** The chips that add a tender. */
      add: 'أضف وسيلة دفع',
      remove: 'احذف دفعة {tender}',
      edit: 'عدّل دفعة {tender}',
      handed: 'المستلم من الزبون',
      amount: 'مبلغ {tender}',
      theRestHint: 'اتركه صفرًا ليأخذ كل المتبقي، أو اكتب جزءه لتقسيم الدفع.',
      network: 'نوع البطاقة',
      networks: {
        mada: 'مدى',
        visa: 'فيزا',
        mastercard: 'ماستركارد',
        amex: 'أمريكان إكسبريس',
        other: 'أخرى',
      },
      reference: 'رقم الحوالة',
      referenceHint: 'كما في إشعار البنك.',
      referenceRequired: 'اكتب رقم الحوالة.',
      complete: { label: 'أكمل البيع', done: 'تم البيع' },
      /** M3 brings customers, and with them the standard (B2B) invoice. */
      b2b: 'الفاتورة هنا مبسطة. فاتورة المنشأة برقمها الضريبي (القياسية) تأتي مع العملاء.',
    },

    /** A manager's PIN, when the sale asks more than the cashier may (contracts 1.6). */
    approval: {
      title: 'موافقة مدير',
      discount: 'الخصم {requested} فوق حدك {limit}.',
      discountAny: 'هذا الخصم يحتاج موافقة.',
      override: 'تغيير السعر يحتاج موافقة.',
      how: 'يختار المدير اسمه ويكتب رمزه على هذا الجهاز.',
      approver: 'من يوافق',
      pin: 'الرمز',
      pinHint: 'من 4 إلى 8 أرقام.',
      confirm: { label: 'وافق وأكمل البيع', done: 'تمت الموافقة' },
      none: 'لا أحد في هذا الفرع يوافق على هذا الآن',
      noneFix: 'قلّل الخصم إلى حدك، أو اطلب من المالك أن يوافق.',
      /** An approver whose PIN is locked (5 wrong tries). */
      locked: 'مقفل حتى {time}',
      attemptsLeft: pluralAr({
        zero: 'قُفل الرمز 15 دقيقة.',
        one: 'بقيت محاولة واحدة قبل قفل الرمز.',
        two: 'بقيت محاولتان قبل قفل الرمز.',
        few: 'بقيت {count} محاولات قبل قفل الرمز.',
        many: 'بقيت {count} محاولة قبل قفل الرمز.',
        other: 'بقيت {count} محاولة قبل قفل الرمز.',
      }),
    },

    /** After the sale. */
    done: {
      title: 'تم البيع',
      document: 'فاتورة {no}',
      change: 'الباقي للزبون',
      print: { label: 'اطبع الإيصال', done: 'أُرسل الإيصال للطباعة' },
      paper: 'الورق',
      papers: { roll: 'إيصال 80 مم', a4: 'A4' },
      newSale: 'بيع جديد',
      receipt: 'الإيصال',
      zatca: 'الفوترة الإلكترونية: {status}',
      loadFailed: 'تعذّر تحميل الإيصال',
      loadFailedFix: 'البيع تم. أعد المحاولة، أو اطبعه لاحقًا من «المبيعات».',
    },

    /** The receipt: 80 mm or A4 (settings, «الإيصال»). Words in the receipt's own language. */
    receipt: {
      simplified: 'فاتورة ضريبية مبسطة',
      invoice: 'فاتورة',
      vatNumber: 'الرقم الضريبي',
      crNumber: 'السجل التجاري',
      phone: 'الجوال',
      number: 'رقم الفاتورة',
      date: 'التاريخ',
      cashier: 'الكاشير',
      register: 'الدرج',
      item: 'الصنف',
      qty: 'الكمية',
      price: 'السعر',
      amount: 'المبلغ',
      subtotal: 'المجموع',
      discount: 'الخصم',
      net: 'الإجمالي قبل الضريبة',
      vat: 'ضريبة القيمة المضافة {rate}',
      total: 'الإجمالي',
      payments: 'الدفع',
      tendered: 'المستلم',
      change: 'الباقي',
      qr: 'رمز التحقق من الفاتورة',
    },

    parked: {
      empty: 'لا سلال معلّقة',
      emptyHint: 'علّق سلة من «{screen}» ليكملها أي جهاز في الفرع.',
      unnamed: 'سلة بلا اسم',
      by: 'علّقها {name} {when}',
      resume: { label: 'أعدها إلى البيع', done: 'عادت السلة إلى البيع' },
      discard: { label: 'احذفها', done: 'حُذفت السلة' },
      discardConfirm: {
        title: 'احذف «{label}»؟',
        description: 'تُحذف من المعلّقة لكل الأجهزة، ولا ترجع.',
      },
      replaceConfirm: {
        title: 'في السلة الآن {count}',
        description: 'إعادة هذه السلة تأخذ مكان ما في السلة الآن، فيُحذف من هذا الجهاز.',
        confirm: 'خذ مكانها',
      },
      loadFailed: 'تعذّر تحميل السلال المعلّقة',
      loadFailedFix: 'تأكد من الاتصال، ثم أعد المحاولة.',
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
    /** The toolbar and the frame while the demo starts over, from this tab or another; its screens wait. */
    startingOver: 'نبدأ الديمو من جديد…',
    /** While it switches to a role that is none of the five (the fixtures' custom role). */
    switchingRole: 'نبدّل الدور…',
    /** While it switches to a persona, until their session is in. */
    switching: {
      owner: 'نفتح الديمو كمالك…',
      manager: 'نفتح الديمو كمدير…',
      cashier: 'نفتح الديمو ككاشير…',
      technician: 'نفتح الديمو كفني…',
      accountant: 'نفتح الديمو كمحاسب…',
    },
    /** The demo's toolbar (src/app/demo/demo-bar.tsx). */
    bar: {
      label: 'أدوات الديمو',
      badge: 'ديمو',
      /** Opens the welcome again. */
      about: 'عن الديمو',
      customRole: 'دور مخصص',
      /** The role menu's button, by the role on it. */
      role: '{role}، بدّل الدور',
      roleMenu: 'جرّب بدور آخر',
      /** The clock menu's button, by the day on it. */
      clock: '{day}، ساعة الديمو',
    },
    /** The clock menu (api.demo_set_clock): each move, and what it did. */
    clockMoves: {
      day: { label: 'قدّمها يومًا', done: 'تقدّمت الساعة يومًا' },
      week: { label: 'قدّمها أسبوعًا', done: 'تقدّمت الساعة أسبوعًا' },
      trialEnd: { label: 'إلى ما بعد نهاية التجربة', done: 'انتهت التجربة على ساعة الديمو' },
      graceEnd: { label: 'إلى ما بعد نهاية المهلة', done: 'انتهت المهلة على ساعة الديمو' },
      now: { label: 'أعدها إلى الآن', done: 'عادت الساعة إلى الآن' },
    },
    /** The welcome, the first time this browser opens the demo, and again from the toolbar. */
    welcome: {
      title: 'أهلًا بك في PIXA',
      lead: 'نظام البيع والمخزون والصيانة لمحلات الجوالات. هذا الديمو يعمل كله في متصفحك: جرّب ما تشاء، فلا يصل شيء منه إلى أحد.',
      ready: 'جرّب محلًا جاهزًا',
      scratch: 'ابدأ محلك من الصفر',
      /** Under the two ways, when it is opened again. */
      again: 'كلاهما يبدأ الديمو من جديد، وما غيّرته فيه يُمحى.',
    },
    /** Where the demo starts over from (api.demo_reset's scenarios). */
    start: {
      /** The start-over dialog's choice, read out as its group's name. */
      choose: 'من أين يبدأ الديمو',
      standard: 'المحل الجاهز',
      empty: 'محلك من الصفر',
      busy: 'المحل بعد شهرين',
      scenarios: {
        standard: 'النخبة للجوالات في يومه الرابع من التجربة: فرعان، وبضاعة في المخزون.',
        empty: 'محل فارغ باسمك، في أول يوم من تجربة 14 يومًا.',
        busy: 'النخبة للجوالات بعد 60 يومًا: مشترك، وفيه ثلاث إضافات.',
      },
      done: {
        standard: 'بدأ الديمو من جديد بالمحل الجاهز',
        empty: 'بدأ الديمو من جديد بلا محل',
        busy: 'بدأ الديمو من جديد بالمحل بعد شهرين',
      },
      /** From scratch: the shop's name, all api.create_shop needs from the visitor. */
      name: {
        label: 'اسم المحل',
        hint: 'كما يراه عملاؤك. تغيّره متى شئت من الإعدادات.',
        lead: 'محل فارغ باسمك، في أول يوم من تجربة 14 يومًا. تضيف بضاعتك وتبيع كما في محلك.',
        required: 'اكتب اسم المحل.',
        tooLong: 'الاسم أطول من 120 حرفًا.',
        busy: 'نجهّز محلك…',
      },
      scratch: { label: 'افتح محلي', done: 'محلك جاهز، وتجربته 14 يومًا' },
      back: 'رجوع',
      /** The first branch of a shop made from scratch. */
      branchName: 'الفرع الرئيسي',
    },
    /** The toolbar's switch between the five personas, each by its role. */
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
      description: 'اختر من أين يبدأ. يبدأ في كل تبويب وتعود مالكًا، وما غيّرته في الديمو يُمحى ولا يرجع.',
    },
  },
} as const;
