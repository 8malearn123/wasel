-- Catalogs (docs/contracts.md section 2): errors, features, add-ons and
-- prices, permissions and the built-in roles. Global rows, the same for every
-- shop. A test compares each of them with the contract's tables.

-- ---------------------------------------------------------------------------
-- 2.1 Features. A feature comes from exactly one source: the base plan or one
-- add-on (the plan's features are never sold as add-ons).
-- ---------------------------------------------------------------------------
create table app.features (
  key text primary key check (key ~ '^[a-z][a-z_]*$'),
  name_ar text not null,
  name_en text not null,
  sort int not null
);

insert into app.features (key, name_ar, name_en, sort) values
  ('pos', 'البيع', 'Point of sale', 10),
  ('inventory', 'المخزون', 'Inventory', 20),
  ('trade_in', 'شراء المستعمل', 'Trade-in', 30),
  ('returns', 'المرتجعات', 'Returns', 40),
  ('customers', 'العملاء', 'Customers', 50),
  ('purchasing', 'الشراء والموردون', 'Purchasing', 60),
  ('einvoicing', 'الفوترة الإلكترونية', 'E-invoicing', 70),
  ('reports', 'التقارير', 'Reports', 80),
  ('team', 'الفريق والأدوار', 'Team and roles', 90),
  ('branches_extra', 'الفروع الإضافية', 'Extra branches', 100),
  ('transfers', 'التحويلات', 'Transfers', 110),
  ('repairs', 'الصيانة', 'Repairs', 120),
  ('online_store', 'المتجر الإلكتروني', 'Online store', 130),
  ('shipping', 'الشحن', 'Shipping', 140),
  ('loyalty', 'الولاء', 'Loyalty', 150),
  ('promotions', 'الكوبونات والعروض', 'Coupons and promotions', 160),
  ('campaigns', 'الحملات', 'Campaigns', 170),
  ('accounting', 'المحاسبة', 'Accounting', 180),
  ('messages', 'الرسائل', 'Messages', 190);

-- ---------------------------------------------------------------------------
-- 2.2 Add-ons. Prices in halalas, before VAT (docs/pricing.md). Annual is
-- 10 months. The base plan is the row 'base'. Message credit packs are priced
-- in phase 6 (contracts section 5, item 1).
-- ---------------------------------------------------------------------------
create table app.addons (
  key text primary key check (key ~ '^[a-z][a-z_]*$'),
  type text not null check (type in ('base', 'toggle', 'quantity', 'consumption')),
  name_ar text not null,
  name_en text not null,
  price_monthly bigint check (price_monthly >= 0),
  price_annual bigint check (price_annual >= 0),
  in_trial boolean not null default false,
  trial_credits int not null default 0 check (trial_credits >= 0),
  sort int not null,
  check ((type = 'consumption') = (price_monthly is null)),
  check ((price_monthly is null) = (price_annual is null))
);

insert into app.addons (key, type, name_ar, name_en, price_monthly, price_annual, in_trial, trial_credits, sort) values
  ('base', 'base', 'باقة PIXA', 'PIXA plan', 14900, 149000, true, 0, 0),
  ('extra_branch', 'quantity', 'فرع إضافي', 'Extra branch', 9900, 99000, false, 0, 10),
  ('repairs', 'toggle', 'الصيانة', 'Repairs', 4900, 49000, true, 0, 20),
  ('online_store', 'toggle', 'المتجر الإلكتروني', 'Online store', 7900, 79000, true, 0, 30),
  ('loyalty_marketing', 'toggle', 'الولاء والتسويق', 'Loyalty and marketing', 3900, 39000, true, 0, 40),
  ('accounting', 'toggle', 'المحاسبة', 'Accounting', 4900, 49000, true, 0, 50),
  ('message_credits', 'consumption', 'رصيد الرسائل', 'Message credits', null, null, true, 50, 60);

create table app.addon_features (
  addon_key text not null references app.addons (key),
  feature_key text not null references app.features (key),
  primary key (addon_key, feature_key),
  unique (feature_key)
);

insert into app.addon_features (addon_key, feature_key) values
  ('base', 'pos'),
  ('base', 'inventory'),
  ('base', 'trade_in'),
  ('base', 'returns'),
  ('base', 'customers'),
  ('base', 'purchasing'),
  ('base', 'einvoicing'),
  ('base', 'reports'),
  ('base', 'team'),
  ('extra_branch', 'branches_extra'),
  ('extra_branch', 'transfers'),
  ('repairs', 'repairs'),
  ('online_store', 'online_store'),
  ('online_store', 'shipping'),
  ('loyalty_marketing', 'loyalty'),
  ('loyalty_marketing', 'promotions'),
  ('loyalty_marketing', 'campaigns'),
  ('accounting', 'accounting'),
  ('message_credits', 'messages');

-- ---------------------------------------------------------------------------
-- 2.3 Permissions. module.action keys. owner_only keys never enter a custom
-- role; limit_unit says what a limit counts (basis points or halalas).
-- approvable: a role may hold the key in 'approval' mode (◐ in 2.3), which
-- only the commands that take an approval can honour. A key with a limit is
-- approvable: above the limit it needs one (✓≤).
-- ---------------------------------------------------------------------------
create table app.permissions (
  key text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module text not null,
  name_ar text not null,
  name_en text not null,
  feature_key text references app.features (key),
  owner_only boolean not null default false,
  limit_unit text check (limit_unit in ('bp', 'money')),
  approvable boolean not null default false,
  sort int not null
);

insert into app.permissions (key, module, name_ar, name_en, feature_key, owner_only, limit_unit, sort) values
  ('shop.settings', 'shop', 'ملف المحل والضريبة والإيصال والإعدادات', 'Shop profile, VAT, receipt and settings', 'team', false, null, 10),
  ('team.manage', 'team', 'الدعوات والأدوار والفروع للأعضاء', 'Invites, roles and branches of members', 'team', true, null, 20),
  ('roles.manage', 'roles', 'الأدوار المخصصة', 'Custom roles', 'team', true, null, 30),
  ('billing.manage', 'billing', 'الاشتراك والإضافات والدفع والرصيد', 'Subscription, add-ons, payment and credits', null, true, null, 40),
  ('branches.manage', 'branches', 'إنشاء الفروع وتعديلها وإيقافها', 'Create, edit and deactivate branches', 'branches_extra', true, null, 50),
  ('audit.view', 'audit', 'سجل التدقيق', 'Audit log', 'team', false, null, 60),
  ('data.export', 'data', 'تصدير بيانات المحل', 'Export shop data', null, false, null, 70),
  ('catalog.view', 'catalog', 'الكتالوج والأسعار', 'Catalog and prices', 'inventory', false, null, 80),
  ('catalog.manage', 'catalog', 'المنتجات والأنواع والأسعار والتصنيفات', 'Products, variants, prices and categories', 'inventory', false, null, 90),
  ('inventory.view', 'inventory', 'المخزون والأجهزة وسيرتها', 'Stock, devices and their history', 'inventory', false, null, 100),
  ('inventory.receive', 'inventory', 'الاستلام', 'Receive goods', 'inventory', false, null, 110),
  ('inventory.adjust', 'inventory', 'التسويات والإتلاف وتصحيح الـIMEI', 'Adjustments, write-offs and IMEI corrections', 'inventory', false, null, 120),
  ('stocktake.count', 'stocktake', 'بدء الجرد والعدّ', 'Start stocktakes and count', 'inventory', false, null, 130),
  ('stocktake.apply', 'stocktake', 'اعتماد فروق الجرد', 'Apply stocktake variances', 'inventory', false, null, 140),
  ('cost.view', 'cost', 'التكلفة والربح وتقييم المخزون', 'Cost, profit and stock valuation', 'inventory', false, null, 150),
  ('import.run', 'import', 'الاستيراد من Excel', 'Import from Excel', 'inventory', false, null, 160),
  ('pos.sell', 'pos', 'البيع والتعليق', 'Sell and park carts', 'pos', false, null, 170),
  ('pos.discount', 'pos', 'خصم السطر والمستند (الحد بالنسبة)', 'Line and document discounts (limit in basis points)', 'pos', false, 'bp', 180),
  ('pos.price_override', 'pos', 'تغيير سعر السطر', 'Change a line price', 'pos', false, null, 190),
  ('shift.open', 'shift', 'فتح وردية', 'Open a shift', 'pos', false, null, 200),
  ('shift.cash_move', 'shift', 'التوريد والصرف والإيداع (الحد بالمبلغ)', 'Cash in, cash out and deposits (limit in halalas)', 'pos', false, 'money', 210),
  ('shift.close', 'shift', 'العدّ الأعمى وإقفال وردية بلا فرق', 'Blind count and close a shift without variance', 'pos', false, null, 220),
  ('shift.review', 'shift', 'رؤية الفرق، وطلب إعادة العدّ، والإقفال بفرق، وإقفال وردية غيره', 'See variances, request recounts, close with variance, close others'' shifts', 'pos', false, null, 230),
  ('sales.view_all', 'sales', 'كل مستندات الدفتر، لا وردية العضو وحدها', 'All ledger documents, not only the member''s shift', 'pos', false, null, 240),
  ('invoices.adjust', 'invoices', 'إشعار دائن أو مدين لتعديل سعر، وإعادة إصدار الفاتورة لمنشأة', 'Credit or debit notes for price changes, reissue invoices to businesses', 'returns', false, null, 250),
  ('returns.create', 'returns', 'المرتجع والاسترداد', 'Returns and refunds', 'returns', false, null, 260),
  ('customers.view', 'customers', 'العملاء وسجلهم', 'Customers and their history', 'customers', false, null, 270),
  ('customers.manage', 'customers', 'إضافة العميل وتعديله وتسجيل موافقاته', 'Add and edit customers, record consents', 'customers', false, null, 280),
  ('customers.privacy', 'customers', 'تصدير بيانات العميل وإخفاء هويته', 'Export customer data and anonymize customers', 'customers', false, null, 290),
  ('trade_in.create', 'trade_in', 'بدء شراء المستعمل وتقييمه', 'Start and assess trade-ins', 'trade_in', false, null, 300),
  ('trade_in.accept', 'trade_in', 'قبول الشراء ودفع ثمنه (الحد بالمبلغ)', 'Accept trade-ins and pay for them (limit in halalas)', 'trade_in', false, 'money', 310),
  ('trade_in.prices', 'trade_in', 'جدول أسعار شراء المستعمل', 'Trade-in price table', 'trade_in', false, null, 320),
  ('repairs.view', 'repairs', 'لوحة الصيانة والتذاكر', 'Repair board and tickets', 'repairs', false, null, 330),
  ('repairs.intake', 'repairs', 'استلام جهاز وفتح تذكرة', 'Take in a device and open a ticket', 'repairs', false, null, 340),
  ('repairs.diagnose', 'repairs', 'التشخيص والتقدير', 'Diagnosis and estimate', 'repairs', false, null, 350),
  ('repairs.work', 'repairs', 'بدء الإصلاح، والقطع، والحالة، ورمز القفل', 'Start repairs, parts, status and passcode', 'repairs', false, null, 360),
  ('repairs.qc', 'repairs', 'فحص الجودة', 'Quality control', 'repairs', false, null, 370),
  ('repairs.deliver', 'repairs', 'العربون، والتسليم، والإغلاق بلا إصلاح', 'Deposits, delivery and closing unrepaired', 'repairs', false, null, 380),
  ('repairs.manage', 'repairs', 'التعيين، والأولوية، وإعدادات الصيانة', 'Assignment, priority and repair settings', 'repairs', false, null, 390),
  ('suppliers.view', 'suppliers', 'الموردون وكشوفهم', 'Suppliers and their statements', 'purchasing', false, null, 400),
  ('suppliers.manage', 'suppliers', 'إضافة المورد وتعديله', 'Add and edit suppliers', 'purchasing', false, null, 410),
  ('purchasing.order', 'purchasing', 'أوامر الشراء', 'Purchase orders', 'purchasing', false, null, 420),
  ('purchasing.bill', 'purchasing', 'فواتير الموردين وإشعاراتهم', 'Supplier bills and notes', 'purchasing', false, null, 430),
  ('purchasing.pay', 'purchasing', 'دفعات الموردين', 'Supplier payments', 'purchasing', false, null, 440),
  ('purchasing.return', 'purchasing', 'المرتجع للمورد', 'Returns to suppliers', 'purchasing', false, null, 450),
  ('transfers.create', 'transfers', 'إنشاء التحويل', 'Create transfers', 'transfers', false, null, 460),
  ('transfers.ship', 'transfers', 'شحن التحويل', 'Ship transfers', 'transfers', false, null, 470),
  ('transfers.receive', 'transfers', 'استلام التحويل', 'Receive transfers', 'transfers', false, null, 480),
  ('reports.view', 'reports', 'تقارير المبيعات والورديات. الربح يحتاج `cost.view` أيضًا', 'Sales and shift reports. Profit also needs cost.view', 'reports', false, null, 490),
  ('reports.vat', 'reports', 'تقرير الضريبة', 'VAT report', 'reports', false, null, 500),
  ('accounting.view', 'accounting', 'القيود والتقارير المالية', 'Journal and financial reports', 'accounting', false, null, 510),
  ('accounting.manage', 'accounting', 'القيود اليدوية، وربط الحسابات، وتاريخ القفل، والتصدير', 'Manual entries, account mapping, lock date and export', 'accounting', false, null, 520),
  ('expenses.manage', 'expenses', 'المصروفات', 'Expenses', 'accounting', false, null, 530),
  ('store.manage', 'store', 'إعدادات المتجر وعرض المنتجات والشحن', 'Store settings, listings and shipping', 'online_store', false, null, 540),
  ('orders.view', 'orders', 'طلبات المتجر', 'Store orders', 'online_store', false, null, 550),
  ('orders.manage', 'orders', 'تجهيز الطلب وشحنه وتسليمه وإلغاؤه', 'Prepare, ship, deliver and cancel orders', 'online_store', false, null, 560),
  ('loyalty.manage', 'loyalty', 'برنامج الولاء وتعديل النقاط يدويًا', 'Loyalty program and manual point adjustments', 'loyalty', false, null, 570),
  ('promotions.manage', 'promotions', 'الكوبونات والعروض', 'Coupons and promotions', 'promotions', false, null, 580),
  ('campaigns.manage', 'campaigns', 'الحملات وإرسالها', 'Campaigns and sending them', 'campaigns', false, null, 590),
  ('messages.send', 'messages', 'إرسال الإيصال والتحديثات بواتساب', 'Send receipts and updates over WhatsApp', 'messages', false, null, 600);

-- The keys a command checks with an approval (contracts 1.6, 2.3): ◐ and ✓≤.
update app.permissions
   set approvable = true
 where key in ('inventory.receive', 'pos.discount', 'pos.price_override', 'shift.cash_move', 'returns.create', 'trade_in.accept');
alter table app.permissions
  add constraint permissions_limit_approvable check (limit_unit is null or approvable),
  add constraint permissions_owner_only_not_approvable check (not (owner_only and approvable));

-- The built-in roles. Every shop gets its own rows (create_shop), copied from
-- here; they are read-only (system_role_readonly) and custom roles are copied
-- from them. The owner has every permission and so no rows.
create table private.system_roles (
  key text primary key check (key in ('owner', 'manager', 'cashier', 'technician', 'accountant')),
  name_ar text not null,
  name_en text not null,
  sort int not null
);
alter table private.system_roles enable row level security;

insert into private.system_roles (key, name_ar, name_en, sort) values
  ('owner', 'المالك', 'Owner', 0),
  ('manager', 'مدير', 'Manager', 10),
  ('cashier', 'كاشير', 'Cashier', 20),
  ('technician', 'فني', 'Technician', 30),
  ('accountant', 'محاسب', 'Accountant', 40);

create table private.system_role_grants (
  role_key text not null references private.system_roles (key),
  perm_key text not null references app.permissions (key),
  mode text not null check (mode in ('allow', 'approval')),
  limit_value bigint check (limit_value >= 0),
  primary key (role_key, perm_key),
  check (role_key <> 'owner')
);
alter table private.system_role_grants enable row level security;

insert into private.system_role_grants (role_key, perm_key, mode, limit_value) values
  ('manager', 'shop.settings', 'allow', null),
  ('manager', 'audit.view', 'allow', null),
  ('accountant', 'audit.view', 'allow', null),
  ('accountant', 'data.export', 'allow', null),
  ('manager', 'catalog.view', 'allow', null),
  ('cashier', 'catalog.view', 'allow', null),
  ('technician', 'catalog.view', 'allow', null),
  ('accountant', 'catalog.view', 'allow', null),
  ('manager', 'catalog.manage', 'allow', null),
  ('manager', 'inventory.view', 'allow', null),
  ('cashier', 'inventory.view', 'allow', null),
  ('technician', 'inventory.view', 'allow', null),
  ('accountant', 'inventory.view', 'allow', null),
  ('manager', 'inventory.receive', 'allow', null),
  ('cashier', 'inventory.receive', 'approval', null),
  ('manager', 'inventory.adjust', 'allow', null),
  ('manager', 'stocktake.count', 'allow', null),
  ('cashier', 'stocktake.count', 'allow', null),
  ('manager', 'stocktake.apply', 'allow', null),
  ('manager', 'cost.view', 'allow', null),
  ('accountant', 'cost.view', 'allow', null),
  ('manager', 'import.run', 'allow', null),
  ('manager', 'pos.sell', 'allow', null),
  ('cashier', 'pos.sell', 'allow', null),
  ('manager', 'pos.discount', 'allow', null),
  ('cashier', 'pos.discount', 'allow', 500),
  ('manager', 'pos.price_override', 'allow', null),
  ('cashier', 'pos.price_override', 'approval', null),
  ('manager', 'shift.open', 'allow', null),
  ('cashier', 'shift.open', 'allow', null),
  ('manager', 'shift.cash_move', 'allow', null),
  ('cashier', 'shift.cash_move', 'allow', 50000),
  ('manager', 'shift.close', 'allow', null),
  ('cashier', 'shift.close', 'allow', null),
  ('manager', 'shift.review', 'allow', null),
  ('manager', 'sales.view_all', 'allow', null),
  ('accountant', 'sales.view_all', 'allow', null),
  ('manager', 'invoices.adjust', 'allow', null),
  ('manager', 'returns.create', 'allow', null),
  ('cashier', 'returns.create', 'approval', null),
  ('manager', 'customers.view', 'allow', null),
  ('cashier', 'customers.view', 'allow', null),
  ('technician', 'customers.view', 'allow', null),
  ('accountant', 'customers.view', 'allow', null),
  ('manager', 'customers.manage', 'allow', null),
  ('cashier', 'customers.manage', 'allow', null),
  ('technician', 'customers.manage', 'allow', null),
  ('manager', 'customers.privacy', 'allow', null),
  ('manager', 'trade_in.create', 'allow', null),
  ('cashier', 'trade_in.create', 'allow', null),
  ('technician', 'trade_in.create', 'allow', null),
  ('manager', 'trade_in.accept', 'allow', null),
  ('cashier', 'trade_in.accept', 'allow', 100000),
  ('manager', 'trade_in.prices', 'allow', null),
  ('manager', 'repairs.view', 'allow', null),
  ('cashier', 'repairs.view', 'allow', null),
  ('technician', 'repairs.view', 'allow', null),
  ('manager', 'repairs.intake', 'allow', null),
  ('cashier', 'repairs.intake', 'allow', null),
  ('technician', 'repairs.intake', 'allow', null),
  ('manager', 'repairs.diagnose', 'allow', null),
  ('technician', 'repairs.diagnose', 'allow', null),
  ('manager', 'repairs.work', 'allow', null),
  ('technician', 'repairs.work', 'allow', null),
  ('manager', 'repairs.qc', 'allow', null),
  ('technician', 'repairs.qc', 'allow', null),
  ('manager', 'repairs.deliver', 'allow', null),
  ('cashier', 'repairs.deliver', 'allow', null),
  ('manager', 'repairs.manage', 'allow', null),
  ('manager', 'suppliers.view', 'allow', null),
  ('accountant', 'suppliers.view', 'allow', null),
  ('manager', 'suppliers.manage', 'allow', null),
  ('manager', 'purchasing.order', 'allow', null),
  ('manager', 'purchasing.bill', 'allow', null),
  ('accountant', 'purchasing.bill', 'allow', null),
  ('manager', 'purchasing.pay', 'allow', null),
  ('accountant', 'purchasing.pay', 'allow', null),
  ('manager', 'purchasing.return', 'allow', null),
  ('manager', 'transfers.create', 'allow', null),
  ('manager', 'transfers.ship', 'allow', null),
  ('cashier', 'transfers.ship', 'allow', null),
  ('manager', 'transfers.receive', 'allow', null),
  ('cashier', 'transfers.receive', 'allow', null),
  ('manager', 'reports.view', 'allow', null),
  ('accountant', 'reports.view', 'allow', null),
  ('manager', 'reports.vat', 'allow', null),
  ('accountant', 'reports.vat', 'allow', null),
  ('accountant', 'accounting.view', 'allow', null),
  ('accountant', 'accounting.manage', 'allow', null),
  ('manager', 'expenses.manage', 'allow', null),
  ('accountant', 'expenses.manage', 'allow', null),
  ('manager', 'store.manage', 'allow', null),
  ('manager', 'orders.view', 'allow', null),
  ('cashier', 'orders.view', 'allow', null),
  ('manager', 'orders.manage', 'allow', null),
  ('cashier', 'orders.manage', 'allow', null),
  ('manager', 'loyalty.manage', 'allow', null),
  ('manager', 'promotions.manage', 'allow', null),
  ('manager', 'campaigns.manage', 'allow', null),
  ('manager', 'messages.send', 'allow', null),
  ('cashier', 'messages.send', 'allow', null),
  ('technician', 'messages.send', 'allow', null);

-- No owner-only permission in a built-in role, limits only where they count,
-- and approval only on the keys that take one.
do $$
begin
  if exists (
    select 1 from private.system_role_grants g join app.permissions p on p.key = g.perm_key
     where p.owner_only
        or (g.limit_value is not null and p.limit_unit is null)
        or (g.mode = 'approval' and not p.approvable)
  ) then
    raise exception 'system role grants contradict the permission catalog';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 2.4 Errors: message and hint in Arabic (from the contract) and English.
-- source 'port' keys are made by the client port, 'service' by server services.
-- ---------------------------------------------------------------------------
insert into private.error_catalog (key, message_ar, hint_ar, message_en, hint_en, source) values
  ('not_authenticated', 'انتهت جلستك.', 'سجّل الدخول من جديد.', 'Your session has ended.', 'Sign in again.', 'db'),
  ('shop_not_member', 'لست عضوًا في هذا المحل.', 'اختر محلًا من محلاتك، أو اطلب دعوة من المالك.', 'You are not a member of this shop.', 'Pick one of your shops, or ask the owner for an invite.', 'db'),
  ('member_inactive', 'حسابك في هذا المحل موقوف.', 'تواصل مع مالك المحل.', 'Your account in this shop is suspended.', 'Contact the shop owner.', 'db'),
  ('branch_not_allowed', 'ليس لك وصول إلى هذا الفرع.', 'اختر فرعًا من فروعك، أو اطلب من المالك إضافته لك.', 'You have no access to this branch.', 'Pick one of your branches, or ask the owner to add it for you.', 'db'),
  ('branch_inactive', 'هذا الفرع موقوف.', 'فعّله من الإعدادات، أو اختر فرعًا آخر.', 'This branch is deactivated.', 'Reactivate it in settings, or pick another branch.', 'db'),
  ('permission_denied', 'لا تملك صلاحية «{perm}».', 'اطلب الصلاحية من المالك، أو اطلب من مدير تنفيذ الإجراء.', 'You do not have the "{perm}" permission.', 'Ask the owner for it, or ask a manager to do this.', 'db'),
  ('approval_required', 'هذا الإجراء يحتاج موافقة مدير.', 'اطلب من المدير إدخال رمزه على هذا الجهاز.', 'This action needs a manager approval.', 'Ask the manager to enter their PIN on this device.', 'db'),
  ('approval_invalid', 'رمز الموافقة غير صحيح.', 'تأكد من الرمز وأعد المحاولة.', 'The approval PIN is wrong.', 'Check the PIN and try again.', 'db'),
  ('approval_locked', 'رمز هذا المدير مقفل مؤقتًا.', 'انتظر 15 دقيقة، أو اطلب موافقة مدير آخر.', 'This manager''s PIN is temporarily locked.', 'Wait 15 minutes, or ask another manager.', 'db'),
  ('approver_not_permitted', 'هذا العضو لا يملك الموافقة على هذا الإجراء.', 'اختر مديرًا يملك الصلاحية.', 'This member cannot approve this action.', 'Pick a manager who has the permission.', 'db'),
  ('feature_not_entitled', 'هذه الميزة غير مفعّلة في محلك.', 'للمالك: فعّلها من «الإضافات». الموظف يرى الرسالة بلا أسعار.', 'This feature is not enabled in your shop.', 'Owner: enable it from Add-ons. Staff see this message without prices.', 'db'),
  ('subscription_read_only', 'المحل في وضع القراءة لأن الاشتراك متوقف.', 'يستطيع المالك الدفع من «الاشتراك»، فيعود كل شيء فورًا.', 'The shop is read-only because the subscription has stopped.', 'The owner can pay from Subscription, and everything comes back at once.', 'db'),
  ('quota_exceeded', 'وصلت إلى حد {quota} في اشتراكك.', 'زد الكمية من «الإضافات»، أو أوقف ما لا تحتاجه.', 'You reached the {quota} limit of your subscription.', 'Increase the quantity from Add-ons, or stop what you do not need.', 'db'),
  ('validation_failed', 'قيمة «{field}» غير صحيحة.', 'صحّح الحقل المشار إليه وأعد المحاولة.', 'The value of "{field}" is not valid.', 'Correct the highlighted field and try again.', 'db'),
  ('not_found', 'لم نجد {entity}.', 'ربما لا يتبع هذا المحل أو أُزيل. حدّث الصفحة.', 'We could not find {entity}.', 'It may belong to another shop or have been removed. Refresh the page.', 'db'),
  ('state_conflict', 'لا يمكن «{action}» و{entity} في حالة «{state}».', 'حدّث الصفحة لترى الحالة الأخيرة.', 'Cannot "{action}" while {entity} is "{state}".', 'Refresh the page to see the latest state.', 'db'),
  ('version_conflict', 'عدّل شخص آخر هذا السجل قبلك.', 'حدّث الصفحة وأعد التعديل.', 'Someone else changed this record before you.', 'Refresh the page and make your change again.', 'db'),
  ('idempotency_key_required', 'تعذّر إرسال الطلب بأمان.', 'أعد المحاولة، وإن تكرر فحدّث الصفحة.', 'The request could not be sent safely.', 'Try again; if it repeats, refresh the page.', 'db'),
  ('idempotency_conflict', 'أُرسل هذا الطلب من قبل ببيانات مختلفة.', 'ابدأ الإجراء من جديد.', 'This request was already sent with different data.', 'Start the action again.', 'db'),
  ('amount_out_of_range', 'المبلغ خارج الحد المسموح.', 'تأكد من المبلغ. الحد 100,000 ر.س للوحدة.', 'The amount is outside the allowed range.', 'Check the amount. The limit is SAR 100,000 per item.', 'db'),
  ('rate_limited', 'محاولات كثيرة في وقت قصير.', 'انتظر دقيقة ثم أعد المحاولة.', 'Too many attempts in a short time.', 'Wait a minute, then try again.', 'db'),
  ('retry_conflict', 'تزامن الطلب مع عملية أخرى.', 'أعد المحاولة، ولن تتكرر العملية.', 'The request collided with another operation.', 'Try again; it will not run twice.', 'port'),
  ('timeout', 'تأخر الخادم في الرد.', 'إعادة الإرسال آمنة، ولن تتكرر العملية.', 'The server took too long to answer.', 'Sending again is safe; it will not run twice.', 'port'),
  ('network_unavailable', 'لا اتصال بالإنترنت.', 'سنعيد الإرسال تلقائيًا عند عودة الاتصال.', 'No internet connection.', 'We will send it again automatically when the connection is back.', 'port'),
  ('internal_error', 'حدث خطأ غير متوقع.', 'أعد المحاولة، وإن تكرر فتواصل مع الدعم برقم الخطأ.', 'Something unexpected went wrong.', 'Try again; if it repeats, contact support with the error number.', 'port'),
  ('vat_number_invalid', 'الرقم الضريبي غير صحيح.', '15 رقمًا، يبدأ بـ3 وينتهي بـ3.', 'The VAT number is not valid.', '15 digits, starting and ending with 3.', 'db'),
  ('cr_number_invalid', 'رقم السجل التجاري غير صحيح.', '10 أرقام.', 'The commercial registration number is not valid.', '10 digits.', 'db'),
  ('national_address_invalid', 'العنوان الوطني غير مكتمل.', 'أدخل رقم المبنى والرمز البريدي والرقم الإضافي كما في «سبل».', 'The national address is incomplete.', 'Enter the building number, postal code and additional number as in Subul.', 'db'),
  ('phone_invalid', 'رقم الجوال غير صحيح.', 'أدخله بصيغة 05XXXXXXXX.', 'The mobile number is not valid.', 'Enter it as 05XXXXXXXX.', 'db'),
  ('shop_profile_incomplete', 'بيانات المحل ناقصة: {missing}.', 'أكملها من «الإعدادات ← المحل».', 'Shop details are missing: {missing}.', 'Complete them in Settings, Shop.', 'db'),
  ('invite_invalid', 'الدعوة منتهية أو مستخدمة.', 'اطلب دعوة جديدة من المالك.', 'The invite has expired or was already used.', 'Ask the owner for a new invite.', 'db'),
  ('member_exists', 'هذا الشخص عضو في المحل.', 'عدّل دوره بدل دعوته.', 'This person is already a member of the shop.', 'Change their role instead of inviting them.', 'db'),
  ('owner_protected', 'لا يُعدَّل المالك ولا يُوقف.', null, 'The owner cannot be changed or suspended.', null, 'db'),
  ('role_name_taken', 'يوجد دور بهذا الاسم.', 'اختر اسمًا آخر.', 'A role with this name exists.', 'Pick another name.', 'db'),
  ('role_in_use', 'الأعضاء المسند إليهم هذا الدور: {count}.', 'انقلهم إلى دور آخر أولًا.', 'Members with this role: {count}.', 'Move them to another role first.', 'db'),
  ('role_permission_forbidden', '«{perm}» للمالك وحده.', 'أزلها من الدور.', '"{perm}" belongs to the owner only.', 'Remove it from the role.', 'db'),
  ('system_role_readonly', 'الأدوار الأساسية لا تُعدَّل.', 'انسخ الدور إلى دور مخصص وعدّله.', 'Built-in roles cannot be changed.', 'Copy the role into a custom role and edit that.', 'db'),
  ('pin_invalid', 'رمز الموافقة من 4 إلى 8 أرقام.', 'اختر رمزًا آخر.', 'The approval PIN must be 4 to 8 digits.', 'Choose another PIN.', 'db'),
  ('branch_code_taken', 'رمز الفرع مستخدم.', 'اختر رمزًا آخر.', 'The branch code is in use.', 'Pick another code.', 'db'),
  ('branch_has_open_shift', 'في الفرع وردية مفتوحة.', 'أقفل الورديات أولًا.', 'The branch has an open shift.', 'Close the shifts first.', 'db'),
  ('branch_has_stock', 'في الفرع مخزون أو مستندات مفتوحة.', 'حوّل المخزون وأنهِ المستندات أولًا.', 'The branch has stock or open documents.', 'Transfer the stock and finish the documents first.', 'db'),
  ('imei_invalid', 'رقم IMEI غير صحيح.', '15 رقمًا. امسحه من العلبة، أو اطلب ‎*#06#‎ على الجهاز.', 'The IMEI is not valid.', '15 digits. Scan it from the box, or dial *#06# on the device.', 'db'),
  ('imei_duplicate', 'الـIMEI {imei} مسجل لجهاز آخر في محلك.', 'افتح سيرة الجهاز للتحقق، ولا تكرر الاستلام.', 'IMEI {imei} is registered to another device in your shop.', 'Open the device history to check, and do not receive it twice.', 'db'),
  ('imei_required', 'هذا النوع يحتاج IMEI لكل جهاز.', 'امسح الـIMEI، والثاني إن كان الجهاز بشريحتين.', 'This variant needs an IMEI for every device.', 'Scan the IMEI, and the second one for dual-SIM devices.', 'db'),
  ('imei_not_found', 'لا يوجد جهاز بهذا الـIMEI في المحل.', 'تأكد من الرقم، أو استلم الجهاز أولًا.', 'No device with this IMEI in the shop.', 'Check the number, or receive the device first.', 'db'),
  ('unit_not_available', 'الجهاز غير متاح، وحالته «{status}».', 'افتح سيرته لترى أين هو.', 'The device is not available; its status is "{status}".', 'Open its history to see where it is.', 'db'),
  ('unit_wrong_branch', 'الجهاز في فرع {branch}.', 'حوّله إلى هذا الفرع أولًا.', 'The device is in branch {branch}.', 'Transfer it to this branch first.', 'db'),
  ('insufficient_stock', 'المتاح {available} فقط.', 'عدّل الكمية أو استلم مخزونًا.', 'Only {available} available.', 'Change the quantity or receive stock.', 'db'),
  ('sku_taken', 'الرمز أو الباركود مستخدم لصنف آخر.', 'اختر رمزًا آخر، أو افتح الصنف الموجود.', 'The SKU or barcode is used by another item.', 'Pick another code, or open the existing item.', 'db'),
  ('tracking_locked', 'طريقة التتبع لا تتغير بعد وجود حركات.', 'أنشئ صنفًا جديدًا بالطريقة المطلوبة.', 'The tracking method cannot change once there are movements.', 'Create a new item with the method you need.', 'db'),
  ('catalog_item_in_use', 'عليه مخزون أو مستندات مفتوحة.', 'صفّر مخزونه وأنهِ مستنداته قبل أرشفته.', 'It has stock or open documents.', 'Clear its stock and finish its documents before archiving it.', 'db'),
  ('adjustment_reason_required', 'اختر سبب التسوية.', null, 'Choose a reason for the adjustment.', null, 'db'),
  ('evidence_required', 'الفقد والسرقة يحتاجان مرفقًا.', 'أرفق محضرًا أو صورة تثبت السبب.', 'Loss and theft need an attachment.', 'Attach a report or a photo that supports the reason.', 'db'),
  ('stocktake_in_progress', 'يوجد جرد مفتوح لهذا النطاق.', 'أكمله أو ألغه أولًا.', 'A stocktake is open for this scope.', 'Finish or cancel it first.', 'db'),
  ('import_rows_invalid', 'الصفوف غير الصحيحة: {count}، ولم يُحفظ شيء.', 'صحّح الصفوف المذكورة وأعد الرفع.', 'Invalid rows: {count}. Nothing was saved.', 'Fix the listed rows and upload again.', 'db'),
  ('id_image_forbidden', 'لا تُحفظ صورة الهوية.', 'سجّل نوع الهوية ورقمها فقط.', 'ID images are not stored.', 'Record the ID type and number only.', 'db'),
  ('shift_required', 'لا وردية مفتوحة على هذا الدرج.', 'افتح وردية أولًا.', 'No open shift on this drawer.', 'Open a shift first.', 'db'),
  ('shift_already_open', 'على هذا الدرج وردية مفتوحة.', 'تابع الوردية المفتوحة أو أقفلها.', 'This drawer already has an open shift.', 'Continue the open shift or close it.', 'db'),
  ('shift_closed', 'الوردية مقفلة، ولا تُفتح من جديد.', 'صحّح بمستند يشير إليها.', 'The shift is closed and cannot be reopened.', 'Correct it with a document that refers to it.', 'db'),
  ('shift_counted', 'عُدَّت الوردية، فلا حركة عليها.', 'أقفلها وافتح وردية جديدة.', 'The shift was counted, so it takes no more movements.', 'Close it and open a new shift.', 'db'),
  ('variance_requires_review', 'يقفل المدير هذه الوردية بعد مراجعة عدّها.', 'اطلب من المدير مراجعته أو إعادة العدّ.', 'The manager closes this shift after reviewing its count.', 'Ask the manager to review it or recount.', 'db'),
  ('register_in_use', 'الدرج مستخدم في وردية أخرى.', 'اختر درجًا آخر.', 'The drawer is used by another shift.', 'Pick another drawer.', 'db'),
  ('cart_empty', 'السلة فارغة.', 'أضف صنفًا بالمسح أو البحث.', 'The cart is empty.', 'Add an item by scanning or searching.', 'db'),
  ('price_changed', 'تغيّر الإجمالي من {expected} إلى {actual}.', 'راجع الإجمالي الجديد ثم أكمل.', 'The total changed from {expected} to {actual}.', 'Review the new total, then continue.', 'db'),
  ('discount_invalid', 'الخصم أكبر من قيمة السطر أو غير صالح.', 'أدخل خصمًا أصغر.', 'The discount is larger than the line value or not valid.', 'Enter a smaller discount.', 'db'),
  ('payments_mismatch', 'المتبقي {remaining}.', 'عدّل الدفعات حتى يصير المتبقي صفرًا.', '{remaining} remaining.', 'Adjust the payments until nothing remains.', 'db'),
  ('tender_not_allowed', 'الدفع بـ{tender} غير متاح هنا.', 'اختر طريقة أخرى.', 'Paying by {tender} is not available here.', 'Choose another method.', 'db'),
  ('payment_surcharge_forbidden', 'لا يُربط سعر أو رسم أو عرض بطريقة الدفع.', 'احذف الشرط. السعر واحد لكل الطرق.', 'A price, fee or offer cannot depend on the payment method.', 'Remove the condition. The price is the same for every method.', 'db'),
  ('cash_exceeds_drawer', 'النقد في الدرج لا يكفي لهذا المبلغ.', 'قلّل المبلغ أو ادفعه بطريقة أخرى، أو ورّد نقدًا للدرج.', 'The drawer does not hold enough cash for this amount.', 'Lower the amount or pay it another way, or pay cash into the drawer.', 'db'),
  ('customer_required', 'هذا الإجراء يحتاج عميلًا مرتبطًا.', 'ابحث عن العميل برقم جواله أو أضفه.', 'This action needs a linked customer.', 'Find the customer by mobile number or add them.', 'db'),
  ('buyer_details_required', 'الفاتورة القياسية تحتاج بيانات المنشأة المشترية.', 'أدخل الرقم الضريبي أو السجل، والعنوان الوطني.', 'A standard invoice needs the buying business details.', 'Enter the VAT or CR number and the national address.', 'db'),
  ('document_immutable', 'المستند المُصدَر لا يُعدَّل.', 'للتصحيح أصدر إشعارًا دائنًا أو مدينًا.', 'An issued document cannot be changed.', 'Issue a credit or debit note to correct it.', 'db'),
  ('credit_exceeds_original', 'يبقى للإشعار {remaining} فقط من الفاتورة.', 'خفّض المبلغ.', 'Only {remaining} of the invoice is left for notes.', 'Lower the amount.', 'db'),
  ('reason_required', 'اذكر السبب.', null, 'State the reason.', null, 'db'),
  ('issuing_unit_not_ready', 'الفرع غير مربوط بمنصة «فاتورة» بعد.', 'أكمل الربط من «الإعدادات ← الفوترة الإلكترونية».', 'The branch is not connected to Fatoora yet.', 'Finish the connection in Settings, E-invoicing.', 'db'),
  ('return_window_expired', 'انتهت مدة إرجاع هذه الفاتورة، ومدتها بالأيام: {window}.', 'يستطيع المدير الإرجاع بموافقته.', 'The return period for this invoice has ended. Days allowed: {window}.', 'A manager can accept the return with their approval.', 'db'),
  ('return_qty_exceeds', 'يبقى للإرجاع {returnable} فقط في هذا السطر.', 'عدّل الكمية.', 'Only {returnable} can be returned on this line.', 'Change the quantity.', 'db'),
  ('imei_mismatch', 'الـIMEI المُعاد لا يطابق الجهاز المبيع.', 'امسح الجهاز نفسه الذي في الفاتورة.', 'The returned IMEI does not match the device sold.', 'Scan the same device that is on the invoice.', 'db'),
  ('customer_phone_taken', 'يوجد عميل بهذا الجوال.', 'افتح العميل الموجود.', 'A customer with this mobile number exists.', 'Open the existing customer.', 'db'),
  ('customer_has_balance', 'للعميل رصيد أو مستندات مفتوحة.', 'سوِّ رصيده وأغلق مستنداته أولًا.', 'The customer has a balance or open documents.', 'Settle the balance and close the documents first.', 'db'),
  ('consent_missing', 'العميل لم يوافق على رسائل {purpose} عبر {channel}.', 'اطلب موافقته وسجّلها أولًا.', 'The customer did not agree to {purpose} messages over {channel}.', 'Ask for consent and record it first.', 'db'),
  ('store_credit_insufficient', 'رصيد العميل {balance}.', 'ادفع الباقي بطريقة أخرى.', 'The customer''s credit is {balance}.', 'Pay the rest another way.', 'db'),
  ('seller_id_required', 'شراء المستعمل يحتاج نوع هوية البائع ورقمها.', 'أدخلهما. لا تُحفظ صورة الهوية.', 'A trade-in needs the seller''s ID type and number.', 'Enter them. ID images are not stored.', 'db'),
  ('ownership_declaration_required', 'يجب أن يقرّ البائع بملكية الجهاز.', 'اطلب منه الإقرار.', 'The seller must declare they own the device.', 'Ask them to declare it.', 'db'),
  ('device_lock_active', 'الجهاز مقفل بحساب أو مبلّغ عنه.', 'لا يُشترى قبل أن يزيل البائع القفل أمامك.', 'The device is locked to an account or reported.', 'Do not buy it until the seller removes the lock in front of you.', 'db'),
  ('repair_approval_required', 'لا يبدأ الإصلاح قبل موافقة العميل على آخر تقدير.', 'أرسل التقدير للعميل أو سجّل موافقته.', 'Repair cannot start before the customer approves the latest estimate.', 'Send the estimate to the customer or record their approval.', 'db'),
  ('estimate_required', 'لا تقدير لهذه التذكرة.', 'أدخل التشخيص والتقدير أولًا.', 'This ticket has no estimate.', 'Enter the diagnosis and estimate first.', 'db'),
  ('qc_required', 'الجهاز لم يجتز فحص الجودة.', 'أكمل الفحص قبل «جاهز».', 'The device has not passed quality control.', 'Finish the check before marking it ready.', 'db'),
  ('technician_not_assigned', 'التذكرة ليست مسندة إليك.', 'اطلب من المدير إسنادها.', 'The ticket is not assigned to you.', 'Ask the manager to assign it.', 'db'),
  ('deposit_exceeds_estimate', 'العربون أكبر من التقدير.', 'خفّض العربون.', 'The deposit is larger than the estimate.', 'Lower the deposit.', 'db'),
  ('repair_link_invalid', 'الرابط منتهٍ أو غير صحيح.', 'اطلب من المحل رابطًا جديدًا.', 'The link has expired or is not valid.', 'Ask the shop for a new link.', 'db'),
  ('warranty_expired', 'انتهى ضمان هذا الجهاز في {date}.', 'افتح تذكرة عادية بتقدير.', 'This device''s warranty ended on {date}.', 'Open a regular ticket with an estimate.', 'db'),
  ('receive_exceeds_ordered', 'المستلم أكبر من المطلوب في السطر {line}.', 'استلم الزيادة بموافقة المدير، أو دون أمر شراء.', 'The received quantity exceeds the ordered quantity on line {line}.', 'Receive the extra with manager approval, or without a purchase order.', 'db'),
  ('bill_exceeds_received', 'الفاتورة أكبر من المستلم غير المفوتر.', 'طابق الفاتورة مع الاستلام.', 'The bill exceeds the received, unbilled goods.', 'Match the bill to the receipts.', 'db'),
  ('payment_exceeds_balance', 'المستحق للمورد {balance}.', 'خفّض الدفعة.', 'The supplier is owed {balance}.', 'Lower the payment.', 'db'),
  ('supplier_has_balance', 'للمورد رصيد أو أوامر مفتوحة.', 'سوِّ رصيده وأنهِ أوامره أولًا.', 'The supplier has a balance or open orders.', 'Settle the balance and finish the orders first.', 'db'),
  ('supplier_bill_duplicate', 'مستند المورد رقم {number} مسجل من قبل.', 'افتح المستند الموجود، ولا تسجله مرتين.', 'Supplier document {number} is already recorded.', 'Open the existing document; do not record it twice.', 'db'),
  ('transfer_same_branch', 'المصدر والوجهة فرع واحد.', 'اختر فرعًا آخر.', 'The source and destination are the same branch.', 'Pick another branch.', 'db'),
  ('transfer_unit_unexpected', 'هذا الجهاز ليس في التحويل.', 'امسح أجهزة التحويل فقط.', 'This device is not in the transfer.', 'Scan the transfer devices only.', 'db'),
  ('addon_already_active', 'الإضافة مفعّلة.', null, 'The add-on is already active.', null, 'db'),
  ('addon_quantity_below_usage', 'الفروع العاملة: {used}، ولا تكفيها هذه الكمية.', 'أوقف فرعًا أولًا.', 'Active branches: {used}. This quantity does not cover them.', 'Deactivate a branch first.', 'db'),
  ('trial_already_used', 'استُخدمت تجربة هذه الإضافة.', 'أضفها بالاشتراك.', 'The trial of this add-on was already used.', 'Add it with a subscription.', 'db'),
  ('payment_method_required', 'لا توجد بطاقة محفوظة.', 'أضف بطاقة من «الاشتراك».', 'No saved card.', 'Add a card from Subscription.', 'db'),
  ('subscription_not_active', 'الفرع الإضافي يحتاج اشتراكًا مدفوعًا.', 'اشترك في الباقة من «الاشتراك»، ثم أضف الفرع.', 'An extra branch needs a paid subscription.', 'Subscribe to the plan from Subscription, then add the branch.', 'db'),
  ('billing_event_invalid', 'حدث الفوترة غير صالح.', null, 'The billing event is not valid.', null, 'service'),
  ('billing_event_early', 'وصل حدث الفوترة قبل الحدث الذي يسبقه.', 'أعد إرساله بعد وصول الدفع.', 'The billing event arrived before the event it follows.', 'Send it again after the payment arrives.', 'service'),
  ('store_not_available', 'المتجر غير متاح الآن.', null, 'The store is not available right now.', null, 'db'),
  ('store_profile_incomplete', 'بيانات الإفصاح ناقصة لنشر المتجر: {missing}.', 'أكمل الاسم النظامي والسجل والعنوان وشهادة الضريبة.', 'Disclosure details are missing to publish the store: {missing}.', 'Complete the legal name, CR, address and VAT certificate.', 'db'),
  ('slug_taken', 'رابط المتجر مستخدم.', 'اختر رابطًا آخر.', 'The store link is in use.', 'Pick another link.', 'db'),
  ('store_item_unavailable', '«{item}» نفد أو لم يعد معروضًا.', 'احذفه من السلة.', '"{item}" sold out or is no longer listed.', 'Remove it from the cart.', 'db'),
  ('checkout_expired', 'انتهت مهلة الدفع وأُلغي الحجز.', 'ابدأ الطلب من جديد.', 'The payment window expired and the hold was released.', 'Start the order again.', 'db'),
  ('order_not_cancellable', 'لا يمكن إلغاء الطلب في حالته الآن.', 'تواصل مع المحل.', 'The order cannot be canceled in its current state.', 'Contact the shop.', 'db'),
  ('tracking_not_found', 'لم نجد طلبًا بهذه البيانات.', 'تأكد من رقم الطلب والجوال.', 'We found no order with these details.', 'Check the order number and the mobile number.', 'db'),
  ('coupon_invalid', 'الكوبون غير صالح: {reason}.', 'تأكد من الرمز وشروطه.', 'The coupon is not valid: {reason}.', 'Check the code and its conditions.', 'db'),
  ('code_taken', 'رمز الكوبون مستخدم.', 'اختر رمزًا آخر.', 'The coupon code is in use.', 'Pick another code.', 'db'),
  ('points_insufficient', 'نقاط العميل {balance}.', 'استبدل نقاطًا أقل.', 'The customer''s points: {balance}.', 'Redeem fewer points.', 'db'),
  ('quiet_hours', 'لا تُرسل الرسائل الترويجية من 22:00 إلى 09:00.', 'جدولها في وقت مسموح.', 'Promotional messages are not sent from 22:00 to 09:00.', 'Schedule it for an allowed time.', 'db'),
  ('campaign_no_recipients', 'لا مستلمين موافقين في هذا الجمهور.', 'وسّع الجمهور أو اجمع الموافقات.', 'No consenting recipients in this audience.', 'Widen the audience or collect consents.', 'db'),
  ('message_credits_insufficient', 'رصيد الرسائل {balance} لا يكفي.', 'اشترِ رصيدًا من «الإضافات».', 'The message balance, {balance}, is not enough.', 'Buy credits from Add-ons.', 'db'),
  ('period_locked', 'الفترة حتى {lock_date} مقفلة.', 'اختر تاريخًا بعدها.', 'The period up to {lock_date} is locked.', 'Pick a date after it.', 'db'),
  ('journal_unbalanced', 'المدين {debit} لا يساوي الدائن {credit}.', 'وازن القيد.', 'Debit {debit} does not equal credit {credit}.', 'Balance the entry.', 'db'),
  ('account_code_taken', 'رمز الحساب {code} مستخدم.', 'اختر رمزًا آخر.', 'Account code {code} is in use.', 'Pick another code.', 'db');

-- ---------------------------------------------------------------------------
-- Row level security: the catalogs are public to every signed-in user.
-- ---------------------------------------------------------------------------
alter table app.features enable row level security;
alter table app.addons enable row level security;
alter table app.addon_features enable row level security;
alter table app.permissions enable row level security;

create policy catalog_read on app.features for select to authenticated using (true);
create policy catalog_read on app.addons for select to authenticated using (true);
create policy catalog_read on app.addon_features for select to authenticated using (true);
create policy catalog_read on app.permissions for select to authenticated using (true);

grant select on app.features, app.addons, app.addon_features, app.permissions to authenticated;
