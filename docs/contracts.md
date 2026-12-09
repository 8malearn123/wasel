# عقود PIXA v2

> **الحالة:** مسودة أولى، 2026-12-06. أسئلتها المفتوحة حُسمت في القسم 5، وتُحدَّث مع بناء كل وحدة.
>
> **المرجع:** [`PLAN.md`](PLAN.md) (القرارات، و«الباقة الواحدة والإضافات»، والأقسام 3.2 و3.3 و3.4 و3.6، وجدول المرحلة 4، والمرحلة 6)، و[`pricing.md`](pricing.md)، و[`decisions.md`](decisions.md)، والبحث في [`research/`](research/).
>
> **القاعدة: العقد قبل الشاشة.** لا شاشة تستدعي نقطة غير موثقة هنا، ولا دالة في مخطط `api` بلا قسم هنا. فحص في CI يطابق الفهرس (القسم 6) مع دوال `api` في القاعدة، ومع كتالوج الأخطاء.

**طريقة القراءة:**
- النص بالعربي. المعرّفات والأنواع والكود بالإنجليزي.
- «**افتراض:**» سطر واحد يذكر ما لم تحسمه الخطة وما اخترته.
- أرقام «الثوابت» هي أرقام القسم 3.6 من الخطة (1 إلى 16).
- `M0` إلى `M10` هي وحدات المرحلة 4.

## المحتويات

1. [الاصطلاحات](#1-الاصطلاحات)
2. [الكتالوجات: الميزات والإضافات والصلاحيات والأدوار والأخطاء](#2-الكتالوجات)
3. [آلات الحالة](#3-آلات-الحالة)
4. [النقاط: الأوامر والاستعلامات لكل وحدة](#4-النقاط)
5. [قرارات الأسئلة المفتوحة](#5-قرارات-الأسئلة-المفتوحة)
6. [الفهرس](#6-الفهرس)

---

## 1. الاصطلاحات

### 1.1 شكل النقطة

كل نقطة مكشوفة دالة واحدة بهذا الشكل:

```sql
api.<name>(p jsonb) returns jsonb
```

**التسمية:** فعل ثم مفعول: `open_shift`، `complete_sale`، `list_units`. يُستثنى `api.billing_apply` باسمه في الخطة، و`api.store_payment_apply` على مثاله.

**البادئات:**
- `get_` و`list_` و`search_` و`check_` و`report_` و`preview_` للاستعلامات.
- `export_` و`reveal_` للقراءة المدققة.
- `public_` لما يستدعيه زائر المتجر أو العميل من رابط.
- `demo_` لأدوات الديمو.
- `zatca_` و`messages_` و`store_payment_apply` و`billing_apply` لخدمات الخادم.

| النوع | التعريف في SQL | من يملك التنفيذ | `idempotency_key` |
|---|---|---|---|
| أمر | `security definer`، `volatile`، `set search_path = ''`، أسماء مؤهلة بالمخطط | `authenticated` | إلزامي |
| استعلام | `security invoker`، `stable`، `set search_path = ''` | `authenticated` | لا يوجد |
| قراءة مدققة (`export_`، `reveal_`) | `security definer`، يفحص الصلاحية بنفسه، ولا يكتب إلا `audit_events` | `authenticated` | لا يوجد، لأن رده بيانات شخصية أو سر لا يُحفظ في `private.idempotency` |
| عام (`public_`) | `security definer`، يعيد أعمدة آمنة محددة بالاسم، بحد للمعدل | `anon` و`authenticated` | إلزامي في أوامره |
| خدمة | `security definer` | `service_role` فقط | رقم الحدث الخارجي (`event_id`) أو رقم المحاولة، لا مفتاح |
| ديمو (`demo_`) | `security definer`، في ملف الديمو `pixa/db/pglite/demo.sql` لا في الهجرات، فلا وجود لها على الخادم | `authenticated` في قاعدة الديمو | إلزامي |

**القراءة المدققة** تعمل في وضع القراءة كالاستعلام، وتُعاد بلا خطر لأنها لا تغيّر شيئًا. كل نداء يكتب سطر تدقيق جديدًا، فيفتحها المحوّل في معاملة كتابة لا `read only`.

**الصلاحيات في القاعدة:**
- `revoke execute on all functions in schema api from public, anon, authenticated`، ثم `grant execute` لكل دالة باسمها. قائمة دوال الزائر محددة بالاسم.
- **افتراض:** الجداول في مخطط `app` غير المكشوف لـPostgREST. لـ`authenticated` صلاحية `select` وحدها، تحكمها قواعد الوصول، ولا صلاحية كتابة لأي دور. الكتابة لا تمر إلا عبر الأوامر.
- الدوال المساعدة في مخطط `private` غير المكشوف.
- **استثناء القراءة للزائر:** الزائر بلا هوية تحكمها قواعد الوصول، فاستعلاماته `security definer` تختار أعمدتها بالاسم، ولا تعيد تكلفة ولا بيانات عميل آخر.

**المعاملة:** كل نداء معاملة واحدة، تُلغى كلها عند أي خطأ. محوّل PGlite يفعل مثل PostgREST: يضبط الدور والـclaims محليًا، ويفتح كل دالة `stable` أو `immutable` في معاملة `read only`. الحكم بتقلّب الدالة لا بنوعها، كما يحكم PostgREST في نداء `POST`.

### 1.2 الغلاف

**المدخلات:**

```ts
type Envelope = {
  idempotency_key?: uuid  // commands: required. UUIDv7 recommended
  shop_id?: uuid          // member endpoints: required. Checked against memberships
  branch_id?: uuid        // branch-scoped endpoints: required. Must be one of the member's branches
  // ...endpoint fields
}
```

- حقول الغلاف الثلاثة مفهومة ضمنًا في كل نقطة، ولا تتكرر في مواصفاتها.
- الحقل غير المعروف يُرفض بـ`validation_failed` (القاعدة `unknown_field`)، حتى لا يمر خطأ إملائي في الواجهة بصمت.
- المعرّف الذي يأتي من المتصفح لا يُصدَّق: كل `shop_id` و`branch_id` وكل معرّف كيان يُتحقق من انتمائه للمحل داخل الأمر (الثابت 13).
- `branch_id` في الاستعلام يحصر النتيجة في فرع من فروع العضو. وبلا `branch_id` تعود مستندات فروعه وحدها، والبحث (الكتالوج، والمخزون، والأجهزة) من كل الفروع (2.3).
- **المنفذ يملأ الغلاف** (`pixa/src/backend/README.md`)، فلا تكتبه الشاشات:
  - `idempotency_key` لكل أمر، مفتاح واحد لكل فعل من المستخدم (1.4).
  - `shop_id` و`branch_id` النشطان لكل نقطة عضو، من `ShopScopeProvider` الذي يضعه الإطار.
  - **نقاط المستخدم نفسه** لا يضيف لها شيئًا: `create_shop`، و`get_session` (تأخذ `shop_id` من الإطار حين يختار محلًا)، و`get_clock`، وأدوات الديمو. والتمييز يُقرأ وقت البناء من الإطار الذي تفتحه الدالة: `begin_command` أو `begin_query` بالنطاق `'user'`، أو `demo_begin`. ويُكتب في `api.generated.ts` بجانب نوع النقطة.

**المخرجات عند النجاح:**

```ts
type Ok<T> = { data: T, meta: { server_time: ts, replayed?: true } }
type Paged<T> = { items: T[], next_cursor: string | null }  // list queries: data is Paged<T>
type Page = { limit?: int /* 1..200, default 50 */, cursor?: string }
```

### 1.3 الأخطاء

**في SQL:**

```sql
raise exception using
  errcode = 'P0001',
  message = 'imei_duplicate',                         -- stable snake_case key
  detail  = jsonb_build_object('imei', v_imei)::text; -- context, JSON object text
```

**عبر PostgREST:** `{ "code": "P0001", "message": "imei_duplicate", "details": "{\"imei\":\"…\"}", "hint": null }`. ومحوّل PGlite يعيد الشكل نفسه.

**في المنفذ:** يتحول الخطأ إلى `PixaError { key, code, details, retryable }`، ورسالته وتلميحه من كتالوج الأخطاء (القسم 2.4) بلغة الواجهة الحالية:
- الكتالوج جدول `private.error_catalog(key, message_ar, hint_ar, message_en, hint_en)` تبذره الترحيلات.
- يُصدَّر وقت البناء إلى `pixa/src/i18n/catalogs/errors.ar.generated.ts` و`errors.en.generated.ts`، وفحص في CI يرفض تصديرًا لا يطابق القاعدة.
- ما بين `{}` يُملأ من `details`: الرقم بأرقام لاتينية وفواصل، والنص معزول الاتجاه (`src/i18n/bidi.ts`)، واسم الكيان (`entity`) مترجم.
- تبديل اللغة يعيد كتابة الرسالة المعروضة، لأن الواجهة تقرؤها من الخطأ نفسه باللغة الحالية.

**قواعد المفاتيح:**
- snake_case، ثابتة إلى الأبد. المفتاح المحذوف لا يُعاد استخدامه لمعنى آخر.
- كل مفتاح يُرفع في SQL موجود في الكتالوج، وفحص في CI يتأكد.
- `details` لا يحمل بيانات شخصية لعميل آخر، ولا تكلفة لمن لا يملك `cost.view`.
- `validation_failed` يحمل `{ field, rule, expected? }`، مثل `{ "field": "lines[2].qty", "rule": "min", "expected": 1 }`.

**أخطاء ليست P0001، وما يفعله المنفذ بها:**

| SQLSTATE | المفتاح في الواجهة | ما يحدث |
|---|---|---|
| `40001`، `40P01` | `retry_conflict` | يعيد المنفذ النداء حتى 3 مرات بالمفتاح نفسه |
| `23505`، `23514`، `23503` | المفتاح المقابل | الأوامر تلتقط ما تعرفه من القيود الاحتياطية وترفع مفتاحها. ما يفلت خلل يظهر كـ`internal_error` |
| `42501` | `permission_denied` | — |
| `57014` | `timeout` | لا إعادة تلقائية للأوامر، لكن المفتاح يحمي إعادة المستخدم |
| غيرها | `internal_error` | يُسجَّل مع رقم النداء |
| انقطاع الشبكة | `network_unavailable` | من المنفذ وحده. الأمر يبقى في الصندوق الصادر ويُعاد بمفتاحه |

### 1.4 منع التكرار

**الجدول:** `private.idempotency(shop_id, key, command, actor_user_id, request_hash, response, created_at)`، ومفتاحه `(shop_id, key)`.
- **النطاق:** `shop_id` هو المحل. والأمر الذي لا محل له بعد (`create_shop`) وأدوات الديمو نطاقها المعرّف الصفري `00000000-0000-0000-0000-000000000000`.

**القواعد:**
1. **البصمة:** `request_hash = sha256(convert_to((p - 'idempotency_key')::text, 'UTF8'))`. الـjsonb يرتب المفاتيح، فالبصمة لا تتأثر بترتيبها في الطلب.
2. **نفس المفتاح ونفس الطلب** (الأمر والفاعل والبصمة) يعيد الرد المحفوظ نفسه، مع `meta.replayed = true`، بلا أي أثر جديد.
3. **نفس المفتاح بطلب مختلف** (بصمة أو أمر أو فاعل مختلف) يُرفض بـ`idempotency_conflict`.
4. **الأمر الفاشل لا يُحفظ:** الخطأ يلغي المعاملة كلها ومعها صف المفتاح، فيمكن إعادة المحاولة بالمفتاح نفسه.
5. **التزامن:** يُدرج صف المفتاح أولًا بـ`on conflict do nothing`. النداء الثاني ينتظر على الفهرس الفريد حتى ينتهي الأول، ثم يعيد رده.
6. **الاحتفاظ:** 30 يومًا على الأقل، وتحذفها خدمة الصيانة (المرحلة 5). في الديمو لا تُحذف.
7. **في الواجهة:**
   - يُولَّد المفتاح لحظة أول ضغطة على الزر.
   - يُحفظ مع الأمر في الصندوق الصادر (IndexedDB).
   - يُعاد مع كل محاولة، ومع تغيّر التبويب القائد.
   - مفتاح جديد لكل فعل جديد من المستخدم فقط.

**ترتيب الفحوص في كل أمر:**
1. الدخول والعضوية، وأن الفرع المطلوب من فروع المحل.
2. البحث عن المفتاح. إن وُجد، يُعاد رده.
3. الفرع: مسند إلى العضو، وفعّال، وضمن الحصة.
4. وضع الاشتراك (`subscription_read_only`).
5. الميزة (`feature_not_entitled`).
6. الصلاحية (`permission_denied`) والموافقة.
7. التحقق من المدخلات.
8. الأقفال.
9. الكتابة.
10. حفظ الرد.

الإعادة تسبق فحوص الفرع والاشتراك والصلاحية عمدًا: الأمر الذي نجح حقيقة وقعت، فيُعاد رده حتى لو أُوقف الفرع أو خرج من الحصة، أو تغيّر الاشتراك أو الصلاحية بين المحاولتين. أما فرع محل آخر فيُرفض قبل المفتاح. والأمر الذي يقبل موافقة يقفل الموافِق قبل الخطوة الأولى (1.6).

**ما لا يأخذ مفتاحًا:**
- **القراءة المدققة:** لا تغيّر شيئًا، فلا تحتاج حماية من التكرار. ورده لا يُحفظ.
- **الخدمات:** تمنع التكرار برقم الحدث الخارجي في جدول أحداثها (`billing_events`، `store_payment_events`)، أو برقم المحاولة والحالة. الحدث المكرر يعيد `duplicate: true` بلا أثر.

### 1.5 هيكل الأمر

```sql
create function api.open_shift(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ctx private.command_ctx;
  r jsonb;
begin
  ctx := private.begin_command('open_shift', p);   -- auth, membership, branch, idempotency; sets pixa.* locals
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();              -- subscription_read_only
  perform private.require_feature('pos');          -- feature_not_entitled
  perform private.require_perm('shift.open');      -- permission_denied (branch-aware)
  -- validate, then lock in the fixed order (1.11), then write documents and ledgers
  return private.finish_command(ctx, r);           -- stores response, writes audit_events
end $$;
```

- `private.begin_command` يضبط سياق المعاملة بـ`set_config('pixa.shop_id', …, true)`، ومثله `pixa.branch_id` و`pixa.member_id`. لذلك تأخذ `require_feature(feature_key)` و`require_perm(perm_key)` معاملًا واحدًا.
- `private.finish_command` يكتب صفوف `approvals` التي جمعها `require_perm` في المعاملة، ثم `audit_events` لكل أمر: الفاعل، والفرع، والأمر، والكيان، والمفتاح، وملخص، ومعرّفات الموافقات (`approval_ids`). وللأفعال الحساسة القيمة قبل وبعد. ثم يحفظ الرد مع المفتاح.
- الصلاحيات والأدوار تُقرأ من الجداول في كل أمر، لا من توكن الدخول (الثابت 11).

### 1.6 الموافقات

**وضع الصلاحية لكل دور:**
- `allow`: مسموح.
- `approval`: يحتاج موافقة.
- غياب الصف: ممنوع.
- بعض الصلاحيات لها حد `limit`، مثل أعلى خصم بلا موافقة. ما فوق الحد يحتاج موافقة.
- **`approval` على المفاتيح التي يطلب أمرٌ موافقتها فقط:** ◐ و✓≤ في 2.3، وهي `app.permissions.approvable`. الدور الذي يضعه على غيرها يُرفض بـ`validation_failed` (القاعدة `not_supported`)، لأنه لا أمر يطلب الموافقة هناك.
- **الحد يحتاج المبلغ دائمًا:** `require_perm` بلا مبلغ لصلاحية لها حد، أو بمبلغ لصلاحية بلا حد، خطأ داخلي لا مرور.

**المدخل:** الأوامر التي تقبل موافقة تأخذ حقلًا اختياريًا:

```ts
type Approval = { approver_member_id: uuid, pin: string /* 4..8 digits */ }
```

**من يوافق:** تعرضه الواجهة من `api.list_approvers` (M2): من يمر بالفحص أدناه، وله رمز.

**الفحص:**
- الموافِق عضو فعّال في المحل والفرع، وليس طالب الموافقة نفسه.
- يملك الصلاحية نفسها بوضع `allow`، وحده لا يقل عن المطلوب. والمالك يوافق دائمًا.
- رمزه يطابق `sha256(salt || pin)` المحفوظ في `memberships`.
- بعد 5 محاولات خاطئة يُقفل رمزه 15 دقيقة.

**الرمز الخاطئ خطأ محفوظ (D26):** الخطأ العادي يلغي المعاملة كلها، ومعها عدّاد المحاولات، فلا يُقفل الرمز أبدًا. لذلك:
- `private.verify_approval` يرفع الرمز الخاطئ بـSQLSTATE `PXA01` لا `P0001`.
- الأمر الذي يقبل موافقة يلتقطه في كتلة تحيط بعمله كله بـ`exception when sqlstate 'PXA01'`، بعد أن أُلغي عمله ومعه صف المفتاح، ويعيد `private.approval_failed(detail)`.
- `approval_failed` يزيد `pin_failed_attempts`، ويقفل الرمز عند الخامسة، ثم يعيد جسم الخطأ نفسه (`{ code, message, details, hint }`) بعد أن يضبط `response.status = 400`. فتُحفظ المعاملة بالعدّاد وحده، ويصل الخطأ إلى العميل كأي خطأ. PostgREST يحوّل `response.status` إلى حالة HTTP، ومحوّل PGlite يقرؤه بعد النداء ويفعل مثله.
- إعادة المحاولة بالمفتاح نفسه ورمز صحيح تنجح، والرمز الصحيح يصفّر العدّاد.

**قفل الموافِق أولًا:** القفل المأخوذ داخل الكتلة يُفك حين تُلغى. فلو قُفل الموافِق هناك لقرأت الرموز الخاطئة المتوازية العدّاد قبل أن يُحفظ أي منها، ولمسح رمزٌ صحيح قفلًا وُضع للتو. لذلك:
- `private.lock_approver(p)` أول جملة في الأمر، في مستواه الأعلى قبل الكتلة. يقفل صف عضوية الموافِق (`for no key update`) حتى نهاية المعاملة، فتمر محاولات الموافِق الواحد واحدة بعد أخرى، ولا يُفحص إلا 5 رموز قبل القفل.
- يقفل عضوًا في محل المتصل فقط، وحين يكون المدخل سليم الشكل. وما سواه يرفضه تحقق الأمر نفسه.
- يسجل الموافِق الذي قفله، و`verify_approval` يرفض غيره بخطأ داخلي. فالأمر الذي نسي الإطار يفشل في أول اختبار له، واختبار الكتالوج يفحص كل نقطة تمرر موافقة: الإطار كاملًا، ولا `when others` داخله.

```sql
begin
  perform private.lock_approver(p);
  begin
    ctx := private.begin_command('give_discount', p);
    if ctx.replay is not null then return ctx.replay; end if;
    -- … require_perm('pos.discount', v_amount, p -> 'approval') …
    return private.finish_command(ctx, r);
  exception when sqlstate 'PXA01' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return private.approval_failed(v_detail);
  end;
end
```

**الأثر:** صف في `approvals` يكتبه `finish_command` (1.5)، ويشير إليه `audit_events.approval_ids`. فيه:
- الفعل، والصلاحية، وطالب الموافقة، والموافِق.
- السبب، والقيمة المطلوبة والحد، والقيمة قبل وبعد.
- الكيان المرتبط.

**الأخطاء:**
- `approval_required`: فيه `{ perm, limit, requested }`.
- `approval_invalid`: فيه `{ approver_member_id, attempts_left }`، أو `reason: 'no_pin'` إن لم يضبط الموافِق رمزًا (لا يُحسب محاولة).
- `approval_locked`: فيه `{ approver_member_id, locked_until }`.
- `approver_not_permitted`: فيه `{ perm }`.

### 1.7 المال

**الوحدة:**
- كل مبلغ عدد صحيح بالهللة (`bigint` في SQL، و`number` صحيح في JSON). النوع اسمه `money` في هذا الملف.
- النسب بنقاط الأساس (`bp`): 1500 تعني 15%.
- لا كسور عشرية في أي حساب ولا في أي حقل.
- **حد الإدخال:** ما يدخله المستخدم لوحدة واحدة (سعرها، وتكلفتها، وسعر شراء المستعمل، والرسم، والعربون) لا يتجاوز 10,000,000 هللة (100,000 ر.س). ما فوقه `amount_out_of_range`. مجاميع المستندات والدفعات والقيود بلا هذا الحد. **افتراض:** هذا الحد يمنع خطأ v1 الذي رفع قيمة المخزون إلى 77.2 مليون بسبب جهاز تجريبي، ولا يمنع فاتورة مورد بـ40 جهازًا.

**الضريبة:**
- فئات الضريبة: `S` قياسية (1500)، و`Z` صفرية، و`E` معفاة، و`O` خارج النطاق.
- المحل غير المسجل في الضريبة (`shops.vat_registered = false`) يصدر «فاتورة» بلا ضريبة ولا QR ولا ZATCA، بالفئة `O`. ويبقى ترقيمها بلا فجوات ولا تُعدَّل.

**الأسعار شاملة الضريبة:** إعداد المحل `prices_include_vat`، وقيمته الافتراضية `true`. كل سعر يُعرض للزبون شامل.

**دالة التقريب:**

```text
round_half_up(a / b) = floor((2a + b) / (2b))   for a >= 0, b > 0
```

كل المبالغ المخزّنة موجبة، والمستند يحدد اتجاهها (الإشعار الدائن ينقص).

**حساب السطر والمستند:** يُطبَّق في `private.price_lines()` وحدها. تستدعيها `api.price_cart` وكل أمر يصدر مستندًا، ولا يُحسب المال في أي مكان آخر.

```text
-- per line i (prices include VAT)
gross_i         = unit_price_i * qty_i
discount_i      = line_discount_i + allocated_doc_discount_i          -- VAT-inclusive
amount_i        = gross_i - discount_i                                -- KSA-12, line amount with VAT
net_i           = round_half_up(amount_i * 10000 / (10000 + rate_bp_i))  -- BT-131
vat_i           = amount_i - net_i                                    -- KSA-11; BR-KSA-51 holds
-- per tax category c
taxable_c       = sum(net_i in c)                                     -- BT-116
vat_c           = round_half_up(taxable_c * rate_bp_c / 10000)        -- BT-117; BR-CO-17
-- document
net_total       = sum(taxable_c)                                      -- BT-109
vat_total       = sum(vat_c)                                          -- BT-110
vat_adjustment  = vat_total - sum(vat_i)                              -- usually 0 or ±1
total_with_vat  = net_total + vat_total                               -- BT-112
payable_rounding= sum(amount_i) - total_with_vat                      -- BT-114 (= -vat_adjustment)
amount_due      = total_with_vat - prepaid_amount + payable_rounding  -- BT-115
```

- **ما يدفعه الزبون** يساوي مجموع أسعار الرف بعد الخصم دائمًا (`amount_due = sum(amount_i) - prepaid_amount`). فرق الهللة بين التقريبين يُسجَّل في `vat_adjustment`، ويقابله `payable_rounding` في XML. **افتراض:** المحل يتحمل فرق الهللة ولا يُحمَّل على الزبون.
- **إن كانت الأسعار غير شاملة:** `net_i = amount_i`، و`vat_i = round_half_up(net_i * rate_bp_i / 10000)`، وحساب المستند نفسه.
- **الخصم بالنسبة:** `round_half_up(gross_i * bp / 10000)`.
- **خصم المستند** (الكوبون، والعرض، واستبدال النقاط) يوزَّع على الأسطر بنسبة `gross_i - line_discount_i`، بطريقة أكبر الباقي، والتعادل بترتيب السطر، فيكون مجموع الموزَّع مساويًا للخصم بالضبط.
- **الكوبون والعرض ونقاط الولاء خصومات** تُنقص وعاء الضريبة. **رصيد الاستبدال ورصيد المحل وسائل دفع** لا تُنقصه (القسم 1.12).

**متجهات الاختبار المشتركة (الثابت 8):** ملف واحد `pixa/tests/vectors/vat.json` تقرؤه اختبارات SQL واختبارات TypeScript. منها:

| الحالة | الأسطر (هللة) | `net_total` | `vat_total` | `vat_adjustment` | `amount_due` |
|---|---|---|---|---|---|
| مثال دليل التجزئة: 1,320 ر.س | 132000 | 114783 | 17217 | 0 | 132000 |
| جوال بـ1,299 ر.س | 129900 | 112957 | 16944 | +1 | 129900 |
| تلفاز 1,200 مع استبدال 200 (الضريبة على 1,200 كاملة) | 120000 | 104348 | 15652 | 0 | 120000، منها 20000 بوسيلة `trade_in` |

### 1.8 الوقت

- **المصدر الوحيد للوقت:** `private.clock_now()`، وتعيد `now()` مضافًا إليه إزاحة `private.clock.offset_by`، أو `private.clock.frozen_at` إن ضُبط.
- `private.clock` صف واحد فيه `offset_by` (`offset` كلمة محجوزة في SQL)، و`frozen_at`. ولقاعدة الديمو عمود ثالث `base_offset` يضيفه ملف الديمو (أدناه).
- `now()` و`current_timestamp` و`clock_timestamp()` و`localtimestamp` ممنوعة خارجها، وفحص الكتالوج في CI يرفضها.
- الإزاحة والتجميد يضبطهما `api.demo_set_clock` في الديمو، و`private.set_clock(frozen_at, offset)` في الاختبارات (`pixa/tests/db/setup/helpers.sql`، يطبَّق بعد الهجرات في الاختبارات وحدها). ولا يملكهما أحد على الخادم: لا دالة في الهجرات تغيّرهما، والإزاحة فيه صفر.
- **ساعة الديمو (D25):** اللقطة تُبذر يوم البناء كأن الساعة 16:00 بتوقيت الرياض، أيًا كانت ساعة البناء: `demo_install('standard', '16:00')` يزيح الساعة إلى هناك قبل البذر، `offset_by` و`base_offset` معًا. والزائر يفتحها بعد أيام. لذلك يستدعي القائد `private.demo_boot()` في كل فتح، قبل أن يتحول إلى `authenticator`:
  - في أول فتح لنسخة اللقطة ترجع الساعة إلى لحظة البذر (`seeded_at`)، بإضافة الفرق إلى `offset_by` و`base_offset` معًا. فيبدأ الديمو حيث تبدأ بياناته: التجربة في يومها الرابع، ومبيعات اليوم اليوم.
  - الفتحات التالية لا تغيّر شيئًا، والساعة تمضي من هناك.
  - `demo_set_clock` بـ`reset` يعيد `offset_by` إلى `base_offset` لا إلى الصفر. و`demo_reset` يصفّر الاثنين ويبذر من جديد على الساعة الحقيقية.
- **يوم العمل:** `(private.clock_now() at time zone shops.timezone)::date`، والمنطقة الافتراضية `Asia/Riyadh`.
- **في JSON:** الوقت `ts` بصيغة ISO 8601 مع الإزاحة، والتاريخ `date` بصيغة `YYYY-MM-DD` بتوقيت المحل.
- **في الواجهة:** الشاشات تحسب «منذ 5 دقائق» و«اليوم» والعدّ التنازلي من ساعة القاعدة لا من ساعة الجهاز:
  - `api.get_clock` يعيد `offset_ms` و`frozen_at`.
  - `useNow()` في المنفذ يعطي `frozen_at` إن ضُبط، وإلا `Date.now() + offset_ms`، ويعيد القراءة بعد `demo_set_clock` و`demo_reset` (`pixa/src/backend/README.md`).
  - في الإنتاج الإزاحة صفر ولا تجميد، فالنتيجة ساعة الجهاز.

### 1.9 الاستحقاق والاشتراك

**الجداول:**
- `addons` و`addon_features`: الكتالوج.
- `shop_subscription`: الباقة، صف واحد لكل محل.
- `shop_addons`: صف لكل إضافة في المحل.

**أعمدة الصف في `shop_subscription` و`shop_addons`:**
- `status`: `trialing`، أو `active`، أو `past_due`، أو `canceled`.
- `quantity`.
- `trial_ends_at`، و`current_period_end`، و`grace_ends_at`.
- `cancel_at_period_end`.
- `trial_used`.

**الحساب من الوقت، لا من مهام مجدولة:**

```text
entitled_until(row) = greatest(row.trial_ends_at, row.grace_ends_at)
  -- grace_ends_at = current_period_end + 7 days, set by billing_apply on every period change;
  -- if cancel_at_period_end then grace_ends_at = current_period_end (no grace on cancel)
base_ok           = sub.status <> 'canceled' and clock_now() < entitled_until(sub)
private.entitled(shop, feature) =
  base_ok and (
    feature in base plan
    or exists addon row a providing feature
       with a.status <> 'canceled' and clock_now() < entitled_until(a)
  )
```

**الحالة الفعلية للعرض:** `private.effective_status(row)`. أول شرط يتحقق يحدد الحالة، كما في آلة الحالة 3.10:

| # | الشرط | الحالة الفعلية |
|---|---|---|
| 1 | `status = 'canceled'` | `canceled` |
| 2 | `clock_now() < trial_ends_at` | `trialing` |
| 3 | `cancel_at_period_end` وانتهت الدورة | `canceled` |
| 4 | `status = 'past_due'` (فشل الخصم) و`clock_now() < grace_ends_at` | `past_due` |
| 5 | `clock_now() < current_period_end` | `active` |
| 6 | بين `current_period_end` و`grace_ends_at` | `past_due` (المهلة، بكل الصلاحيات) |
| 7 | غير ذلك | `lapsed` |

**وضع المحل:** `private.shop_mode()` تعيد `full` أو `read_only`.
- يصير المحل `read_only` إذا لم تكن الباقة مستحقة (`base_ok = false`).
- في `read_only` يُرفض كل أمر بـ`subscription_read_only`، إلا القائمة المسموحة `READ_ONLY_ALLOWED`:
  - الدفع: `start_checkout`، و`cancel_subscription`، و`resume_subscription`، و`cancel_addon`.
  - التصدير: `export_dataset`، و`export_customer_data`، و`export_accounting`.
  - إقفال الوردية: `submit_shift_count`، و`request_shift_recount`، و`close_shift`.
  - **التزامات المحل لعملائه (D17):** ترد للعميل ماله أو جهازه، أو تُتم ما بدأ قبل انتهاء الاشتراك:
    - `deliver_repair`، و`close_repair_unrepaired`.
    - `cancel_order`، و`create_return`.
    - `receive_transfer`.
    - ولا بيع جديد، ولا عربون جديد، ولا تذكرة جديدة.
  - **`create_attachment` لغرض واحد:** توقيع العميل عند تسليم جهاز الصيانة أو إغلاقه بلا إصلاح (`kind = 'signature'` على `repair_ticket`)، لأن `deliver_repair` و`close_repair_unrepaired` يحتاجانه. الأمر يفحص الغرض بنفسه، وغيره يُرفض بـ`subscription_read_only`.
- أدوات الديمو لا تمر بهذا الفحص أصلًا (قسم الديمو). ولا `create_shop`: لا يخص محلًا، فيُنشئ المستخدم محلًا جديدًا ولو كان محله الحالي للقراءة.
- **افتراض:** طلبات أصحاب البيانات بموجب نظام حماية البيانات (`export_customer_data` و`anonymize_customer`) تُعامل معاملة التصدير، لأنها التزام نظامي.
- الاستعلامات تعمل في الوضعين.

**الإضافة غير المستحقة:**
- **أوامرها:** تُرفض بـ`feature_not_entitled`، إلا أوامر «التصفية» التي تفي بالتزام للعميل. هذه معلّمة في مواصفاتها بـ«تصفية»، مثل تسليم جهاز صيانة، وإلغاء طلب مدفوع، ورد عربون. وقائمتها في القاعدة `private.wind_down_commands()`.

**القائمتان في الواجهة:** `private.read_only_allowed()` و`private.wind_down_commands()` تُصدَّران وقت البناء إلى `pixa/src/backend/api.generated.ts` (`READ_ONLY_COMMANDS` و`WIND_DOWN_COMMANDS`)، فتمسك الواجهة الزر بالقائمة نفسها التي ترفض بها القاعدة (`pixa/src/domain/access.ts`). فحص في CI يرفض تصديرًا لا يطابق القاعدة، واختبار الكتالوج يطابق «تصفية» في الفهرس مع القائمة.
- **استعلاماتها:** تعمل ما دام المحل استحق الميزة يومًا. البيانات لا تختفي بانتهاء الإضافة.
- **قواعد الوصول:** لا تستخدم `entitled()` إلا حيث يجب أن تختفي الصفوف، أي واجهة المتجر للزائر.

**الكميات:**
- `private.quota('branches') = 1 + sum(quantity)` من صفوف `extra_branch` المستحقة.
- `private.require_quota('branches')` تقفل صف `shop_subscription` بـ`for update` قبل العدّ، فلا يتجاوز أمران متزامنان الحد.
- الفرع يعمل إذا كان ترتيبه (`branches.ordinal`) ضمن الحصة. الفرع الأول يعمل دائمًا. أوامر الفرع الزائد تُرفض بـ`quota_exceeded`.
- لا تُنقص كمية «فرع إضافي» تحت عدد الفروع الفعّالة (`addon_quantity_below_usage`).

**الرسائل:**
- دفتر `message_credit_ledger` لا يُعدَّل.
- الرصيد مجموعه، ولا ينزل تحت الصفر (`message_credits_insufficient`).
- الإرسال يخصم عند الطابور، ويُرَد الرصيد إن فشل التسليم.

**لا يُقرأ الاستحقاق من توكن الدخول:** التوكن قد يكون قديمًا بساعة. `get_session` تعيد الاستحقاقات للواجهة، لكن القرار في كل أمر.

### 1.10 المستندات والترقيم وZATCA

**وحدة الإصدار:** صف في `issuing_units` لكل فرع، وصف واحد للمتجر الإلكتروني. في الصف:
- `code`: مثل `B01` للفرع و`WEB` للمتجر.
- `next_document_no` و`next_icv`.
- `egs_status`: `not_onboarded`، أو `onboarding`، أو `active`، أو `revoked`، أو `simulated` في الديمو.

**الترقيم:**
- بلا فجوات لكل وحدة إصدار (الثابت 5)، ومن صف يُحدَّث بقفل `for update` داخل المعاملة، ولا من تسلسلات Postgres.
- `document_no` = `code` ثم شرطة ثم الرقم بست خانات على الأقل، مثل `B01-000042`.
- تسلسل واحد لكل الأنواع (388 و381 و383 و386) والمبسطة والقياسية، لأن ZATCA تمنع أكثر من تسلسل لوحدة الإصدار.
- `icv` عدّاد ZATCA للوحدة نفسها، لا يُصفَّر. يتقدم مع `document_no`، إلا أن إعادة إرسال مستند رفضته ZATCA تأخذ `icv` جديدًا دون رقم مستند جديد (المرحلة 6).
- المستندات غير الضريبية (أمر الشراء، والتحويل، والتذكرة، والجرد، والاستلام، والتسوية، والوردية) ترقيمها لكل محل من `doc_counters`، ولا تحتاج وحدة إصدار: `ST-000001` للجرد، و`GR-000001` للاستلام، و`ADJ-000001` للتسوية، و`SH-000001` للوردية. عدّادات الاستلام والتسوية والوردية تُنشأ أول مرة يُرقَّم فيها مستند منها، والرقم يؤخذ آخر الأمر (1.11).

**المستند المُصدَر لا يُمس (الثابت 4):**
- محفّزات تمنع `update` و`delete` على `tax_documents` و`tax_document_lines` و`payments` وكل الدفاتر، وترفع `document_immutable`.
- التصحيح بإشعار دائن (381) أو مدين (383) يشير إلى الأصل.
- حالة ZATCA في جدول مستقل `zatca_documents`، فلا يحتاج المستند تعديلًا.

**ما يُلتقط الآن لـZATCA المرحلة الثانية،** في `tax_documents` لحظة الإصدار:

| الحقل | المعنى | مرجع ZATCA |
|---|---|---|
| `type_code` | 388 فاتورة، 381 إشعار دائن، 383 إشعار مدين، 386 فاتورة دفعة مقدمة | BT-3 |
| `subtype` | `simplified` (الاسم `0200000`) أو `standard` (الاسم `0100000`) | BR-KSA-06 |
| `uuid` | `gen_random_uuid()` لحظة الإصدار، لا يتكرر | KSA-1 |
| `issuing_unit_id`، `document_no`، `icv` | وحدة الإصدار، والرقم، والعدّاد | BT-1، KSA-16 |
| `issued_at` | من `clock_now()`. التاريخ والوقت بتوقيت المحل | BT-2، KSA-25 |
| `supply_date` | إن اختلف عن الإصدار، كتاريخ التسليم في المتجر | KSA-5 |
| `seller_snapshot` | الاسم النظامي، والرقم الضريبي، والسجل، والعنوان الوطني لحظة الإصدار | BG-4 |
| `buyer_snapshot` | للقياسية: الاسم، والرقم الضريبي، والسجل التجاري، أو هوية أخرى، والعنوان | BG-7، BR-KSA-63، BR-KSA-81 |
| `billing_reference` | للإشعار: معرّف الأصل ورقمه وUUID وتاريخه. وللفاتورة 388 التي تخصم عربونًا: مراجع فواتير 386 | BT-25، BR-KSA-56 |
| `reason_code`، `reason_text` | سبب الإشعار، إلزامي في 381 و383 | KSA-10، BR-KSA-17 |
| `prepaid_amount` ومجاميعه لكل فئة | في 388 التي تخصم عربونًا | BT-113، KSA-31 إلى 34 |
| `payment_means` | مشتقة من الدفعات: نقد 10، بطاقة 48، تحويل 42، وغيرها 1 | BT-81 |

**وفي `zatca_documents` (يتغير):**
- `document_id`، و`attempt`، و`uuid`، و`icv`.
- `pih`: بصمة المستند السابق في الوحدة. للأول `NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==`.
- `invoice_hash`، و`qr_tlv`، و`xml_path`.
- `status`، و`warnings`، و`errors`، و`submitted_at`، و`result_at`.
- البصمة والتوقيع والـQR يضعها خدمة التوقيع بترتيب `icv` لكل وحدة (المرحلة 6). في الديمو يحاكيها `private.zatca_simulate()`، وتُعلَّم أنها محاكاة.

**المبسطة والقياسية:**
- **المبسطة** للمستهلك. تُختم ويوضع QR قبل تسليمها، وتُبلَّغ خلال 24 ساعة من صندوق صادر.
- **القياسية** حين يطلب المشتري المنشأة فاتورة برقمه الضريبي. تحتاج `buyer_snapshot` كاملًا، ولا تُسلَّم قبل التخليص.
- `get_document` تعيد `printable` بحسب هذا: المبسطة بعد الختم، والقياسية بعد التخليص أو بعد رد ZATCA بـ303.

**الإشعار:**
- يشير إلى فاتورة واحدة.
- مجموع إشعاراتها الدائنة لا يتجاوز إجماليها (`credit_exceeds_original`).
- يصدر لحظة سببه، فيقع دائمًا قبل مهلة «15 يومًا بعد نهاية الشهر».

**الإصدار الحقيقي:** على الخادم، يحتاج المستند وحدة إصدار `active` (`issuing_unit_not_ready`)، وملف محل مكتمل (`shop_profile_incomplete`).

**الإصدار في M2:**
- **المحل المسجل في الضريبة** يصدر من وحدة `active` أو `simulated`، وملفه مكتمل، وإلا رُفض البيع قبل أن يكتب: `issuing_unit_not_ready` (`{ branch, egs_status }`)، أو `shop_profile_incomplete` (`{ missing }`).
- **وحدة `active`:** المحاولة الأولى `queued` في `zatca_documents`، بـ`uuid` المستند و`icv`، وصف `zatca_sign` في `outbox` لخدمة التوقيع (المرحلة 6).
- **وحدة `simulated` (الديمو):** يوقّعها `private.zatca_simulate()` في الأمر نفسه، وحالتها `simulated`. السلسلة كالحقيقية: `pih` بصمة المستند السابق في الوحدة بترتيب `icv`، ابتداءً من PIH الأول أعلاه. والبصمة بديلة لا بصمة XML موقّع، والـQR بالوسوم 1 إلى 5 والبصمة وسمًا 6.
- **المحل غير المسجل في الضريبة** يصدر 388 بالفئة `O` وضريبة صفر، بلا صف في `zatca_documents`، و`zatca_status: 'not_applicable'`. فدفتر البيع واحد للمحلين (الثابت 9).
- **بصمة المحتوى:** `tax_documents.content_hash` هي SHA-256 للمستند وأسطره في JSON واحد مرتب، والأوقات نصًا بتوقيت UTC. يحسبها الأمر قبل الإدراج، وتعيد حسابها `invariant_violations()` (الثابت 4).

### 1.11 المخزون والتكلفة والأقفال

**الكتالوج ثلاثة مستويات:**
1. **`products`:** النوع (`device`، أو `accessory`، أو `part`، أو `service`)، والتتبع (`serialized` أو `quantity`، و`none` للخدمة وحدها). الجهاز متسلسل دائمًا، والخدمة لا تُخزَّن.
2. **`variants`:** الموديل واللون والسعة. سعره شامل الضريبة، وفئة ضريبته، وهويته (`imei`، أو `imei_dual`، أو `serial` للمتسلسل، و`none` لغيره). الـSKU والباركود مساحة واحدة في المحل بلا اعتبار لحالة الأحرف (`sku_taken`)، ويبقيان محجوزين للنوع المؤرشف.
3. **`device_units`:** صف لكل جهاز.

**الوحدة:**
- المفتاح معرّف بديل، والـIMEI صفة.
- `imei1` و`imei2` فريدان في المحل، ولا يساوي أحدهما الآخر.
- **سجل الـIMEI** `unit_imeis`: صف لكل IMEI في أي الخانتين، فريد في المحل، يحفظه محفّز على `device_units`. فلا يساوي `imei2` جهازٍ `imei1` جهازٍ آخر، وهذا ما لا يراه قيدان فريدان على العمودين.
- الـIMEI خمسة عشر رقمًا تجتاز Luhn (D30، `imei_invalid`). والرقم التسلسلي فريد في المحل بلا اعتبار لحالة الأحرف (`serial_duplicate`).
- **قفل الـIMEI:** كل أمر يضيف IMEI أو رقمًا تسلسليًا أو يغيّره يأخذ أولًا قفلًا استشاريًا للمحل (`pixa.imei:<shop_id>`)، ثم يفحص. فإن استُلم الجهاز نفسه في طلبين معًا نجح أحدهما، ورُفض الآخر بـ`imei_duplicate`.
- الجهاز الذي يعود بالاستبدال بعد بيعه يرجع للصف نفسه، فتستمر سيرته (الثابت 1).

**الحركات (الثابت 2):**
- كل تغيّر حركة في `stock_movements`، مرتبطة بمستند ونوعه وسبب.
- `stock_levels` إسقاط يُحدَّث في الأمر نفسه، لكل فرع ونوع: `on_hand`، و`reserved`، و`in_transit`، و`faulty`. كلها `check (>= 0)`، و`available = on_hand - reserved`.
- للمتسلسل: `on_hand` يساوي عدد الوحدات `in_stock` و`reserved` في الفرع، و`reserved` عدد `reserved` منها، و`in_transit` عدد `in_transfer`، و`faulty` عدد `faulty`. وبقية الحالات خارج المخزون.
- لا مخزون سالب لأي صنف: الأمر يُرفض بـ`insufficient_stock` قبل أن يكتب.
- تكلفة كل حركة في `stock_movement_costs`، وقاعدة وصوله `cost.view`. والحركات وتكلفتها مستندات، يقرؤها العضو في فروعه وحدها، والمستويات للمحل كله (2.3).

**التكلفة (القرار 9):**
- **الجديد المختوم والإكسسوارات والقطع:** متوسط مرجّح لكل نوع على مستوى المحل، في `variant_costs(variant_id, avg_cost, qty_basis)`. و`qty_basis` ما يملكه المحل من هذا المجمع: كمية الصنف في `on_hand` و`in_transit` و`faulty` في كل الفروع، أو أجهزته الجديدة التي يملكها (`in_stock`، و`reserved`، و`in_transfer`، و`faulty`، و`in_repair`).
  ```text
  new_avg = round_half_up((avg * qty_basis + Σ unit_cost * qty) / (qty_basis + Σ qty))
  ```
  - الاستلام وحده يحرّك المتوسط، بتقريب واحد لكل نوع في المستند على كل أسطره معًا، لا سطرًا سطرًا.
  - كل تغيّر آخر (الإتلاف، والعثور، والجرد، والبيع) يحرّك `qty_basis` وحده، وحركته بالمتوسط القائم. والحجر والتحويل لا يحرّكان شيئًا، فالمحل ما زال يملك.
  - **افتراض:** المتوسط للمحل كله لا لكل فرع، فالتحويل لا يغيّر التكلفة.
- **المستعمل والمجدّد والمفتوح (`open_box`، فليس جديدًا مختومًا):** تكلفته بعينه: سعر الشراء، مضافًا إليه القطع المستهلكة في تجديده بمتوسطها. **افتراض:** أجرة الفني الداخلية لا تُرسمل.
- **كل وحدة متسلسلة** تحفظ تكلفة اقتنائها الفعلية حتى لو كانت في مجمع المتوسط، لأن الضمان وإرجاع المورد يحتاجانها.
- **تكلفة البيع** تُختم على السطر (`cost_at_sale`) لحظة البيع، والمرتجع يعكس القيمة نفسها.
- **أعمدة التكلفة** في جداول مستقلة: `variant_costs`، و`unit_costs`، و`line_costs`. قواعد وصولها تشترط `cost.view`، فتعود `null` لغيره حتى في الاستعلامات `security invoker` (الثابت 12).

**ترتيب الأقفال** يمدّ ترتيب الخطة ولا يغيّره:
1. صف الاشتراك، حين يُفحص حد.
2. قفل الـIMEI للمحل، حين يضيف الأمر IMEI أو رقمًا تسلسليًا أو يغيّره.
3. صف الجرد: `FOR SHARE` لتسجيل العدّ، فيعدّ أكثر من جهاز معًا، و`FOR NO KEY UPDATE` لتغيير حالته.
4. الوحدات، بترتيب `id`.
5. `stock_levels`، بترتيب `(variant_id, branch_id)`.
6. `variant_costs`، بترتيب `variant_id`.
7. الوردية.
8. أرصدة العميل: رصيد المحل، والنقاط.
9. الكوبون.
10. عدّاد المستند (سلسلة وحدة الإصدار، أو `doc_counters`)، آخرًا.

**قبل هذه كلها:**
- **الموافِق:** `lock_approver` يقفل صف عضويته أول شيء في الأمر (1.6)، ولا يقفل الأمر بعده عضوية أخرى.
- **إنشاء المحل:** `create_shop` يأخذ قفلًا استشاريًا باسم المستخدم (`pg_advisory_xact_lock`) قبل أن يعدّ محلاته (D28)، فلا يتجاوز طلبان متزامنان منه الحد.
- **أحداث الفوترة:** `billing_apply` يقفل صف الاشتراك أولًا، ثم الفاتورة، ثم سلسلة فواتير المنصة آخرًا (3.10).
- **الكتالوج:** أوامر الكتالوج واستيراد الأصناف تأخذ قفلًا استشاريًا للمحل (`pixa.catalog:<shop_id>`) قبل فحص الـSKU والباركود، فيُرفض الثاني من طلبين متزامنين بـ`sku_taken` لا بخطأ قيد.
- **بدء الجرد:** `start_stocktake` يأخذ قفلًا استشاريًا للفرع (`pixa.stocktake:<branch_id>`) قبل فحص التقاطع، فلا يبدأ جردان متقاطعان معًا.

**أقفال البيع والوردية (M2)، بالترتيب أعلاه:**
- **صف المحل قبلها كلها:** `complete_sale` يقفله `FOR KEY SHARE` بعد الموافِق وقبل أي قفل آخر، ويقرأ منه مرة واحدة التسجيل الضريبي وبيانات البائع، فتتفق الفاتورة وأسطرها عليهما. و`update_shop_profile` يقفله `FOR UPDATE` ثم يحدّث وحدات الإصدار، فينتظر البيعَ الجاري أو ينتظره البيع، ولا يتبادلان الانتظار على وحدة الإصدار. ولا يتغير التسجيل ولا الرقم الضريبي ولا حالة الوحدة في منتصف بيع. والبيوع لا ينتظر بعضها بعضًا عليه، فقفلها مشترك.
- **الوحدات:** ما سمّته السلة بـ`unit_id` بترتيب `id`، `FOR NO KEY UPDATE`. والجهاز الجديد المبيع بنوعه يُختار أقدمه في الفرع (`created_at` ثم `id`) بـ`FOR NO KEY UPDATE SKIP LOCKED`، فبيعان متزامنان لنوع واحد يأخذان جهازين، ولا ينتظر أحدهما الآخر.
- **الوردية:** البيع يقفلها `FOR SHARE` ثم يعيد فحص حالتها، فتمر مبيعات كثيرة على درج واحد معًا. والعدّ والإقفال وحركة النقد `FOR NO KEY UPDATE`، فينتظر العدّ بيعًا جاريًا، ويُرفض البيع بعده بـ`shift_counted`، وبعد الإقفال بـ`shift_closed`. والصرف يقرأ نقد الدرج تحت هذا القفل، فلا يأخذ صرفان معًا أكثر مما فيه.
- **الدرج:** `open_shift` يقفل صف الدرج `FOR NO KEY UPDATE` قبل فحص الوردية المفتوحة، فلا تُفتح عليه ورديتان.
- **`daily_stats`** بعد الوردية، ثم عدّاد وحدة الإصدار آخرًا.

**الجهاز يُباع مرة (الثابت 1):**
- تحديث مشروط:
  ```sql
  update app.device_units set status = 'sold', …
   where id = $1 and status = 'in_stock' and branch_id = $2
  ```
  ثم مطابقة عدد الصفوف. الصفر يعني `unit_not_available`.
- ومعه قيد فريد احتياطي على ربط البيع الفعّال للوحدة: `unit_sales`، صف لكل جهاز مبيع، وفريد ما دام بلا `returned_at` (M3).
- **سطر الجهاز جهاز واحد:** `qty` = 1. الجديد المختوم يُباع بنوعه أو بعينه، والمستعمل والمجدّد والمفتوح بعينه (`unit_id`)، لأن سعره وحالته له.

### 1.12 الدفع

**وسائل الدفع (`Tender`):**

| الوسيلة | القناة | الشرط |
|---|---|---|
| `cash` | البيع، والصيانة، والاستلام من المتجر | وردية مفتوحة على درج الفرع (الثابت 6). `tendered` و`change` للإيصال |
| `card` | البيع، والصيانة | `card_network`: `mada` أو `visa` أو `mastercard` أو `amex` أو `other`. `reference` (RRN) اختياري، ويُطابق عند الإقفال |
| `bank_transfer` | الكل | `reference` إلزامي |
| `store_credit` | الكل | عميل مرتبط، ورصيد كافٍ |
| `trade_in` | البيع | `trade_in_id` لعملية استبدال مقيّمة. لا يُنقص وعاء الضريبة |
| `online_card` | المتجر | يُسجَّل عند تأكيد البوابة (`store_payment_apply`) |
| `cod` | المتجر | الدفع عند الاستلام، ويُسوّى عند التسليم |
| `tabby`، `tamara` | البيع | المرحلة 6، بحالة معلّقة حتى التفويض. لا تُقبل قبلها |

**القواعد:**
- **مجموع الدفعات يساوي المستحق:** `sum(payments.amount where direction = 'in') = amount_due` لكل فاتورة 388 و386. ولكل 381: `sum(direction = 'out') = total`. القيد مؤجل (`deferrable initially deferred`) ويُفحص عند نهاية المعاملة (الثابت 6).
- **لا بيع بالآجل:** **افتراض:** كل مستند مدفوع بالكامل لحظة إصداره، و`cod` وسيلة دفع مستحقة على الناقل.
- **لا رسوم على وسيلة الدفع (الثابت 16):**
  - لا حقل رسوم في أي دفعة.
  - السعر لا يتغير بالوسيلة.
  - لا عرض ولا كوبون مشروط بوسيلة الدفع (`payment_surcharge_forbidden`). **افتراض:** نقرأ المنع قراءة واسعة، لأن خصمًا لوسيلة بعينها رسم على غيرها.
- **الاسترداد النقدي:** من الوردية المفتوحة، ولا يتجاوز النقد المتوقع في الدرج (`cash_exceeds_drawer`).

**في M2:**
- **الوسائل المقبولة:** `cash` و`card` و`bank_transfer`. أما `store_credit` و`trade_in` فتحتاجان عميلًا، فتُرفضان بـ`customer_required` حتى M3. و`online_card` و`cod` للمتجر (M9)، و`tabby` و`tamara` للمرحلة 6، فتُرفض كلها بـ`tender_not_allowed`.
- **حقول الدفعة:** `tendered` للنقد وحده، ولا يقل عن `amount`، والباقي `change` يُحفظ في الدفعة ويعود في الإيصال. والبطاقة تحتاج `card_network`، والتحويل `reference`.
- **العدد:** عشر دفعات على الأكثر، وقد تتكرر الوسيلة، كبطاقتين.
- **الدفعة تحمل ورديتها** (`payments.shift_id`)، وهي وردية البيع. وكل بيع في المتجر يحتاج وردية مفتوحة على درجه أيًا كانت وسيلته، نقدًا أو بطاقة أو تحويلًا، وإلا رُفض بـ`shift_required`. فعدّ الإقفال يشمل البطاقة والتحويل فيُطابَق بتسوية جهاز مدى، ولا يفوت تقريري X وZ بيع.
- **حركات الدرج** في `cash_movements`، وكلها بسبب: الرصيد الافتتاحي، والتوريد، والصرف، والنقل للخزنة، والإيداع البنكي. وعند الإقفال حركاته هو (`at_close`): فرق العدّ، والإيداع، والباقي للخزنة (3.4).

### 1.13 الصيغ والأنواع المشتركة

**التحقق من الصيغ** في `private.validate_*`، وأخطاؤها في القسم 2.4:

| الصيغة | القاعدة | الخطأ |
|---|---|---|
| IMEI | 15 رقمًا، وخانة تحقق Luhn صحيحة | `imei_invalid` |
| الرقم الضريبي | 15 رقمًا، يبدأ بـ3 وينتهي بـ3 | `vat_number_invalid` |
| السجل التجاري | 10 أرقام | `cr_number_invalid` |
| الجوال | سعودي، يُخزَّن `+9665XXXXXXXX`، ويُقبل `05XXXXXXXX` | `phone_invalid` |
| العنوان الوطني | رقم مبنى 4 أرقام، ورمز بريدي 5 أرقام، ورقم إضافي 4 أرقام، والعنوان المختصر 4 أحرف و4 أرقام | `national_address_invalid` |
| النص | الاسم ≤ 120 حرفًا، والملاحظة ≤ 500، والوصف ≤ 2000 | `validation_failed` |

```ts
type uuid = string
type money = number              // integer halalas
type bp = number                 // basis points, 1500 = 15%
type ts = string                 // ISO 8601 timestamptz
type date = string               // YYYY-MM-DD, shop timezone
type Approval = { approver_member_id: uuid, pin: string }

type Address = {
  building_no: string, street: string, district: string, city: string,
  postal_code: string, additional_no?: string, short_address?: string
}
type Buyer = {                    // standard (B2B) invoice
  name: string,
  vat_number?: string,            // required if the buyer is VAT-registered
  cr_number?: string,             // required when vat_number is absent, unless other_id given
  other_id?: { scheme: 'NAT'|'IQA'|'PAS'|'GCC'|'MOM'|'MLS'|'SAG'|'700'|'OTH', value: string },
  address: Address
}
type LineDiscount = { kind: 'amount'|'percent', value: int /* money or bp */, reason?: string }
type CartLineInput = {
  variant_id?: uuid,              // quantity items and new sealed devices picked by variant
  unit_id?: uuid,                 // a specific serialized unit (qty must be 1)
  qty: int,                       // >= 1
  discount?: LineDiscount,
  price_override?: money          // needs pos.price_override
}
type PaymentInput = {
  tender: Tender, amount: money /* > 0 */, tendered?: money /* cash, >= amount */,
  reference?: string, card_network?: 'mada'|'visa'|'mastercard'|'amex'|'other', trade_in_id?: uuid
}
type Tender = 'cash'|'card'|'bank_transfer'|'store_credit'|'trade_in'|'online_card'|'cod'|'tabby'|'tamara'

type PricedLine = {
  line_no: int, variant_id: uuid, unit_id: uuid | null, description: string,
  qty: int, unit_price: money, gross: money, discount: money, amount: money,
  net: money, vat: money, vat_rate_bp: bp, tax_category: 'S'|'Z'|'E'|'O',
  promotion_ids: uuid[], warnings: string[]
}
type Totals = {
  gross: money, discount_total: money, net_total: money, vat_lines_total: money,
  vat_total: money, vat_adjustment: money, total_with_vat: money,
  payable_rounding: money, prepaid_amount: money, amount_due: money
}
type DocumentSummary = {
  id: uuid, type_code: 388|381|383|386, subtype: 'simplified'|'standard',
  document_no: string, issuing_unit_id: uuid, icv: int, uuid: uuid, issued_at: ts,
  totals: Totals, zatca_status: ZatcaStatus | 'not_applicable', printable: boolean
}
type UnitSummary = {
  id: uuid, imei1: string | null, imei2: string | null, serial_no: string | null,
  variant_id: uuid, condition: 'new'|'open_box'|'used'|'refurbished',
  grade: string | null, status: UnitStatus, branch_id: uuid, price: money,
  cost: money | null              // null without cost.view
}
type UnitStatus = 'in_stock'|'reserved'|'sold'|'in_repair'|'in_transfer'|'faulty'|'returned_to_supplier'|'written_off'
type ZatcaStatus = 'queued'|'signed'|'simulated'|'reported'|'reported_with_warnings'|'cleared'
                 |'cleared_with_warnings'|'reported_without_clearance'|'rejected'

type ShopProfile = {
  id: uuid, trade_name: string, legal_name: string | null, vat_registered: boolean,
  vat_number: string | null, cr_number: string | null, address: Address | null,
  phone: string | null, email: string | null, timezone: string,
  logo_url: string | null,               // the logo's storage_path (<shop_id>/…, create_attachment), not a URL:
                                         // the app asks Storage for a signed one
  complete: boolean, missing: string[],  // what blocks real issuing (1.10)
  version: int                           // update_shop_profile asks for it
}
type BranchSummary = {
  id: uuid, name: string, code: string, ordinal: int, active: boolean,
  operable: boolean,                     // within quota (1.9)
  address: Address | null, issuing_unit_code: string, egs_status: string
}
type Product = {
  id: uuid, kind: 'device'|'accessory'|'part'|'service', name: string, brand: string | null,
  model: string | null, category_id: uuid | null, tracking: 'serialized'|'quantity'|'none',
  warranty_months: int | null, tac_codes: string[], archived: boolean, version: int
}
type Variant = {
  id: uuid, product_id: uuid, label: string, color: string | null, storage: string | null,
  region: string | null, sku: string | null, barcode: string | null,
  identity: 'imei'|'imei_dual'|'serial'|'none', price: money, tax_category: 'S'|'Z'|'E'|'O',
  reorder_point: int | null, avg_cost: money | null /* null without cost.view */,
  archived: boolean, version: int
}
```

### 1.14 الجداول المرجعية

هذه أسماء الجداول التي تذكرها «الآثار» في القسم 4. الترحيلات تضيف الأعمدة، ولا تغيّر هذه الأسماء دون تحديث هذا الملف. الجداول في مخطط `app` إلا ما بدأ بـ`private.`.

| المجال | الجداول |
|---|---|
| المحل والوصول | `shops`، `branches`، `registers`، `issuing_units`، `doc_counters`، `memberships`، `membership_branches`، `roles`، `role_permissions`، `invites`، `approvals`، `audit_events`، `attachments`، `shop_settings` |
| الاشتراك | `addons`، `addon_features`، `shop_subscription`، `shop_addons`، `billing_events`، `subscription_invoices`، `message_credit_ledger` |
| الكتالوج والمخزون | `categories`، `products`، `product_tac_codes`، `variants`، `variant_costs`، `price_history`، `device_units`، `unit_imeis`، `unit_costs`، `unit_events`، `stock_movements`، `stock_movement_costs`، `stock_levels`، `goods_receipts`، `goods_receipt_lines`، `stock_adjustments`، `stocktakes`، `stocktake_lines`، `stocktake_counts`، `stocktake_scans`، `import_batches` |
| البيع والمستندات | `shifts`، `shift_counts`، `cash_movements`، `sales`، `parked_carts`، `tax_documents`، `tax_document_lines`، `line_costs`، `unit_sales`، `payments`، `zatca_documents`، `outbox`، `daily_stats` |
| العملاء | `customers`، `customer_consents`، `store_credit_ledger`، `warranties`، `trade_ins`، `trade_in_prices` |
| الصيانة | `repair_tickets`، `repair_events`، `repair_estimates`، `repair_estimate_lines`، `repair_approvals`، `repair_parts`، `repair_secrets`، `repair_notes`، `repair_links` |
| الشراء | `suppliers`، `purchase_orders`، `purchase_order_lines`، `supplier_bills`، `supplier_bill_lines`، `supplier_payments`، `supplier_payment_allocations`، `supplier_returns`، `supplier_return_lines`، `supplier_credits` |
| التحويل | `transfers`، `transfer_lines` |
| المحاسبة | `accounts`، `account_mappings`، `journal_entries`، `journal_lines`، `expenses`، `period_locks` |
| المتجر | `store_settings`، `store_listings`، `orders`، `order_lines`، `stock_reservations`، `shipments`، `carriers`، `store_payment_events` |
| الولاء والتسويق | `loyalty_programs`، `loyalty_ledger`، `coupons`، `coupon_redemptions`، `promotions`، `campaigns`، `campaign_recipients`، `messages` |
| داخلي | `private.idempotency`، `private.clock`، `private.error_catalog`، `private.rate_limits`، و`private.demo_state` في قاعدة الديمو وحدها |

**الدفاتر** تُضاف إليها صفوف ولا تُعدَّل:
- `stock_movements` و`stock_movement_costs`، و`unit_events`، و`payments`، و`cash_movements`.
- `loyalty_ledger`، و`store_credit_ledger`، و`message_credit_ledger`.
- `journal_lines`، و`audit_events`، و`billing_events`، و`store_payment_events`، و`approvals`.
- `tax_documents` و`tax_document_lines` بعد الإصدار، و`sales`، و`line_costs`، و`shift_counts`.
- `unit_sales` لا يتغير فيه إلا تسجيل المرتجع مرة واحدة (`returned_at`، M3).

**الإسقاطات** تُحدَّث داخل الأوامر نفسها، ويمكن إعادة بنائها من الدفاتر:
- `stock_levels`، و`variant_costs`، و`daily_stats`، و`unit_imeis` (من `device_units` بمحفّز).
- **`daily_stats`:** صف لكل فرع ويوم بتقويم المحل. البيع يضيف عدده ومستحقه وصافيه وضريبته وخصمه ووسائله، والإقفال يضيف الوردية وفرقها، في يوم وقوعهما. ويطابقه `invariant_violations()` بالمستندات والورديات.
- أرصدة العملاء والموردين محسوبة بالاستعلام، لا مخزّنة.

### 1.15 أين يُفرض كل ثابت

`private.invariant_violations()` تعيد صفًا لكل مخالفة، وتُفحص بعد كل اختبار.

| # | الثابت | الفرض داخل الأوامر | الفحص في `invariant_violations()` |
|---|---|---|---|
| 1 | الـIMEI فريد، والجهاز يُباع مرة | قيدان فريدان على `imei1` و`imei2`، وسجل `unit_imeis` الفريد للخانتين معًا، وقفل الـIMEI قبل الفحص، وتحديث مشروط بـ`in_stock`، وقيد احتياطي على البيع الفعّال (`unit_sales` الفريد ما دام بلا `returned_at`) | وحدة لها بيعان فعّالان، أو سجل لا يطابق أجهزته، أو جهاز بلا IMEI ولا رقم تسلسلي. ومن M2: جهاز `sold` بلا بيع فعّال أو بيع فعّال لجهاز غير `sold`، أو ربط بيع لا يطابق سطره، أو سطر جهاز بلا ربط، أو سطر جهاز من نوع غير نوعه |
| 2 | كل تغيير حركة بمستند، ولا سالب | `private.post_moves` وحده يكتب `stock_levels`، مع حركته، ويرفض السالب بـ`insufficient_stock`، و`check (>= 0)` | الإسقاط لا يساوي مجموع الحركات، أو حركة بلا مستند أو بلا مستوى، أو مستوى متسلسل لا يساوي أجهزته، أو حالة جهاز ليست آخر أحداثه، أو مجمع متوسط لا يساوي ما يملكه المحل. ومن M2: حركة بيع بلا بيعها في فرعه، أو حركة بيع ليست على سطر من فاتورته بنوعه وجهازه، أو سطر فاتورة لا تساوي حركاته كميته |
| 3 | الجرد يسجّل الفرق | `apply_stocktake` يكتب حركات فرق، لا كمية جديدة | جرد مطبّق بلا حركات تساوي فروقه، أو تسويته في فرع غير فرعه |
| 4 | المُصدَر لا يُعدَّل | محفّزات `update` و`delete`، وبصمة المحتوى تُحسب عند الإصدار (1.10) | بصمة المستند وأسطره لا تساوي `content_hash` المحفوظة |
| 5 | بلا فجوات لكل وحدة إصدار | صف عدّاد بقفل، يُؤخذ آخرًا | فجوة أو تكرار في `document_no` أو `icv`، أو رقم بغير رمز وحدته، أو عدّاد لا يلي آخر رقم. والـ`icv` يعدّ محاولات ZATCA مع المستندات |
| 6 | الدفعات تساوي الإجمالي، وكل بيع في المتجر وكل نقد في وردية مفتوحة | قيد مؤجل، وفحص الوردية تحت قفلها أيًا كانت الوسيلة، ومحفّز يرفض دفعة أو حركة على وردية غير `open`، وقيد يُلزم بيع المتجر بدرجه وورديته | مستند لا تساوي دفعاته مستحقه، أو بيع في المتجر بلا وردية من درجه، أو نقد بلا وردية من فرعه، أو دفعة على غير وردية بيعها |
| 7 | الوردية المقفلة لا تُفتح | لا انتقال من `closed`، ومحفّز يحصر الانتقالات في 3.4، وقفل الوردية (1.11) | لقطة عدّ لم تعد تساوي مجاميع ورديتها (حركة بعد العدّ)، أو حركة إقفال في غير الإقفال، أو نقد مقفلة لا يساوي رصيدها المتروك، أو حالة لا تطابق عدد عدّاتها، أو فرق مقفلة لا يساوي آخر عدّ، أو درج عليه ورديتان غير مقفلتين |
| 8 | الضريبة بالتقريبين | `private.price_lines()` وحدها | سطر لا يحقق `total = net + vat` بتقريبه (1.7)، أو فئات لم تُقرَّب مرة لكل فئة (BR-CO-17)، أو مستند لا يساوي مجموع أسطره |
| 9 | دفتر بيع واحد | كل القنوات تكتب `sales` و`tax_documents`، والمحل غير المسجل في الضريبة أيضًا (1.10) | بيع ليس له فاتورة 388 واحدة |
| 10 | الولاء والكوبون عند الاكتمال، ويُعكسان عند المرتجع | الكسب في `complete_sale` و`complete_order` و`deliver_repair`، والعكس في `create_return` | نقاط مكتسبة من مستند غير مكتمل، أو مرتجع لم يعكسها |
| 11 | الصلاحية والإضافة والحدود في القاعدة | `require_perm`، و`require_feature`، و`require_quota` | فروع فعّالة فوق الحصة |
| 12 | التكلفة لمن يملك صلاحيتها | جداول تكلفة مستقلة بقواعد وصول `cost.view` (`variant_costs`، و`unit_costs`، و`stock_movement_costs`)، وحقول التكلفة في المخرجات `null` لغيره | اختبار مصفوفة الأدوار |
| 13 | عزل المحلات | `shop_id` في كل جدول وكل قاعدة وصول، والتحقق من كل معرّف وارد. وداخل المحل مستندات الفرع لأعضائه (2.3): `branch_id = any ((select private.my_branch_ids())::uuid[])` في قاعدة وصول كل جدول مستند، والبحث للمحل كله | اختبار مصفوفة بين محلين، وبين فرعين لعضو محدود بالأول |
| 14 | لا صيانة قبل موافقة مسجلة | `start_repair` و`add_repair_part` تشترطان موافقة على آخر تقدير | تذكرة تجاوزت `approved` بلا موافقة على آخر تقدير |
| 15 | المستعمل يسجّل رقم هوية البائع بلا صورتها | `seller_id_number` إلزامي، ومرفق `id_document` مرفوض | شراء مستعمل بلا رقم هوية، أو بمرفق هوية |
| 16 | لا رسوم على وسيلة الدفع | لا حقل رسوم، ورفض أي شرط بوسيلة الدفع | عرض أو كوبون مشروط بوسيلة دفع. ومن M2: عمود رسوم أو عمولة في `payments` |

**فحوص M2 خارج الجدول:** كل سطر فاتورة له تكلفة بيعه في `line_costs` (القرار 9)، وهي تكلفة حركات بيعه في `stock_movement_costs`، وللجهاز غير الجديد تكلفته بعينه في `unit_costs` ما دام مبيعًا بهذا السطر. ومستندات المحل المسجل في الضريبة لها محاولاتها في `zatca_documents`، أولاها بـ`uuid` المستند و`icv`، ولا محاولات لغيره. وسلسلة الديمو المحاكاة متصلة (1.10). و`daily_stats` يساوي المستندات والورديات (1.14).

---

## 2. الكتالوجات

### 2.1 مفاتيح الميزات

مفتاح الميزة كلمة snake_case بلا نقاط، تمييزًا له عن مفتاح الصلاحية. الباقة لا تُباع ميزاتها إضافةً (قاعدة الخطة).

| `feature_key` | ما تفتحه | المصدر | الوحدة |
|---|---|---|---|
| `pos` | البيع، والورديات والدرج، والدفع المقسّم، والإيصال | الباقة | M2 |
| `inventory` | الكتالوج، والمخزون بالـIMEI، والاستلام، والجرد، والتسويات، والملصقات، والاستيراد، وسيرة الجهاز | الباقة | M1 |
| `trade_in` | شراء المستعمل | الباقة | M3 |
| `returns` | المرتجعات، والإشعارات الدائنة والمدينة | الباقة | M3 |
| `customers` | العملاء، وضماناتهم، وموافقاتهم، ورصيد المحل | الباقة | M3 |
| `purchasing` | أوامر الشراء، والموردون، وفواتيرهم، ودفعاتهم، والمرتجع للمورد | الباقة | M5 |
| `einvoicing` | فواتير ZATCA المرحلة الثانية وربط وحدات الإصدار | الباقة | M2، المرحلة 6 |
| `reports` | التقارير الأساسية، وتقرير الضريبة، وتقييم المخزون، والورديات | الباقة | M7 |
| `team` | الفريق، والأدوار المخصصة، وسجل التدقيق | الباقة | M0، M8 |
| `branches_extra` | فروع فوق الأول، بالكمية | `extra_branch` | M6 |
| `transfers` | التحويلات بين الفروع | `extra_branch` | M6 |
| `repairs` | التذاكر، والموافقة، والعربون، والقطع، ولوحة الفني، والضمان | `repairs` | M4 |
| `online_store` | واجهة المتجر، والطلبات، والدفع الإلكتروني | `online_store` | M9 |
| `shipping` | شركات الشحن والشحنات | `online_store` | M9 |
| `loyalty` | النقاط بثلاثة مستويات | `loyalty_marketing` | M10 |
| `promotions` | الكوبونات والعروض، بنفس السعر في البيع والمتجر | `loyalty_marketing` | M10 |
| `campaigns` | الحملات بموافقة مسجلة | `loyalty_marketing` | M10 |
| `accounting` | مساحة المحاسب، وقيود الورديات، والمصروفات، والتقارير المالية، والتصدير | `accounting` | M7 |
| `messages` | إرسال واتساب: الإيصال، وتحديثات الصيانة، والحملات | `message_credits` | M2، M4، M10 |

**افتراض:** القيود تُكتب عند كل إقفال وردية حتى بلا إضافة المحاسبة، والإضافة تفتح رؤيتها وإدارتها وتصديرها. هكذا لا تنقص البيانات حين تُفعَّل الإضافة لاحقًا.

### 2.2 الإضافات

المبالغ بالهللة، شهرية، قبل الضريبة. فواتير الاشتراك تضيف 15%.

| `addon_key` | النوع | السعر الشهري | الميزات |
|---|---|---|---|
| *(الباقة)* `base` | — | 14900، أو 149000 سنويًا | ميزات الباقة كلها |
| `extra_branch` | كمية | 9900 لكل فرع | `branches_extra`، `transfers` |
| `repairs` | تشغيل | 4900 | `repairs` |
| `online_store` | تشغيل | 7900 | `online_store`، `shipping` |
| `loyalty_marketing` | تشغيل | 3900 | `loyalty`، `promotions`، `campaigns` |
| `accounting` | تشغيل | 4900 | `accounting` |
| `message_credits` | استهلاك | باقات رصيد (القسم 5) | `messages` |

**قواعد الفوترة كما في الخطة:**
- **السنوي:** بسعر 10 أشهر.
- **الإضافة تعمل فورًا** بمبلغ نسبي:
  ```text
  prorated = round_half_up(price * seconds_left_in_period / seconds_in_period)
  ```
- **الإزالة** تسري في نهاية الدورة.
- **المهلة** 7 أيام، ثم وضع القراءة.
- **تغيير الأسعار** لا يمس المشترك الحالي قبل 12 شهرًا (`shop_addons.price_locked_until`).

**التجربة:** 14 يومًا بلا بطاقة، تشمل إضافات التشغيل الأربع (`trial_used = true` يمنع تكرارها). **افتراض:** `extra_branch` لا يدخل التجربة، لأن قرار «الفرع بعد الدفع» باقٍ.

### 2.3 مفاتيح الصلاحيات والأدوار

مفتاح الصلاحية `module.action`، كما في كتالوج v1. «مالك فقط» تعني أنها لا تدخل دورًا مخصصًا.

**الأدوار الافتراضية:**
- المالك يملك كل الصلاحيات دائمًا، فلا عمود له في الجدول. **افتراض:** مالك واحد لكل محل.
- `manager` و`cashier` و`technician` و`accountant` أدوار نظامية ثابتة. **افتراض:** لا تُعدَّل، ويُنسخ منها دور مخصص، تفاديًا لخطأ v1 الذي أظهر التكلفة للكاشير بعد تعديل دوره.
- كل عضوية لها فروع محددة أو «كل الفروع» (`membership_branches`). الصلاحية تُفحص للفرع النشط.

**رؤية الفروع:** ما يقرؤه العضو المحدود بفروع تقرره قواعد الوصول، فترثه كل استعلامات `security invoker`.
- **البحث للمحل كله**، لمن يملك صلاحية القراءة، والتكلفة خلف `cost.view` كما هي:
  - الكتالوج: التصنيفات، والأصناف، وأكواد TAC، والأنواع، وسجل الأسعار.
  - المخزون في كل الفروع (`stock_levels`).
  - الجهاز بالـIMEI وسيرته (`device_units`، و`unit_imeis`، و`unit_events`)، لأن الضمان والمرتجع يعبران الفروع. وأرقام المستندات في السيرة تظهر ولو كانت في فرع آخر، أما المستند نفسه فلا يُفتح.
- **المستندات في فروعه وحدها:**
  - الاستلامات وأسطرها، والتسويات، والجرد بأسطره وعدّه ومسحه، وحركات المخزون وتكلفتها، ودفعات الاستيراد. واستيراد الكتالوج بلا فرع، فهو للمحل.
  - سجل التدقيق: حدث الفرع لأعضائه، والحدث بلا فرع (إعدادات المحل، والأدوار) للمحل كله.
  - ومن M2 القاعدة نفسها: المبيعات، والورديات، والنقد، والصيانة، والتحويلات (يراها طرفاها).
  - ومرفقات هذه المستندات (`attachments.branch_id`): مرفق التسوية وحركة النقد، ولاحقًا الصيانة والاستبدال والمصروف، يحمل فرع مستنده. ومرفق المحل (الصنف، والجهاز، والشعار) بلا فرع، فهو للمحل كله.
- **في الاستعلام:**
  - بلا `branch_id` تعود مستندات فروعه وحدها، والبحث من كل الفروع: `get_stock_levels { all_branches: true }`، و`list_units`، و`get_unit`، و`check_imei`، و`search_global`.
  - `branch_id` لفرع ليس من فروعه يُرفض بـ`branch_not_allowed`. ومعرّف مستند في فرع ليس من فروعه `not_found`.
- **في الأمر:** فرع الطلب من فروعه، والأمر على مستند في فرع غيرها `branch_not_allowed`، ومنه إرفاق ملف بمستند فرع آخر (`create_attachment`). ويُستثنى في M1 أمران (القسم 4): `update_unit` للمحل كله، و`adjust_stock` بسبب `found` يعيد الجهاز من أي فرع.
- **في القاعدة:** كل جدول مستند فيه `branch_id`، وأسطر المستند تحمل فرعه بمفتاح خارجي يمنع اختلافهما. فقاعدة الوصول شرط واحد يُحسب مرة لكل استعلام، كما يُحسب `my_shop_ids()`: `branch_id = any ((select private.my_branch_ids())::uuid[])`. و`private.my_branch_ids()` فروع المستخدم في محلاته: كل فروع المحل لعضوية «كل الفروع»، وإلا الفروع المسجلة لها.

**مفتاح الخانات:**
- ✓ مسموح.
- ◐ يحتاج موافقة (القسم 1.6).
- ✓≤ مسموح حتى الحد، وما فوقه يحتاج موافقة.
- — ممنوع.

**المفاتيح التي تقبل الموافقة** هي التي فيها ◐ أو ✓≤ في دور ما: `inventory.receive`، و`pos.discount`، و`pos.price_override`، و`shift.cash_move`، و`returns.create`، و`trade_in.accept`. أوامرها وحدها تطلب موافقة، فالدور المخصص لا يضع `approval` على غيرها (1.6)، و`get_permission_catalog` يعلّمها بـ`supports_approval`. وكل مفتاح له حد يقبل الموافقة.

| المفتاح | ما يسمح به | الميزة | مدير | كاشير | فني | محاسب |
|---|---|---|---|---|---|---|
| `shop.settings` | ملف المحل والضريبة والإيصال والإعدادات | `team` | ✓ | — | — | — |
| `team.manage` | الدعوات والأدوار والفروع للأعضاء (مالك فقط) | `team` | — | — | — | — |
| `roles.manage` | الأدوار المخصصة (مالك فقط) | `team` | — | — | — | — |
| `billing.manage` | الاشتراك والإضافات والدفع والرصيد (مالك فقط) | — | — | — | — | — |
| `branches.manage` | إنشاء الفروع وتعديلها وإيقافها (مالك فقط) | `branches_extra` | — | — | — | — |
| `audit.view` | سجل التدقيق | `team` | ✓ | — | — | ✓ |
| `data.export` | تصدير بيانات المحل | — | — | — | — | ✓ |
| `catalog.view` | الكتالوج والأسعار | `inventory` | ✓ | ✓ | ✓ | ✓ |
| `catalog.manage` | المنتجات والأنواع والأسعار والتصنيفات | `inventory` | ✓ | — | — | — |
| `inventory.view` | المخزون والأجهزة وسيرتها | `inventory` | ✓ | ✓ | ✓ | ✓ |
| `inventory.receive` | الاستلام | `inventory` | ✓ | ◐ | — | — |
| `inventory.adjust` | التسويات والإتلاف وتصحيح الـIMEI | `inventory` | ✓ | — | — | — |
| `stocktake.count` | بدء الجرد والعدّ | `inventory` | ✓ | ✓ | — | — |
| `stocktake.apply` | اعتماد فروق الجرد | `inventory` | ✓ | — | — | — |
| `cost.view` | التكلفة والربح وتقييم المخزون | `inventory` | ✓ | — | — | ✓ |
| `import.run` | الاستيراد من Excel | `inventory` | ✓ | — | — | — |
| `pos.sell` | البيع والتعليق | `pos` | ✓ | ✓ | — | — |
| `pos.discount` | خصم السطر والمستند (الحد بالنسبة) | `pos` | ✓ | ✓≤ 500 bp | — | — |
| `pos.price_override` | تغيير سعر السطر | `pos` | ✓ | ◐ | — | — |
| `shift.open` | فتح وردية | `pos` | ✓ | ✓ | — | — |
| `shift.cash_move` | التوريد والصرف والإيداع (الحد بالمبلغ) | `pos` | ✓ | ✓≤ 50000 | — | — |
| `shift.close` | العدّ الأعمى وإقفال وردية بلا فرق | `pos` | ✓ | ✓ | — | — |
| `shift.review` | رؤية الفرق، وطلب إعادة العدّ، والإقفال بفرق، وإقفال وردية غيره | `pos` | ✓ | — | — | — |
| `sales.view_all` | كل مستندات الدفتر، لا وردية العضو وحدها | `pos` | ✓ | — | — | ✓ |
| `invoices.adjust` | إشعار دائن أو مدين لتعديل سعر، وإعادة إصدار الفاتورة لمنشأة | `returns` | ✓ | — | — | — |
| `returns.create` | المرتجع والاسترداد | `returns` | ✓ | ◐ | — | — |
| `customers.view` | العملاء وسجلهم | `customers` | ✓ | ✓ | ✓ | ✓ |
| `customers.manage` | إضافة العميل وتعديله وتسجيل موافقاته | `customers` | ✓ | ✓ | ✓ | — |
| `customers.privacy` | تصدير بيانات العميل وإخفاء هويته | `customers` | ✓ | — | — | — |
| `trade_in.create` | بدء شراء المستعمل وتقييمه | `trade_in` | ✓ | ✓ | ✓ | — |
| `trade_in.accept` | قبول الشراء ودفع ثمنه (الحد بالمبلغ) | `trade_in` | ✓ | ✓≤ 100000 | — | — |
| `trade_in.prices` | جدول أسعار شراء المستعمل | `trade_in` | ✓ | — | — | — |
| `repairs.view` | لوحة الصيانة والتذاكر | `repairs` | ✓ | ✓ | ✓ | — |
| `repairs.intake` | استلام جهاز وفتح تذكرة | `repairs` | ✓ | ✓ | ✓ | — |
| `repairs.diagnose` | التشخيص والتقدير | `repairs` | ✓ | — | ✓ | — |
| `repairs.work` | بدء الإصلاح، والقطع، والحالة، ورمز القفل | `repairs` | ✓ | — | ✓ | — |
| `repairs.qc` | فحص الجودة | `repairs` | ✓ | — | ✓ | — |
| `repairs.deliver` | العربون، والتسليم، والإغلاق بلا إصلاح | `repairs` | ✓ | ✓ | — | — |
| `repairs.manage` | التعيين، والأولوية، وإعدادات الصيانة | `repairs` | ✓ | — | — | — |
| `suppliers.view` | الموردون وكشوفهم | `purchasing` | ✓ | — | — | ✓ |
| `suppliers.manage` | إضافة المورد وتعديله | `purchasing` | ✓ | — | — | — |
| `purchasing.order` | أوامر الشراء | `purchasing` | ✓ | — | — | — |
| `purchasing.bill` | فواتير الموردين وإشعاراتهم | `purchasing` | ✓ | — | — | ✓ |
| `purchasing.pay` | دفعات الموردين | `purchasing` | ✓ | — | — | ✓ |
| `purchasing.return` | المرتجع للمورد | `purchasing` | ✓ | — | — | — |
| `transfers.create` | إنشاء التحويل | `transfers` | ✓ | — | — | — |
| `transfers.ship` | شحن التحويل | `transfers` | ✓ | ✓ | — | — |
| `transfers.receive` | استلام التحويل | `transfers` | ✓ | ✓ | — | — |
| `reports.view` | تقارير المبيعات والورديات. الربح يحتاج `cost.view` أيضًا | `reports` | ✓ | — | — | ✓ |
| `reports.vat` | تقرير الضريبة | `reports` | ✓ | — | — | ✓ |
| `accounting.view` | القيود والتقارير المالية | `accounting` | — | — | — | ✓ |
| `accounting.manage` | القيود اليدوية، وربط الحسابات، وتاريخ القفل، والتصدير | `accounting` | — | — | — | ✓ |
| `expenses.manage` | المصروفات | `accounting` | ✓ | — | — | ✓ |
| `store.manage` | إعدادات المتجر وعرض المنتجات والشحن | `online_store` | ✓ | — | — | — |
| `orders.view` | طلبات المتجر | `online_store` | ✓ | ✓ | — | — |
| `orders.manage` | تجهيز الطلب وشحنه وتسليمه وإلغاؤه | `online_store` | ✓ | ✓ | — | — |
| `loyalty.manage` | برنامج الولاء وتعديل النقاط يدويًا | `loyalty` | ✓ | — | — | — |
| `promotions.manage` | الكوبونات والعروض | `promotions` | ✓ | — | — | — |
| `campaigns.manage` | الحملات وإرسالها | `campaigns` | ✓ | — | — | — |
| `messages.send` | إرسال الإيصال والتحديثات بواتساب | `messages` | ✓ | ✓ | ✓ | — |

**الأدوار المخصصة:**
- تُبنى من الجدول ما عدا مفاتيح «مالك فقط». المحاولة تُرفض بـ`role_permission_forbidden`.
- لكل مفتاح وضع (`allow` أو `approval`) وحد اختياري.
- تُفرض في القاعدة كالأدوار النظامية (الثابت 11).
- تغيير الدور يرفع `memberships.perm_version`، فتعيد الواجهة قراءة `get_session`.

### 2.4 كتالوج الأخطاء

**قراءة الجدول:**
- الرسالة تقول ما حدث، والتلميح يقول كيف يُصلح (مبدأ الكتابة في موجز التصميم).
- ما بين `{}` يأتي من `details`.
- «(الواجهة)» مفتاح يصنعه المنفذ، لا القاعدة.

**الأخطاء العامة:** قد تعود من أي نقطة، ولا تتكرر في مواصفاتها إلا حين يكون لها سبب خاص بالنقطة، فيُذكر بين قوسين:
- `not_authenticated`، و`shop_not_member`، و`member_inactive`.
- `branch_not_allowed`، و`branch_inactive`.
- `permission_denied`، و`feature_not_entitled`، و`subscription_read_only`، و`quota_exceeded`.
- `validation_failed`، و`not_found`، و`state_conflict`.
- `idempotency_key_required`، و`idempotency_conflict`.
- وأخطاء الموافقة في الأوامر التي تقبلها.

#### عامة

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `not_authenticated` | انتهت جلستك. | سجّل الدخول من جديد. |
| `shop_not_member` | لست عضوًا في هذا المحل. | اختر محلًا من محلاتك، أو اطلب دعوة من المالك. |
| `member_inactive` | حسابك في هذا المحل موقوف. | تواصل مع مالك المحل. |
| `branch_not_allowed` | ليس لك وصول إلى هذا الفرع. | اختر فرعًا من فروعك، أو اطلب من المالك إضافته لك. |
| `branch_inactive` | هذا الفرع موقوف. | فعّله من الإعدادات، أو اختر فرعًا آخر. |
| `permission_denied` | لا تملك صلاحية «{perm}». | اطلب الصلاحية من المالك، أو اطلب من مدير تنفيذ الإجراء. |
| `approval_required` | هذا الإجراء يحتاج موافقة مدير. | اطلب من المدير إدخال رمزه على هذا الجهاز. |
| `approval_invalid` | رمز الموافقة غير صحيح. | تأكد من الرمز وأعد المحاولة. |
| `approval_locked` | رمز هذا المدير مقفل مؤقتًا. | انتظر 15 دقيقة، أو اطلب موافقة مدير آخر. |
| `approver_not_permitted` | هذا العضو لا يملك الموافقة على هذا الإجراء. | اختر مديرًا يملك الصلاحية. |
| `feature_not_entitled` | هذه الميزة غير مفعّلة في محلك. | للمالك: فعّلها من «الإضافات». الموظف يرى الرسالة بلا أسعار. |
| `subscription_read_only` | المحل في وضع القراءة لأن الاشتراك متوقف. | يستطيع المالك الدفع من «الاشتراك»، فيعود كل شيء فورًا. |
| `quota_exceeded` | وصلت إلى حد {quota} في اشتراكك. | زد الكمية من «الإضافات»، أو أوقف ما لا تحتاجه. |
| `validation_failed` | قيمة «{field}» غير صحيحة. | صحّح الحقل المشار إليه وأعد المحاولة. |
| `not_found` | لم نجد {entity}. | ربما لا يتبع هذا المحل أو أُزيل. حدّث الصفحة. |
| `state_conflict` | لا يمكن «{action}» و{entity} في حالة «{state}». | حدّث الصفحة لترى الحالة الأخيرة. |
| `version_conflict` | عدّل شخص آخر هذا السجل قبلك. | حدّث الصفحة وأعد التعديل. |
| `idempotency_key_required` | تعذّر إرسال الطلب بأمان. | أعد المحاولة، وإن تكرر فحدّث الصفحة. |
| `idempotency_conflict` | أُرسل هذا الطلب من قبل ببيانات مختلفة. | ابدأ الإجراء من جديد. |
| `amount_out_of_range` | المبلغ خارج الحد المسموح. | تأكد من المبلغ. الحد 100,000 ر.س للوحدة. |
| `rate_limited` | محاولات كثيرة في وقت قصير. | انتظر دقيقة ثم أعد المحاولة. |
| `retry_conflict` | تزامن الطلب مع عملية أخرى. (الواجهة) | أعد المحاولة، ولن تتكرر العملية. |
| `timeout` | تأخر الخادم في الرد. (الواجهة) | إعادة الإرسال آمنة، ولن تتكرر العملية. |
| `network_unavailable` | لا اتصال بالإنترنت. (الواجهة) | سنعيد الإرسال تلقائيًا عند عودة الاتصال. |
| `internal_error` | حدث خطأ غير متوقع. (الواجهة) | أعد المحاولة، وإن تكرر فتواصل مع الدعم برقم الخطأ. |
| `demo_unavailable` | تعذّر تشغيل الديمو في هذا المتصفح. (الواجهة) | أعد تحميل الصفحة. وإن تكرر، فافتحه في نافذة غير خاصة أو في متصفح آخر. |

#### المحل والفريق والفروع

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `vat_number_invalid` | الرقم الضريبي غير صحيح. | 15 رقمًا، يبدأ بـ3 وينتهي بـ3. |
| `cr_number_invalid` | رقم السجل التجاري غير صحيح. | 10 أرقام. |
| `national_address_invalid` | العنوان الوطني غير مكتمل. | أدخل رقم المبنى والرمز البريدي والرقم الإضافي كما في «سبل». |
| `phone_invalid` | رقم الجوال غير صحيح. | أدخله بصيغة 05XXXXXXXX. |
| `shop_profile_incomplete` | بيانات المحل ناقصة: {missing}. | أكملها من «الإعدادات ← المحل». |
| `invite_invalid` | الدعوة منتهية أو مستخدمة. | اطلب دعوة جديدة من المالك. |
| `member_exists` | هذا الشخص عضو في المحل. | عدّل دوره بدل دعوته. |
| `owner_protected` | لا يُعدَّل المالك ولا يُوقف. | — |
| `role_name_taken` | يوجد دور بهذا الاسم. | اختر اسمًا آخر. |
| `role_in_use` | الأعضاء المسند إليهم هذا الدور: {count}. | انقلهم إلى دور آخر أولًا. |
| `role_permission_forbidden` | «{perm}» للمالك وحده. | أزلها من الدور. |
| `system_role_readonly` | الأدوار الأساسية لا تُعدَّل. | انسخ الدور إلى دور مخصص وعدّله. |
| `pin_invalid` | رمز الموافقة من 4 إلى 8 أرقام. | اختر رمزًا آخر. |
| `branch_code_taken` | رمز الفرع مستخدم. | اختر رمزًا آخر. |
| `branch_has_open_shift` | في الفرع وردية مفتوحة. | أقفل الورديات أولًا. |
| `branch_has_stock` | في الفرع مخزون أو مستندات مفتوحة. | حوّل المخزون وأنهِ المستندات أولًا. |

#### الكتالوج والمخزون

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `imei_invalid` | رقم IMEI غير صحيح. | 15 رقمًا. امسحه من العلبة، أو اطلب ‎*#06#‎ على الجهاز. |
| `imei_duplicate` | الـIMEI {imei} مسجل لجهاز آخر في محلك. | افتح سيرة الجهاز للتحقق، ولا تكرر الاستلام. |
| `serial_duplicate` | الرقم التسلسلي {serial_no} مسجل لجهاز آخر في محلك. | افتح سيرة الجهاز للتحقق، ولا تكرر الاستلام. |
| `imei_required` | هذا النوع يحتاج IMEI لكل جهاز. | امسح الـIMEI، والثاني إن كان الجهاز بشريحتين. |
| `imei_not_found` | لا يوجد جهاز بهذا الـIMEI في المحل. | تأكد من الرقم، أو استلم الجهاز أولًا. |
| `unit_not_available` | الجهاز غير متاح، وحالته «{status}». | افتح سيرته لترى أين هو. |
| `unit_wrong_branch` | الجهاز في فرع {branch}. | حوّله إلى هذا الفرع أولًا. |
| `insufficient_stock` | المتاح {available} فقط. | عدّل الكمية أو استلم مخزونًا. |
| `sku_taken` | الرمز أو الباركود مستخدم لصنف آخر. | اختر رمزًا آخر، أو افتح الصنف الموجود. |
| `tracking_locked` | طريقة التتبع لا تتغير بعد وجود حركات. | أنشئ صنفًا جديدًا بالطريقة المطلوبة. |
| `catalog_item_in_use` | عليه مخزون أو مستندات مفتوحة. | صفّر مخزونه وأنهِ مستنداته قبل أرشفته. |
| `adjustment_reason_required` | اختر سبب التسوية. | — |
| `evidence_required` | الفقد والسرقة يحتاجان مرفقًا. | أرفق محضرًا أو صورة تثبت السبب. |
| `stocktake_in_progress` | يوجد جرد مفتوح لهذا النطاق. | أكمله أو ألغه أولًا. |
| `import_rows_invalid` | الصفوف غير الصحيحة: {count}، ولم يُحفظ شيء. | صحّح الصفوف المذكورة وأعد الرفع. |
| `id_image_forbidden` | لا تُحفظ صورة الهوية. | سجّل نوع الهوية ورقمها فقط. |

#### البيع والوردية والمستندات

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `shift_required` | لا وردية مفتوحة على هذا الدرج. | افتح وردية أولًا. |
| `shift_already_open` | على هذا الدرج وردية مفتوحة. | تابع الوردية المفتوحة أو أقفلها. |
| `shift_closed` | الوردية مقفلة، ولا تُفتح من جديد. | صحّح بمستند يشير إليها. |
| `shift_counted` | عُدَّت الوردية، فلا حركة عليها. | أقفلها وافتح وردية جديدة. |
| `variance_requires_review` | يقفل المدير هذه الوردية بعد مراجعة عدّها. | اطلب من المدير مراجعته أو إعادة العدّ. |
| `register_in_use` | الدرج مستخدم في وردية أخرى. | اختر درجًا آخر. |
| `cart_empty` | السلة فارغة. | أضف صنفًا بالمسح أو البحث. |
| `price_changed` | تغيّر الإجمالي من {expected} إلى {actual}. | راجع الإجمالي الجديد ثم أكمل. |
| `discount_invalid` | الخصم أكبر من قيمة السطر أو غير صالح. | أدخل خصمًا أصغر. |
| `payments_mismatch` | المتبقي {remaining}. | عدّل الدفعات حتى يصير المتبقي صفرًا. |
| `tender_not_allowed` | الدفع بـ{tender} غير متاح هنا. | اختر طريقة أخرى. |
| `payment_surcharge_forbidden` | لا يُربط سعر أو رسم أو عرض بطريقة الدفع. | احذف الشرط. السعر واحد لكل الطرق. |
| `cash_exceeds_drawer` | النقد في الدرج لا يكفي لهذا المبلغ. | قلّل المبلغ أو ادفعه بطريقة أخرى، أو ورّد نقدًا للدرج. |
| `customer_required` | هذا الإجراء يحتاج عميلًا مرتبطًا. | ابحث عن العميل برقم جواله أو أضفه. |
| `buyer_details_required` | الفاتورة القياسية تحتاج بيانات المنشأة المشترية. | أدخل الرقم الضريبي أو السجل، والعنوان الوطني. |
| `document_immutable` | المستند المُصدَر لا يُعدَّل. | للتصحيح أصدر إشعارًا دائنًا أو مدينًا. |
| `credit_exceeds_original` | يبقى للإشعار {remaining} فقط من الفاتورة. | خفّض المبلغ. |
| `reason_required` | اذكر السبب. | — |
| `issuing_unit_not_ready` | الفرع غير مربوط بمنصة «فاتورة» بعد. | أكمل الربط من «الإعدادات ← الفوترة الإلكترونية». |

#### المرتجعات والعملاء والمستعمل

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `return_window_expired` | انتهت مدة إرجاع هذه الفاتورة، ومدتها بالأيام: {window}. | يستطيع المدير الإرجاع بموافقته. |
| `return_qty_exceeds` | يبقى للإرجاع {returnable} فقط في هذا السطر. | عدّل الكمية. |
| `imei_mismatch` | الـIMEI المُعاد لا يطابق الجهاز المبيع. | امسح الجهاز نفسه الذي في الفاتورة. |
| `customer_phone_taken` | يوجد عميل بهذا الجوال. | افتح العميل الموجود. |
| `customer_has_balance` | للعميل رصيد أو مستندات مفتوحة. | سوِّ رصيده وأغلق مستنداته أولًا. |
| `consent_missing` | العميل لم يوافق على رسائل {purpose} عبر {channel}. | اطلب موافقته وسجّلها أولًا. |
| `store_credit_insufficient` | رصيد العميل {balance}. | ادفع الباقي بطريقة أخرى. |
| `seller_id_required` | شراء المستعمل يحتاج نوع هوية البائع ورقمها. | أدخلهما. لا تُحفظ صورة الهوية. |
| `ownership_declaration_required` | يجب أن يقرّ البائع بملكية الجهاز. | اطلب منه الإقرار. |
| `device_lock_active` | الجهاز مقفل بحساب أو مبلّغ عنه. | لا يُشترى قبل أن يزيل البائع القفل أمامك. |

#### الصيانة

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `repair_approval_required` | لا يبدأ الإصلاح قبل موافقة العميل على آخر تقدير. | أرسل التقدير للعميل أو سجّل موافقته. |
| `estimate_required` | لا تقدير لهذه التذكرة. | أدخل التشخيص والتقدير أولًا. |
| `qc_required` | الجهاز لم يجتز فحص الجودة. | أكمل الفحص قبل «جاهز». |
| `technician_not_assigned` | التذكرة ليست مسندة إليك. | اطلب من المدير إسنادها. |
| `deposit_exceeds_estimate` | العربون أكبر من التقدير. | خفّض العربون. |
| `repair_link_invalid` | الرابط منتهٍ أو غير صحيح. | اطلب من المحل رابطًا جديدًا. |
| `warranty_expired` | انتهى ضمان هذا الجهاز في {date}. | افتح تذكرة عادية بتقدير. |

#### الشراء والتحويل

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `receive_exceeds_ordered` | المستلم أكبر من المطلوب في السطر {line}. | استلم الزيادة بموافقة المدير، أو دون أمر شراء. |
| `bill_exceeds_received` | الفاتورة أكبر من المستلم غير المفوتر. | طابق الفاتورة مع الاستلام. |
| `payment_exceeds_balance` | المستحق للمورد {balance}. | خفّض الدفعة. |
| `supplier_has_balance` | للمورد رصيد أو أوامر مفتوحة. | سوِّ رصيده وأنهِ أوامره أولًا. |
| `supplier_bill_duplicate` | مستند المورد رقم {number} مسجل من قبل. | افتح المستند الموجود، ولا تسجله مرتين. |
| `transfer_same_branch` | المصدر والوجهة فرع واحد. | اختر فرعًا آخر. |
| `transfer_unit_unexpected` | هذا الجهاز ليس في التحويل. | امسح أجهزة التحويل فقط. |

#### الاشتراك والإضافات

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `addon_already_active` | الإضافة مفعّلة. | — |
| `addon_quantity_below_usage` | الفروع العاملة: {used}، ولا تكفيها هذه الكمية. | أوقف فرعًا أولًا. |
| `trial_already_used` | استُخدمت تجربة هذه الإضافة. | أضفها بالاشتراك. |
| `payment_method_required` | لا توجد بطاقة محفوظة. | أضف بطاقة من «الاشتراك». |
| `subscription_not_active` | الفرع الإضافي يحتاج اشتراكًا مدفوعًا. | اشترك في الباقة من «الاشتراك»، ثم أضف الفرع. |
| `billing_event_invalid` | حدث الفوترة غير صالح. (خدمة) | — |
| `billing_event_early` | وصل حدث الفوترة قبل الحدث الذي يسبقه. (خدمة) | أعد إرساله بعد وصول الدفع. |

#### المتجر

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `store_not_available` | المتجر غير متاح الآن. | — |
| `store_profile_incomplete` | بيانات الإفصاح ناقصة لنشر المتجر: {missing}. | أكمل الاسم النظامي والسجل والعنوان وشهادة الضريبة. |
| `slug_taken` | رابط المتجر مستخدم. | اختر رابطًا آخر. |
| `store_item_unavailable` | «{item}» نفد أو لم يعد معروضًا. | احذفه من السلة. |
| `checkout_expired` | انتهت مهلة الدفع وأُلغي الحجز. | ابدأ الطلب من جديد. |
| `order_not_cancellable` | لا يمكن إلغاء الطلب في حالته الآن. | تواصل مع المحل. |
| `tracking_not_found` | لم نجد طلبًا بهذه البيانات. | تأكد من رقم الطلب والجوال. |

#### الولاء والتسويق والرسائل والمحاسبة

| المفتاح | الرسالة | التلميح |
|---|---|---|
| `coupon_invalid` | الكوبون غير صالح: {reason}. | تأكد من الرمز وشروطه. |
| `code_taken` | رمز الكوبون مستخدم. | اختر رمزًا آخر. |
| `points_insufficient` | نقاط العميل {balance}. | استبدل نقاطًا أقل. |
| `quiet_hours` | لا تُرسل الرسائل الترويجية من 22:00 إلى 09:00. | جدولها في وقت مسموح. |
| `campaign_no_recipients` | لا مستلمين موافقين في هذا الجمهور. | وسّع الجمهور أو اجمع الموافقات. |
| `message_credits_insufficient` | رصيد الرسائل {balance} لا يكفي. | اشترِ رصيدًا من «الإضافات». |
| `period_locked` | الفترة حتى {lock_date} مقفلة. | اختر تاريخًا بعدها. |
| `journal_unbalanced` | المدين {debit} لا يساوي الدائن {credit}. | وازن القيد. |
| `account_code_taken` | رمز الحساب {code} مستخدم. | اختر رمزًا آخر. |

---

## 3. آلات الحالة

**الصياغة:**
- كل آلة: مخطط، ثم جدول انتقالات.
- الانتقال غير الموجود في الجدول يُرفض بـ`state_conflict`.
- **«محسوب»** حالة تُشتق من الوقت أو من مستندات أخرى عند القراءة، بلا أمر ولا مهمة مجدولة.
- الصلاحية في عمود «من» هي صلاحية الأمر في القسم 4.

### 3.1 المستند الضريبي: الفاتورة (388)، وفاتورة الدفعة المقدمة (386)، والإشعار الدائن (381) والمدين (383)

**الآلة الأولى: المستند.** يولد مُصدَرًا داخل أمر واحد ولا يتغير بعدها (الثابت 4). حالة الإشعار عليه محسوبة.

```mermaid
stateDiagram-v2
    [*] --> issued: issuing command
    state issued {
        [*] --> open
        open --> partially_credited: credit note (part)
        open --> fully_credited: credit note (rest)
        partially_credited --> partially_credited: credit note (part)
        partially_credited --> fully_credited: credit note (rest)
    }
    note right of issued
        immutable (triggers)
        credit status is computed
        from linked 381 documents
    end note
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `issued` (388) | `complete_sale`، `deliver_repair`، `close_repair_unrepaired` (رسم فحص)، `store_payment_apply`، `ship_order`، `complete_order`، `reissue_invoice` | صلاحية الأمر | الدفعات = المستحق. وحدة الإصدار جاهزة. للقياسية `Buyer` كامل | `tax_documents`، `tax_document_lines`، `line_costs`، `payments`، `zatca_documents` (`queued`)، `outbox`، `daily_stats` |
| — | `issued` (386) | `take_repair_deposit`، و`store_payment_apply` (دفع متأخر بلا مخزون) | `repairs.deliver`، أو `service_role` | التذكرة مفتوحة، والعربون لا يتجاوز آخر تقدير | كالسابق، وربط العربون بالتذكرة |
| — | `issued` (381) | `create_return`، `issue_credit_note`، `deliver_repair` (فائض العربون)، `close_repair_unrepaired`، `cancel_order`، `public_cancel_order`، `reissue_invoice`، `store_payment_apply` | صلاحية الأمر | يشير إلى 388 أو 386 مُصدَرة. المبلغ ≤ المتبقي. السبب إلزامي | `tax_documents` (`billing_reference`، `reason_code`)، أسطر بـ`original_line_id`، دفعات `out`، `zatca_documents` |
| — | `issued` (383) | `issue_debit_note` | `invoices.adjust` | يشير إلى 388. السبب إلزامي | المستند ودفعاته `in`، `zatca_documents` |
| `open` | `partially_credited` أو `fully_credited` | محسوب | — | مجموع الإشعارات الدائنة مقارنة بالإجمالي | لا شيء |

**الآلة الثانية: حالة ZATCA** في `zatca_documents`، صف لكل محاولة. هذه وحدها تتغير.

```mermaid
stateDiagram-v2
    [*] --> queued: document issued
    [*] --> not_applicable: shop not VAT-registered
    queued --> signed: zatca_record_signature
    queued --> simulated: demo signer
    signed --> reported: simplified accepted
    signed --> reported_with_warnings: simplified accepted with warnings
    signed --> cleared: standard accepted
    signed --> cleared_with_warnings: standard accepted with warnings
    signed --> reported_without_clearance: clearance disabled (HTTP 303)
    signed --> rejected: rejected
    rejected --> [*]: resolution (new attempt, or 381 then new 388)
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `queued` | أي أمر يصدر مستندًا | — | المحل مسجل في الضريبة | صف المحاولة 1 بـ`uuid` و`icv` المستند |
| `queued` | `signed` | `zatca_record_signature` | `service_role` | المستند التالي بترتيب `icv` في وحدته، وما قبله موقّع | `pih`، `invoice_hash`، `qr_tlv`، `xml_path`. المبسطة صارت قابلة للطباعة |
| `queued` | `simulated` | `private.zatca_simulate()` داخل أمر الإصدار | الديمو | `egs_status = 'simulated'` | بصمة وQR محاكيان، معلّمان |
| `signed` | `reported`، `reported_with_warnings` | `zatca_record_result` | `service_role` | `subtype = 'simplified'` | `result_at`، `warnings` |
| `signed` | `cleared`، `cleared_with_warnings`، `reported_without_clearance` | `zatca_record_result` | `service_role` | `subtype = 'standard'` | الختم والـQR المحدّثان من ZATCA. القياسية صارت قابلة للطباعة |
| `signed` | `rejected` | `zatca_record_result` | `service_role` | — | `errors`، تنبيه للمالك في `get_einvoicing_status` |
| `rejected` | (محاولة جديدة) | `zatca_retry_document` | `service_role` | خلل تقني أُصلح، في المبسطة أو القياسية | محاولة جديدة بـ`uuid` و`icv` جديدين، ورقم المستند نفسه. المرفوضة تبقى في السلسلة (القسم 5، السؤال 3) |
| `rejected` | (مستندان جديدان) | `reissue_invoice` | `invoices.adjust` | قياسية رُفضت لخطأ في بيانات المشتري | 381 على المرفوضة، ثم 388 قياسية ببيانات مصححة |

**مهلة الإبلاغ:** 24 ساعة للمبسطة، تُحسب من `issued_at`. `get_einvoicing_status` يعرض أقدم مستند لم يُبلَّغ.

### 3.2 البيع في المحل

**الجداول:**
- رأس البيع في `sales`، والقناة `pos`.
- السلة المعلّقة صف في `parked_carts` لا يُعد بيعًا.
- البيع يولد مكتملًا مع فاتورته في أمر واحد. لا «إلغاء» بعد الاكتمال، والتراجع مرتجع بإشعار دائن.

```mermaid
stateDiagram-v2
    [*] --> parked: park_cart
    parked --> [*]: discard_parked_cart
    parked --> completed: complete_sale (parked_cart_id)
    [*] --> completed: complete_sale
    state completed {
        [*] --> not_returned
        not_returned --> partially_returned: create_return (part)
        not_returned --> returned: create_return (rest)
        partially_returned --> returned: create_return (rest)
    }
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `parked` | `park_cart` | `pos.sell` | السلة غير فارغة | `parked_carts`. لا مخزون ولا حجز |
| `parked` | — | `discard_parked_cart` | `pos.sell` | — | حذف الصف المعلّق |
| — أو `parked` | `completed` | `complete_sale` | `pos.sell`، والخصم وتغيير السعر بصلاحيتهما أو موافقة | وردية مفتوحة على الدرج، أيًا كانت الوسيلة. الوحدات `in_stock` في الفرع. الدفعات = المستحق. `expected_amount_due` يطابق إن أُرسل | `sales`، فاتورة 388، الدفعات، الوحدات `sold`، `unit_sales`، `stock_movements`، `unit_events`، `line_costs`، `loyalty_ledger`، `coupon_redemptions`، `store_credit_ledger`، `trade_ins` (`completed`)، `approvals`، `outbox`، `daily_stats` |
| `not_returned` | `partially_returned` أو `returned` | محسوب من `create_return` | — | — | لا شيء على البيع نفسه |

**في M2:**
- **السلة المعلّقة للفرع:** تُعلَّق في فرع الطلب، ويكملها أو يحذفها أي عضو فيه يملك `pos.sell`، لا من علّقها وحده. والتعليق يفحص الكتالوج (`not_found`)، لا التوفر، فلا يحجز شيئًا.
- **إكمالها:** `complete_sale` بـ`parked_cart_id` يقفل صفها ويحذفه في المعاملة نفسها، فلا تُكمل مرتين. والأسطر من الطلب لا من الصف، فالواجهة تعيدها إلى السلة ثم ترسلها.

### 3.3 طلب المتجر

**الحالة:**
- `orders.status` للتجهيز. والدفع في `orders.payment_status`: `pending`، أو `paid`، أو `cod_due`، أو `cod_collected`، أو `refunded`.
- الطلب بيع في الدفتر نفسه (`sales.channel = 'online'`)، ووحدة إصداره `WEB` (الثابت 9).

**متى تصدر الفاتورة:** عند أول الأمرين، استلام الثمن أو التوريد.
- البطاقة: عند تأكيد الدفع.
- الدفع عند الاستلام: عند الشحن.
- الاستلام من الفرع: عند التسليم.

```mermaid
stateDiagram-v2
    [*] --> awaiting_payment: public_place_order (online_card)
    [*] --> placed: public_place_order (cod / pay at pickup)
    awaiting_payment --> placed: store_payment_apply (paid)
    awaiting_payment --> awaiting_payment: public_retry_payment
    awaiting_payment --> canceled: public_cancel_order
    awaiting_payment --> expired: computed (clock_now >= expires_at)
    placed --> preparing: prepare_order
    preparing --> shipped: ship_order
    preparing --> ready_for_pickup: mark_order_ready
    shipped --> delivered: complete_order
    ready_for_pickup --> picked_up: complete_order
    placed --> canceled: cancel_order / public_cancel_order
    preparing --> canceled: cancel_order / public_cancel_order
    ready_for_pickup --> canceled: cancel_order
    delivered --> [*]
    picked_up --> [*]
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `awaiting_payment` | `public_place_order` | زائر | المتجر منشور. كل سطر متاح. التسعير من `private.price_lines()` | `sales`، `orders`، `order_lines`، `stock_reservations` تنتهي بعد 15 دقيقة، `stock_levels.reserved`، وحدات المستعمل المعروضة `reserved` |
| — | `placed` | `public_place_order` | زائر | كالسابق | كالسابق، بحجز بلا انتهاء |
| `awaiting_payment` | `placed` | `store_payment_apply` | `service_role`، أو `demo_simulate_payment` | `clock_now() < expires_at`، والمبلغ = المستحق | `payment_status = 'paid'`، فاتورة 388 بدفعة `online_card`، حجز بلا انتهاء |
| `awaiting_payment` | `awaiting_payment` | `public_retry_payment` | العميل برمز التتبع | `clock_now() < expires_at` | جلسة دفع جديدة. المهلة لا تتمدد |
| `awaiting_payment` | `canceled` | `public_cancel_order` | العميل برمز التتبع | لم يُدفع | تحرير الحجز، ولا مستند |
| `awaiting_payment` | `expired` | محسوب | — | `clock_now() >= expires_at` | الحجز يُهمل في الحساب فورًا، ويُحرَّر فعليًا عند أول أمر يلمس الطلب |
| `placed` | `preparing` | `prepare_order` | `orders.manage` | لكل سطر جديد مختوم وحدة `in_stock` في فرع التجهيز | الوحدات `reserved` ومرتبطة بالأسطر، و`unit_events` |
| `preparing` | `shipped` | `ship_order` | `orders.manage` | عنوان وطني صالح. ناقل مفعّل | `shipments`، الوحدات `sold`، `stock_movements`. للدفع عند الاستلام: فاتورة 388 بدفعة `cod` |
| `preparing` | `ready_for_pickup` | `mark_order_ready` | `orders.manage` | طريقة التسليم `pickup` | `outbox` (رسالة «جاهز») |
| `shipped` | `delivered` | `complete_order` | `orders.manage`، أو `service_role` من الناقل | — | `cod_collected` إن وُجد، النقاط والكوبون نهائيًا، بداية الضمان |
| `ready_for_pickup` | `picked_up` | `complete_order` | `orders.manage` | إن لم يُدفع: دفعات تساوي المستحق، ووردية للنقد | الفاتورة إن لم تصدر، الوحدات `sold`، النقاط والكوبون، الضمان |
| `placed`، `preparing`، `ready_for_pickup` | `canceled` | `cancel_order` (تصفية) أو `public_cancel_order` | `orders.manage`، أو العميل برمز التتبع قبل الشحن | لم يُشحن | تحرير الحجز. إن صدرت الفاتورة: 381 كامل واسترداد. استعادة الكوبون |
| `delivered`، `picked_up` | (مرتجع) | `create_return` | `returns.create` | خلال 7 أيام من التسليم على الأقل | كالمرتجع في 3.2 |

### 3.4 الوردية

**المبدأ:** وردية واحدة مفتوحة لكل درج (`registers`). كل بيع في المتجر يمر بها أيًا كانت وسيلته، والنقد كله (الثابت 6)، والمقفلة لا تُفتح (الثابت 7).

**العدّ أعمى:** الكاشير لا يرى المتوقع ولا الفرق حتى تُقفل الوردية. ويعرف بعد عدّه هل هو ضمن السماح، فإن لم يكن أقفلها المدير.

```mermaid
stateDiagram-v2
    [*] --> open: open_shift
    open --> open: complete_sale / record_cash_movement / create_return / take_repair_deposit / accept_trade_in
    open --> counted: submit_shift_count
    counted --> recount_requested: request_shift_recount
    recount_requested --> counted: submit_shift_count
    counted --> closed: close_shift
    closed --> [*]
    note right of closed
        final, never reopened
        corrections reference it
    end note
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `open` | `open_shift` | `shift.open` | لا وردية مفتوحة على الدرج | `shifts`، `cash_movements` (`opening_float`)، فرق الافتتاح عن الرصيد المتروك في آخر وردية |
| `open` | `open` | كل بيع في المتجر، وكل أمر فيه نقد | صلاحية الأمر | الوردية للدرج والفرع نفسيهما | `payments.shift_id`، `cash_movements` |
| `open` | `counted` | `submit_shift_count` | `shift.close`. يعدّ عن غيره `shift.review` | عدّ لكل وسيلة فيها حركة، والنقد دائمًا: النقد، ومجموع دفعة البطاقات، ومجموع التحويلات | `shift_counts` (رقم العدّ، والمعدود، ولقطة المتوقع، والفرق). لا بيع بعدها |
| `counted` | `recount_requested` | `request_shift_recount` | `shift.review` | سبب (`reason_required`) | `shifts.recount_no + 1`، وسطر التدقيق بالسبب. لا صف في `approvals`، لأن المدير يعمل بصلاحيته ولا يوافق عن غيره |
| `recount_requested` | `counted` | `submit_shift_count` | كالسابق | — | عدّ جديد. القديم يبقى محفوظًا |
| `counted` | `closed` | `close_shift` | `shift.close` لورديته إن كان عدّها الوحيد ضمن `shift_variance_tolerance`، وإلا `shift.review` | لا مستندات معلّقة على الوردية | `closed_at`، والرصيد المتروك للوردية التالية، والإيداع، وقيد الوردية في `journal_entries` (القسم 2.1)، `daily_stats` |

**في M2:**
- **الفرق** مجموع فروق الوسائل المعدودة، وهي كل وسيلة فيها حركة والنقد دائمًا (`required_tender`)، فلا تسقط دفعة البطاقات من الفرق إن لم تُعدّ: نقد سُجّل بطاقةً يظهر نقصًا فيها. و«ضمن السماح» حين يكون مجموع الفروق بلا إشارتها ≤ `shift_variance_tolerance`، فلا يخفي نقص النقد زيادةٌ في البطاقة.
- **العمى:** حتى الإقفال لا يرى من لا يملك `shift.review` في `get_shift` ما دخل الدرج وما خرج منه ولا متوقعه، ولا مبالغ حركات النقد، ولا مجاميع مستندات الوردية، ولا فرق عدّاته. وجواب `submit_shift_count` يقول له هل عدّه ضمن السماح، بلا متوقع ولا فرق، فإن طُلبت إعادة العدّ لم يعرف ما يعدّ إليه.
- **المراجعة:** وردية أُعيد عدّها، أو في أحد عدّاتها فرق خارج السماح ولو طابق ما بعده، يقفلها من يملك `shift.review`، وتبقى في `pending_approvals` حتى يقفلها. والعدّات كلها محفوظة، يراها المراجع بفروقها في `get_shift`، فالعدّ الثاني لا يمحو الأول.
- **حركات الإقفال:** `close_shift` يكتب في `cash_movements` بـ`at_close`: فرق النقد المعدود عن المتوقع، ثم الإيداع، ثم الباقي فوق الرصيد المتروك نقلًا للخزنة. فيبقى في دفتر الدرج الرصيد المتروك وحده، وهو متوقع الوردية التالية.
- **`float_policy`:** `empty` يمنع رصيدًا متروكًا (`validation_failed`، `float_kept` أقصاه 0)، و`carry` يتركه حتى النقد المعدود.
- **ما ينتظر M7:** قيد الوردية، فيعود `journal_entry_id: null`. والإقفال يحفظ ما يحتاجه القيد: المجاميع، والفرق، والإيداع.

### 3.5 تذكرة الصيانة

```mermaid
stateDiagram-v2
    [*] --> received: create_repair_ticket
    received --> diagnosing: move_repair
    received --> awaiting_approval: set_repair_estimate
    diagnosing --> awaiting_approval: set_repair_estimate
    awaiting_approval --> approved: record_repair_decision / public_respond_repair_estimate (approve)
    awaiting_approval --> declined: record_repair_decision / public_respond_repair_estimate (decline)
    approved --> in_repair: start_repair
    approved --> waiting_parts: move_repair
    waiting_parts --> in_repair: move_repair
    in_repair --> waiting_parts: move_repair
    in_repair --> awaiting_approval: set_repair_estimate (changed)
    waiting_parts --> awaiting_approval: set_repair_estimate (changed)
    in_repair --> qc: move_repair
    qc --> ready: record_repair_qc (pass)
    qc --> in_repair: record_repair_qc (fail)
    ready --> delivered: deliver_repair
    received --> closed_unrepaired: close_repair_unrepaired
    diagnosing --> closed_unrepaired: close_repair_unrepaired
    awaiting_approval --> closed_unrepaired: close_repair_unrepaired
    declined --> closed_unrepaired: close_repair_unrepaired
    approved --> closed_unrepaired: close_repair_unrepaired
    waiting_parts --> closed_unrepaired: close_repair_unrepaired
    in_repair --> closed_unrepaired: close_repair_unrepaired
    delivered --> [*]
    closed_unrepaired --> [*]
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `received` | `create_repair_ticket` | `repairs.intake` | عميل مرتبط. قائمة الفحص المطلوبة مكتملة. قبول الشروط بنسختها | `repair_tickets`، `repair_events`، `repair_secrets`، `attachments`، `repair_links` (رمز صفحة التتبع) |
| `received` | `diagnosing` | `move_repair` | `repairs.diagnose` | — | `repair_events` |
| `received`، `diagnosing`، `approved`، `waiting_parts`، `in_repair` | `awaiting_approval` | `set_repair_estimate` | `repairs.diagnose` | من `approved` فما بعد: التقدير الجديد يختلف عن المعتمد | `repair_estimates` (نسخة جديدة)، `repair_estimate_lines`، `outbox` إن طُلب الإرسال |
| `awaiting_approval` | `approved` أو `declined` | `record_repair_decision` | `repairs.intake` | القرار على آخر نسخة تقدير. دليل: توقيع، أو حضور مع اسم الموظف | `repair_approvals` (القناة، والدليل، والوقت، والنسخة)، حجز قطع التقدير في `repair_parts` و`stock_levels.reserved` |
| `awaiting_approval` | `approved` أو `declined` | `public_respond_repair_estimate` | العميل برمز الرابط | الرمز صالح، والنسخة آخر نسخة | كالسابق، والقناة `link` |
| `approved` | `in_repair` | `start_repair` | `repairs.work` ومسند إليه | موافقة مسجلة على آخر تقدير (الثابت 14). القطع المحجوزة متاحة | `repair_events`، `started_at` |
| `approved`، `in_repair` | `waiting_parts` | `move_repair` | `repairs.work` | — | `repair_events` |
| `waiting_parts` | `in_repair` | `move_repair` | `repairs.work` | الشرط نفسه في `start_repair` | `repair_events` |
| `in_repair` | `qc` | `move_repair` | `repairs.work` | — | `repair_events` |
| `qc` | `ready` أو `in_repair` | `record_repair_qc` | `repairs.qc` | قائمة فحص الجودة | `repair_events`، معاينة رسالة «جاهز»، و`outbox` إن طُلب الإرسال |
| `ready` | `delivered` | `deliver_repair` (تصفية) | `repairs.deliver` | الدفعات = المستحق بعد خصم العربون | فاتورة 388 تخصم كل 386، استهلاك القطع (`stock_movements`، `line_costs`)، `warranties`، حذف `repair_secrets`، النقاط |
| `received` حتى `in_repair`، و`declined` | `closed_unrepaired` | `close_repair_unrepaired` (تصفية) | `repairs.deliver` | السبب: `declined` أو `unrepairable` أو `customer_withdrew` أو `abandoned` | تحرير القطع، رسم فحص اختياري بفاتورة 388 تخصم العربون، رد الفائض بـ381، حذف `repair_secrets` |

**تذكرة الضمان:** `create_repair_ticket` بـ`warranty_of_ticket_id` أو `warranty_of_unit_id`. تمر بالمسار نفسه، وتقديرها صفر، وموافقتها مسجلة أيضًا.

### 3.6 التحويل بين الفروع

**المبدأ:** المنقول لا يُباع قبل استلامه. وحداته `in_transfer`، وكميته في `in_transit` لا في `on_hand`.

```mermaid
stateDiagram-v2
    [*] --> draft: create_transfer
    draft --> draft: update_transfer
    draft --> canceled: cancel_transfer
    draft --> shipped: ship_transfer
    shipped --> received: receive_transfer (all)
    shipped --> received_partial: receive_transfer (missing lines)
    received_partial --> received_partial: receive_transfer (late items)
    received_partial --> received: receive_transfer / resolve_transfer_discrepancy
    received --> [*]
    canceled --> [*]
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `draft` | `create_transfer` | `transfers.create` | فرعان مختلفان فعّالان ضمن الحصة | `transfers`، `transfer_lines`. لا أثر على المخزون |
| `draft` | `draft` | `update_transfer` | `transfers.create` | — | الأسطر |
| `draft` | `canceled` | `cancel_transfer` | `transfers.create` | — | لا شيء |
| `draft` | `shipped` | `ship_transfer` | `transfers.ship` في المصدر | كل وحدة `in_stock` في المصدر. الكمية متاحة | الوحدات `in_transfer`، `stock_movements` (المصدر إلى الطريق)، `unit_events` |
| `shipped`، `received_partial` | `received` أو `received_partial` | `receive_transfer` | `transfers.receive` في الوجهة | كل وحدة ممسوحة من أسطر التحويل (`transfer_unit_unexpected`) | الوحدات `in_stock` في الوجهة، `stock_movements` (الطريق إلى الوجهة). الناقص يبقى `in_transfer` |
| `received_partial` | `received` | `resolve_transfer_discrepancy` | `inventory.adjust` | لكل ناقص: `found` (يُستلم) أو `lost` بمرفق | `lost`: الوحدة `written_off`، و`stock_adjustments` بسبب `lost_in_transit` |

### 3.7 أمر الشراء وفاتورة المورد

**أمر الشراء:** حالة الاستلام في `purchase_orders.status`. وحالة الفوترة محسوبة في `billing_status`: `not_billed`، أو `partially_billed`، أو `billed`.

```mermaid
stateDiagram-v2
    [*] --> draft: create_purchase_order
    draft --> draft: update_purchase_order
    draft --> sent: send_purchase_order
    draft --> canceled: cancel_purchase_order
    sent --> canceled: cancel_purchase_order (nothing received)
    sent --> partially_received: receive_goods (part)
    sent --> received: receive_goods (rest)
    partially_received --> partially_received: receive_goods (part)
    partially_received --> received: receive_goods (rest)
    partially_received --> closed: close_purchase_order (short-close)
    received --> closed: computed (fully billed)
    closed --> [*]
    canceled --> [*]
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `draft` | `create_purchase_order` | `purchasing.order` | مورد فعّال | `purchase_orders`، `purchase_order_lines` |
| `draft` | `draft` | `update_purchase_order` | `purchasing.order` | — | الأسطر |
| `draft` | `sent` | `send_purchase_order` | `purchasing.order` | سطر واحد على الأقل | `sent_at`. لا أثر على المخزون |
| `draft`، `sent` | `canceled` | `cancel_purchase_order` | `purchasing.order` | لا استلام عليه | — |
| `sent`، `partially_received` | `partially_received` أو `received` | `receive_goods` | `inventory.receive` | لكل سطر: المستلم ≤ المطلوب، وما زاد بموافقة. IMEI لكل وحدة متسلسلة | `goods_receipts`، `goods_receipt_lines`، `device_units`، `unit_costs`، `stock_movements`، `variant_costs`، `unit_events` |
| `partially_received` | `closed` | `close_purchase_order` | `purchasing.order` | — | الباقي غير المستلم يُلغى |
| `received` | `closed` | محسوب | — | كل المستلم مفوتر | — |

**فاتورة المورد:** مستند المورد لا مستندنا، فلا يمر بـZATCA. تُرحَّل عند تسجيلها ولا تُعدَّل. تصحيحها بإشعار من المورد (`record_supplier_credit`). حالة دفعها محسوبة.

```mermaid
stateDiagram-v2
    [*] --> posted: record_supplier_bill
    state posted {
        [*] --> unpaid
        unpaid --> partially_paid: record_supplier_payment (part)
        unpaid --> paid: record_supplier_payment (rest)
        partially_paid --> paid: record_supplier_payment (rest)
    }
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `posted` | `record_supplier_bill` | `purchasing.bill` | الكمية المفوترة ≤ المستلم غير المفوتر (مطابقة ثلاثية) | `supplier_bills`، `supplier_bill_lines`، فرق السعر يعيد تقييم `variant_costs` و`unit_costs` للمتبقي في المخزون |
| `unpaid`، `partially_paid` | `partially_paid` أو `paid` | `record_supplier_payment` | `purchasing.pay` | الدفعة ≤ الرصيد المستحق | `supplier_payments`، `supplier_payment_allocations`، و`cash_movements` إن دُفعت من الدرج |

**رصيد المورد محسوب:** الفواتير، ناقص الدفعات، ناقص إشعاراته الدائنة. ولا يُخزَّن.

### 3.8 الجرد

**المبدأ:** الجرد يسجّل الفرق ولا يستبدل الكمية (الثابت 3). المتوقع لقطة عند البدء، والفرق يُحسب عند الإرسال هكذا:

```text
variance = counted - (snapshot_expected + net_movements_since_snapshot)
```

فلا يضيع بيع وقع أثناء الجرد. والمتوقع بين القوسين هو `on_hand` في الفرع لحظة الإرسال، فيُقرأ منه مباشرة.

**العدّ:**
- **الصنف الكمّي:** لكل عادّ عدده، وعدّه الجديد يحل محل عدّه السابق، ومعدود السطر مجموع العادّين. سطر لم يعدّه أحد معدوده صفر.
- **المتسلسل:** يُمسح ولا يُعدّ (`scan_required`)، بالـIMEI أو بالرقم التسلسلي للأجهزة التي لا IMEI لها. والمسح المكرر يُحسب مرة. عند الإرسال:
  - **المفقود:** أجهزة السطر في الفرع (`in_stock` أو `reserved`) التي لم تُمسح.
  - **المعثور عليه:** أجهزة السطر `written_off` التي مُسحت، فتعود للمخزون عند الاعتماد.
  - **المعدود** = المتوقع − المفقود + المعثور عليه.
  - **غير المتوقع:** رمز لا جهاز له في المحل، أو جهاز من نوع خارج الجرد، أو جهاز في فرع آخر أو مبيع أو في الحجر. يُعرض ولا يُحرَّك.
- **العدّ الأعمى** (الافتراضي): المتوقع والفرق والمفقود والقيمة لا تظهر لمن لا يملك `stocktake.apply` حتى يُعتمد الجرد.
  - يخفيها من شاشة الجرد وحدها (`get_stocktake` و`list_stocktakes`). أما الكمية في الفرع فتظهر في `get_stock_levels` لمن يملك `inventory.view`، وفي `list_products` لمن يملك `catalog.view`، والكاشير يملك الاثنتين.
  - فالعدّ الأعمى تمامًا يحتاج عادًّا بلا الصلاحيتين، بدور مخصص.

```mermaid
stateDiagram-v2
    [*] --> counting: start_stocktake
    counting --> counting: record_stocktake_counts
    counting --> submitted: submit_stocktake
    submitted --> counting: reopen_stocktake
    submitted --> applied: apply_stocktake
    counting --> canceled: cancel_stocktake
    submitted --> canceled: cancel_stocktake
    applied --> [*]
    canceled --> [*]
```

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `counting` | `start_stocktake` | `stocktake.count` | لا جرد مفتوح يتقاطع نطاقه في الفرع (`stocktake_in_progress`) | `stocktakes` (النطاق، والعدّ الأعمى، ووقت اللقطة)، `stocktake_lines` (المتوقع) |
| `counting` | `counting` | `record_stocktake_counts` | `stocktake.count` | الـIMEI الممسوح من النطاق، أو يُسجَّل «غير متوقع» | `stocktake_counts` (عدد كل عادّ)، `stocktake_scans` (الرمز، ومن مسح، ومتى) |
| `counting` | `submitted` | `submit_stocktake` | `stocktake.count` | — | حساب الفروق في `stocktake_lines`. صارت ظاهرة لمن يملك `stocktake.apply` |
| `submitted` | `counting` | `reopen_stocktake` | `stocktake.apply` | — | تُمحى النتائج، ويبقى العدّ والمسح |
| `submitted` | `applied` | `apply_stocktake` | `stocktake.apply` | لكل فرق سبب. المفقود المتسلسل بسبب `lost` أو `stolen` يحتاج مرفقًا. الأجهزة ما زالت حيث رآها الإرسال | `stock_movements` لكل فرق، الوحدات المفقودة `written_off`، الوحدات المعثور عليها تعود `in_stock` (`found`)، `stock_adjustments` (تسوية واحدة سببها `stocktake`)، `unit_events` |
| `counting`، `submitted` | `canceled` | `cancel_stocktake` | `stocktake.count` | سبب (`reason_required`) | لا أثر على المخزون |

### 3.9 وحدة الجهاز

**الحالات:**
- **`in_stock`:** في الفرع، قابلة للبيع.
- **`reserved`:** محجوزة لطلب متجر.
- **`sold`:** مبيعة.
- **`in_repair`:** تجديد مستعمل يملكه المحل، أو إصلاح جهاز للمحل.
- **`in_transfer`:** في الطريق بين فرعين.
- **`faulty`:** حجر لمرتجع معيب أو جهاز ينتظر قرارًا.
- **`returned_to_supplier`:** عند المورد.
- **`written_off`:** مفقود، أو مسروق، أو تالف، أو مُتلف.

**ما ليس وحدة:** جهاز العميل في الصيانة ليس وحدة، فهو بيانات في التذكرة. وإن كان المحل باعه، ارتبطت التذكرة بوحدته.

```mermaid
stateDiagram-v2
    [*] --> in_stock: receive_goods / accept_trade_in / complete_sale (trade_in) / import_batch
    [*] --> in_repair: accept_trade_in (needs refurb)
    in_stock --> sold: complete_sale / ship_order / complete_order
    in_stock --> reserved: public_place_order (listed unit) / prepare_order
    reserved --> sold: ship_order / complete_order
    reserved --> in_stock: cancel_order / computed expiry
    in_stock --> in_transfer: ship_transfer
    in_transfer --> in_stock: receive_transfer
    in_transfer --> written_off: resolve_transfer_discrepancy (lost)
    sold --> in_stock: create_return (restock) / accept_trade_in (bought back)
    sold --> faulty: create_return (faulty)
    in_stock --> in_repair: start_refurbishment
    faulty --> in_repair: start_refurbishment
    in_repair --> in_stock: finish_refurbishment
    in_stock --> faulty: adjust_stock (mark_faulty)
    faulty --> in_stock: adjust_stock (cleared)
    in_stock --> returned_to_supplier: create_supplier_return
    faulty --> returned_to_supplier: create_supplier_return
    returned_to_supplier --> in_stock: receive_goods (rma_return)
    in_stock --> written_off: adjust_stock / apply_stocktake
    faulty --> written_off: adjust_stock
    written_off --> in_stock: adjust_stock (found) / apply_stocktake (found)
```

| من | إلى | الأمر | الشرط والآثار |
|---|---|---|---|
| — | `in_stock` أو `in_repair` | `receive_goods`، `accept_trade_in`، `complete_sale`، `import_batch` | IMEI صالح وفريد في المحل (الثابت 1). تكلفة الاقتناء في `unit_costs`، و`unit_events` (`received` أو `bought_from_customer`) |
| `sold` | `in_stock` | `accept_trade_in`، `complete_sale` | جهاز باعه المحل يعود بالشراء من العميل: الصف نفسه، واقتناء جديد بتكلفته بعينه، و`condition = 'used'` |
| `in_stock` | `sold` | `complete_sale` | تحديث مشروط بـ`in_stock` والفرع، ثم مطابقة الصفوف (الثابت 1). `cost_at_sale` من المتوسط للجديد، ومن الوحدة للمستعمل |
| `in_stock` | `reserved` ثم `sold` أو `in_stock` | أوامر المتجر | انظر 3.3 |
| `in_stock` | `in_transfer` ثم `in_stock` أو `written_off` | أوامر التحويل | انظر 3.6 |
| `sold` | `in_stock` أو `faulty` | `create_return` | الـIMEI المعاد يطابق المبيع (`imei_mismatch`). التصرف: `restock`، أو `restock_as_used`، أو `faulty` |
| `in_stock`، `faulty` | `in_repair` ثم `in_stock` | `start_refurbishment`، `finish_refurbishment` | للمستعمل والمجدد. القطع المستهلكة تُضاف إلى تكلفته. الدرجة والسعر الجديدان عند الإنهاء |
| `in_stock`، `faulty` | `returned_to_supplier` | `create_supplier_return` | سطر مرتجع للمورد. تُخصم من المخزون بتكلفتها |
| `returned_to_supplier` | `in_stock` | `receive_goods` بـ`rma_return_id` | المورد أصلح الجهاز وأعاده |
| `in_stock`، `faulty` | `written_off` | `adjust_stock`، `apply_stocktake` | سبب. `lost` و`stolen` بمرفق (`evidence_required`). الوحدة في فرع الطلب (`unit_wrong_branch`) |
| `written_off` | `in_stock` | `adjust_stock` (`found`)، `apply_stocktake` | بموافقة `inventory.adjust`، و`unit_events`. تعود في الفرع الذي وُجدت فيه: فرع الطلب، أو فرع الجرد |
| `in_stock`، `faulty` | `faulty` أو `in_stock` | `adjust_stock` (`mark_faulty` أو `cleared`) | — |

**كل انتقال** يكتب صفًا في `unit_events` (النوع، ومن وإلى، والفرع، والمستند، والفاعل، والوقت، وتغيّر التكلفة)، ومنه تُبنى «سيرة الجهاز».

### 3.10 اشتراك الإضافة، والباقة مثلها

```mermaid
stateDiagram-v2
    [*] --> trialing: create_shop (trial, 14 days)
    [*] --> active: add_addon (prorated) / billing_apply (paid)
    trialing --> active: billing_apply (first charge paid)
    trialing --> canceled: cancel_addon (during trial, immediate)
    trialing --> lapsed: computed (trial ended, not kept)
    active --> active: billing_apply (renewed: period advances)
    active --> past_due: billing_apply (charge failed) / computed (period ended, no renewal)
    past_due --> active: billing_apply (paid)
    past_due --> lapsed: computed (clock_now >= grace_ends_at)
    active --> canceled: computed (cancel_at_period_end and period ended)
    lapsed --> active: start_checkout then billing_apply (paid)
    canceled --> trialing: add_addon (within the shop trial)
    canceled --> active: add_addon
    canceled --> [*]
```

**الأعلام والأوقات:**
- `cancel_at_period_end` يضبطه `cancel_addon`، ويلغيه `resume_addon` قبل نهاية الدورة.
- `grace_ends_at` = `current_period_end` + 7 أيام. ويساوي `current_period_end` إن كان الإلغاء مطلوبًا.
- `trial_used` لا يعود `false` أبدًا.
- `lapsed` و`past_due` المحسوبة لا تحتاج أمرًا. الاستحقاق يتبع الوقت (القسم 1.9).

| من | إلى | الأمر | من | الشرط | الآثار |
|---|---|---|---|---|---|
| — | `trialing` | `create_shop` | المستخدم المنشئ | — | الباقة وإضافات التشغيل الأربع: `trial_ends_at` = الإنشاء + 14 يومًا، و`trial_used = true` |
| `canceled` | `trialing` | `add_addon` | `billing.manage` | داخل تجربة المحل | يعود حتى `trial_ends_at` نفسه، بلا دفع |
| — أو `canceled` | `active` | `add_addon` | `billing.manage` | بعد التجربة. بطاقة محفوظة، أو دفع محاكى في الديمو. طلب تجربة لإضافة جُرّبت يُرفض (`trial_already_used`) | المبلغ النسبي (2.2) في `subscription_invoices`، ومحاولة الخصم، والتفعيل فورًا. فشل الخصم ينقله إلى `past_due` |
| `trialing` | `active` | `billing_apply` | `service_role` | حدث دفع ناجح | `current_period_end`، `grace_ends_at`، فاتورة اشتراك ممتثلة |
| `active` | `active` | `billing_apply` (تجديد) | `service_role` | — | تتقدم الدورة. الكمية المؤجلة تسري |
| `active` | `past_due` | `billing_apply` (فشل) | `service_role` | — | `status = 'past_due'`، رابط دفع للمالك |
| `past_due`، `lapsed` | `active` | `billing_apply` | `service_role` | دفع ناجح | دورة جديدة، والاستحقاق يعود فورًا |
| `active` | (إلغاء مؤجل) | `cancel_addon` | `billing.manage` | — | `cancel_at_period_end = true`، و`grace_ends_at = current_period_end` |
| (إلغاء مؤجل) | `active` | `resume_addon` | `billing.manage` | قبل نهاية الدورة | يُعاد العلم والمهلة |
| `trialing` | `canceled` | `cancel_addon` | `billing.manage` | — | `status = 'canceled'` فورًا |
| `active` | (كمية أكبر أو أصغر) | `change_addon_quantity` | `billing.manage` | للإنقاص: لا تحت المستخدم (`addon_quantity_below_usage`) | الزيادة فورًا بمبلغ نسبي. الإنقاص في نهاية الدورة (`pending_quantity`) |

**الباقة نفسها** على الآلة ذاتها: `cancel_subscription` و`resume_subscription` بدل أوامر الإضافة. انتهاؤها يضع المحل في وضع القراءة (1.9).

**ترتيب أحداث الفوترة:** المزود قد يرسل الأحداث بغير ترتيب وقوعها، ويعيد إرسالها. `billing_apply` يقفل صف اشتراك المحل أولًا، فأحداث المحل الواحد تمر واحدًا بعد آخر، ثم:
- **لا تعود نهاية إلى الوراء:** دفعٌ متأخر لدورة أقدم يُصدر فاتورته، ولا يغيّر `current_period_end` ولا دورة الإضافة إن كانت أحدث منه. و`grace_ends_at` تأخذ الأبعد (`greatest`) دائمًا.
- **الاسترداد قبل الدفع:** يُرفض بـ`billing_event_early` ولا يُسجَّل، فتعيد خدمة الفوترة إرساله بعد وصول الدفع. ولا يُحفظ ليُطبَّق لاحقًا، لأن الخدمة تملك طابور الإعادة.
- **الحدث المكرر:** رقمه نفسه للمحل والفاتورة نفسيهما يعيد `duplicate: true` بلا أثر. ورقمه نفسه لمحل أو فاتورة أخرى خطأ من المزود: `billing_event_invalid` بالسبب `duplicate_event`.

---

## 4. النقاط

**صياغة كل نقطة:**
- **العنوان:** الاسم، ثم النوع («أمر · idempotent»، أو «استعلام · بلا أثر»، أو «عام»، أو «خدمة»، أو «ديمو»).
- **السطر الأول:** الغرض.
- **من:** صلاحية الأمر. أدوارها الافتراضية في القسم 2.3، والمالك يملكها دائمًا.
- **الميزة:** «الباقة» تعني أن النقطة تحتاج الباقة وحدها (وضع المحل).
- **in/out:** المدخلات والمخرجات بصيغة TypeScript. الحقل بعلامة `?` اختياري، وما عداه إلزامي. القيود في التعليق. حقول الغلاف (1.2) مفهومة ضمنًا.
- **الأخطاء:** الخاصة بالنقطة وحدها. العامة في 2.4.
- **الشروط والآثار والثوابت:** للأوامر. «الآثار» تذكر الجداول والدفاتر التي تتغير (1.14)، و`audit_events` تُكتب في كل أمر فلا تتكرر.
- **الاستعلام:** بلا آثار ولا مفتاح، وتسري عليه قواعد الوصول. أعمدة التكلفة فيه `null` لمن لا يملك `cost.view` (الثابت 12).

### M0: الإطار والوصول والإضافات

#### `api.create_shop` · أمر · idempotent
ينشئ محلًا بعد التسجيل، بتجربة 14 يومًا، ويجعل المنشئ مالكه.
- **من:** أي مستخدم مسجّل (لا `shop_id` في الغلاف) · **الميزة:** — · **الثوابت:** 11، 13
```ts
in:  { trade_name: string, legal_name?: string, vat_registered: boolean,
       vat_number?: string /* required if vat_registered */, cr_number?: string,
       address?: Address, phone?: string,
       branch: { name: string, code?: string /* default 'B01' */, address?: Address } }
out: { shop_id: uuid, branch_id: uuid, member_id: uuid, trial_ends_at: ts }
```
- **الأخطاء:** `vat_number_invalid`، `cr_number_invalid`، `national_address_invalid`، `phone_invalid`، `branch_code_taken` (`WEB` محجوز لوحدة المتجر)، `quota_exceeded` (`{ quota: 'unpaid_shops', limit: 3 }`، D28).
- **حدود الإنشاء (D28):** يملك المستخدم 3 محلات بلا دفع ناجح على الأكثر. المحل الذي له فاتورة اشتراك `paid` لا يُعدّ، والعضوية في محل غيره لا تُعدّ. ويُعدّ تحت قفل استشاري باسم المستخدم، فلا يتجاوز الحدَّ طلبان متزامنان (1.11).
- **الآثار:**
  - المحل: `shops`، و`branches` (الترتيب 1)، و`issuing_units` (وحدة الفرع برمزه، `B01` افتراضيًا، و`WEB`)، و`registers` (درج واحد)، و`doc_counters`، و`shop_settings` بالقيم الافتراضية.
  - الأدوار: `roles` و`role_permissions`، نسخة للمحل من الأدوار النظامية الخمسة بمفاتيحها (2.3). لا تُعدَّل (`system_role_readonly`).
  - العضوية: `memberships` (مالك، كل الفروع).
  - الاشتراك: `shop_subscription` و`shop_addons` (`trialing`، انظر 3.10).
  - رصيد التجربة: 50 رصيدًا في `message_credit_ledger` بالسبب `trial_grant`، من `addons.trial_credits` لإضافة الرسائل ([`pricing.md`](pricing.md)، والقسم 5). لأول محل يملكه المستخدم فقط (D28).
  - في الديمو: ملف الديمو يضيف بمشغّل (trigger) الشخصيات الأربع إلى كل محل تنشئه شخصية المالك، وأول محل يصير محل الديمو (سيناريو `empty` يبدأ بلا محل). المحل الثاني لا يأخذ مكانه.

#### `api.update_shop_profile` · أمر · idempotent
يعدّل بيانات المحل النظامية التي تظهر على الفاتورة.
- **من:** `shop.settings` · **الميزة:** الباقة · **الثوابت:** 4
```ts
in:  { version: int, trade_name?: string, legal_name?: string, vat_registered?: boolean,
       vat_number?: string, cr_number?: string, address?: Address, phone?: string,
       email?: string, logo_attachment_id?: uuid }
out: { shop: ShopProfile, version: int }
```
- **الأخطاء:** `vat_number_invalid`، `cr_number_invalid`، `national_address_invalid`، `phone_invalid`، `version_conflict`.
- **الشروط:** المستندات المُصدَرة لا تتأثر، فكل مستند يحمل لقطة البائع لحظة إصداره.
- **الآثار:** `shops`. تغيير الرقم الضريبي يعيد وحدات الإصدار إلى `not_onboarded` (يتطلب ربطًا جديدًا في المرحلة 6).

#### `api.update_settings` · أمر · idempotent
يعدّل قسمًا واحدًا من إعدادات المحل.
- **من:** `shop.settings` · **الميزة:** بحسب القسم · **الثوابت:** 11
```ts
in:  { section: 'sales'|'shifts'|'returns'|'warranty'|'receipt'|'repairs'|'loyalty_display',
       values: object /* per-section schema */, version: int }
out: { section: string, values: object, version: int }
```
**الأقسام وقيمها الافتراضية:**

| القسم | الحقول |
|---|---|
| `sales` | `prices_include_vat` (true)، `require_customer_for_standard` (true) |
| `shifts` | `shift_variance_tolerance` (0)، `float_policy` (`carry` أو `empty`) |
| `returns` | `return_window_days` (7)، `refund_default` (`original_tender`) |
| `warranty` | `new_months` (24)، `used_months` (12)، `repair_months` (12) |
| `receipt` | `paper` (`80mm` أو `a4`)، `language` (`ar` أو `ar_en`)، `footer`، `show_logo` |
| `repairs` | `terms_text`، `terms_version` (للقراءة)، `intake_checklist`، `qc_checklist`، `abandon_notice_days` (30). الميزة `repairs` |
| `loyalty_display` | `show_points_on_receipt` (true). الميزة `loyalty` |

- **الأخطاء:** `version_conflict`.
- **الشروط:** القيم المرسلة تُدمج في القسم، وما لم يُرسل يبقى. `terms_version` للقراءة: إرساله يُرفض بـ`validation_failed` (القاعدة `read_only`)، والقاعدة وحدها ترفعه.
- **الآثار:** `shop_settings`. تغيير `terms_text` يرفع `terms_version`.

#### `api.create_role` · أمر · idempotent
ينشئ دورًا مخصصًا، فارغًا أو منسوخًا من دور.
- **من:** `roles.manage` · **الميزة:** `team` · **الثوابت:** 11
```ts
in:  { name: string, copy_from_role_id?: uuid,
       permissions: { key: string, mode: 'allow'|'approval', limit?: int }[] }
out: { role_id: uuid }
```
- **الأخطاء:** `role_name_taken` (أسماء الأدوار النظامية محجوزة أيضًا)، `role_permission_forbidden`.
- **الشروط:** مع `copy_from_role_id` يبدأ الدور بصلاحيات ذلك الدور، ثم تضيف `permissions` مفاتيح أو تغيّر وضعها وحدها. ودور المالك لا يُنسخ (`validation_failed`، القاعدة `owner_role`). و`approval` على مفتاح لا يقبل الموافقة يُرفض (`validation_failed`، القاعدة `not_supported`، 2.3)، ومثله `limit` على مفتاح بلا حد.
- **الآثار:** `roles`، `role_permissions`.

#### `api.update_role` · أمر · idempotent
يعدّل اسم الدور المخصص أو صلاحياته.
- **من:** `roles.manage` · **الميزة:** `team` · **الثوابت:** 11
```ts
in:  { role_id: uuid, version: int, name?: string,
       permissions?: { key: string, mode: 'allow'|'approval', limit?: int }[] }
out: { role_id: uuid, version: int, affected_members: int }
```
- **الأخطاء:** `system_role_readonly`، `role_name_taken`، `role_permission_forbidden`، `version_conflict`.
- **الآثار:** `role_permissions`، و`memberships.perm_version + 1` لأعضائه.

#### `api.delete_role` · أمر · idempotent
يحذف دورًا مخصصًا لا عضو عليه.
- **من:** `roles.manage` · **الميزة:** `team` · **الثوابت:** 11
```ts
in:  { role_id: uuid }
out: { deleted: true }
```
- **الأخطاء:** `system_role_readonly`، `role_in_use`.
- **الآثار:** `roles`، `role_permissions`.

#### `api.create_attachment` · أمر · idempotent
يسجّل ملفًا رُفع إلى التخزين ويربطه بكيان.
- **من:** صلاحية كتابة الكيان المرتبط · **الميزة:** ميزة الكيان · **الثوابت:** 13، 15
```ts
in:  { kind: 'photo'|'evidence'|'signature'|'document'|'logo',
       entity_type: 'product'|'unit'|'repair_ticket'|'trade_in'|'stock_adjustment'|'cash_movement'|'expense'|'shop',
       entity_id?: uuid, storage_path: string, sha256: string, mime: string, bytes: int /* <= 10 MB */ }
out: { attachment_id: uuid }
```
- **الأخطاء:** `id_image_forbidden` (النوع `id_document` غير موجود أصلًا، وكل محاولة لوسم ملف بأنه هوية تُرفض)، و`validation_failed` (`storage_path` بالقاعدة `format`)، و`subscription_read_only` (في وضع القراءة، لغير توقيع التسليم)، و`branch_not_allowed` (مستند في فرع ليس من فروع العضو).
- **الصلاحية والميزة بحسب الكيان:**

  | `entity_type` | الميزة | الصلاحية |
  |---|---|---|
  | `shop` | الباقة | `shop.settings` |
  | `product`، `unit` | `inventory` | `catalog.manage` |
  | `stock_adjustment` | `inventory` | `inventory.adjust` |
  | `cash_movement` (M2) | `pos` | `shift.cash_move` بأي حد، فحده يُفحص على المبلغ في `record_cash_movement` |
  | `repair_ticket` | `repairs`، وللتوقيع يكفي أنه استحقها يومًا («تصفية») | `repairs.intake` |
  | `trade_in` | `trade_in` | `trade_in.create` |
  | `expense` | `accounting` | `expenses.manage` |

- **الشروط:** `entity_id` كيان من المحل نفسه (الثابت 13)، وإلا `not_found`. كيانات الوحدات التي لم تُبنَ بعد لا يوجد منها شيء، فتعيد `not_found` حتى تصل وحدتها.
- **الفرع (2.3):** مستند الفرع (`stock_adjustment`، و`cash_movement`، ولاحقًا `repair_ticket` و`trade_in` و`expense`) يقبل الملف من أعضاء فرعه وحدهم (`branch_not_allowed`)، ويحمل المرفق فرعه فلا يقرؤه غيرهم. ومرفق المحل (`product`، و`unit`، و`shop`) بلا فرع. والملف المرفوع قبل مستنده بلا فرع، ولا يربطه بمستند إلا أمر ممن رفعه، فيأخذ فرع المستند. و`storage_path` في مجلد المحل: يبدأ بـ`<shop_id>/`، ثم مقاطع من الحروف اللاتينية والأرقام و`.` و`_` و`-`، يبدأ كل منها بحرف أو رقم، وحتى 300 حرف. فلا مخطط، ولا `..`، ولا `\`، ولا `%`، ولا `:`، ولا مجلد محل آخر، لأن المسار يعود للأعضاء (`logo_url`) ويُسلَّم لواجهة التخزين. والجدول يفرض القاعدة نفسها (`attachments_path`)، فلا يتخطاها أمر لاحق يضيف مرفقًا.
- **وضع القراءة (1.9):** يُقبل توقيع العميل على تذكرة صيانة وحده (`kind = 'signature'`، `entity_type = 'repair_ticket'`)، لأن التسليم والإغلاق يحتاجانه.
- **الآثار:** `attachments`. في الديمو يُحفظ الملف في IndexedDB.

#### `api.get_session` · استعلام · بلا أثر
كل ما تحتاجه الواجهة لتبني سجل الشاشات: العضويات، والصلاحيات، والاستحقاقات، ووضع المحل.
- **من:** أي مستخدم مسجّل · **الميزة:** — · **الثوابت:** 11
```ts
in:  { shop_id?: uuid }
out: { user: { id: uuid, name: string, phone: string | null },
       memberships: { shop_id: uuid, shop_name: string, role: string, branch_ids: uuid[] | 'all' }[],
       active?: { shop_id: uuid, member_id: uuid, role_id: uuid, perm_version: int,
         permissions: { key: string, mode: 'allow'|'approval', limit: int | null }[],
         features: { key: string, entitled: boolean, addon_key: string | null,
                     state: 'trialing'|'active'|'past_due'|'lapsed'|'canceled'|'base'|'none' }[],
         shop_mode: 'full'|'read_only', trial_ends_at: ts | null, grace_ends_at: ts | null,
         branches: { id: uuid, name: string, code: string, operable: boolean }[] } }
```
- **`state`:** `base` لميزات الباقة ولإضافة الرسائل (استهلاك بلا اشتراك، تتبع الباقة). و`none` لإضافة ليس لها صف في المحل. وغيرهما `effective_status` (1.9).
- **المحل النشط:** المطلوب بـ`shop_id`، وإلا المحل الوحيد للمستخدم. ولا `active` إن لم يتعيّن محل.
- **`user.name`:** من بيانات الدخول، وإلا الاسم الذي يعرفه به المحل. وفي الديمو كل شخصية مستخدم مستقل، فالجلسة جلسة الشخصية النشطة (قسم الديمو).
- **`memberships[].role`:** مفتاح الدور النظامي، أو اسم الدور المخصص.

#### `api.get_clock` · استعلام · بلا أثر
ساعة القاعدة كما تحتاجها الواجهة (1.8)، لتحسب منها «منذ 5 دقائق» و«اليوم» والعدّ التنازلي للتجربة والمهلة.
- **من:** أي مستخدم مسجّل · **الميزة:** —
```ts
in:  {}
out: { offset_ms: int /* added to the device clock */, frozen_at: ts | null /* time stands still here */ }
```
- **الآن في الواجهة:** `frozen_at` إن ضُبط، وإلا `Date.now() + offset_ms`.
- في الإنتاج `offset_ms = 0` و`frozen_at = null` دائمًا. وفي الديمو تغيّرهما `demo_set_clock` و`demo_reset`، فتعيد الواجهة قراءتهما بعدهما.

#### `api.get_shop` · استعلام · بلا أثر
ملف المحل، وإعداداته، وفروعه، وحالة وحدات إصداره.
- **من:** أي عضو · **الميزة:** الباقة
```ts
in:  {}
out: { profile: ShopProfile,
       settings: Record<string /* section */, { values: object, version: int /* update_settings asks for it */ }>,
       branches: BranchSummary[], issuing_units: { id: uuid, code: string, branch_id: uuid | null, egs_status: string }[] }
```

#### `api.list_roles` · استعلام · بلا أثر
الأدوار النظامية والمخصصة، بصلاحياتها وعدد أعضائها.
- **من:** `roles.manage` أو `team.manage` · **الميزة:** `team`
```ts
in:  {}
out: { roles: { id: uuid, key: 'manager'|'cashier'|'technician'|'accountant' | null /* null: custom */,
                name: string, is_system: boolean, version: int, member_count: int,
                permissions: { key: string, mode: string, limit: int | null }[] }[] }
```
- **الترتيب:** المدير، فالكاشير، فالفني، فالمحاسب، ثم المخصصة بالاسم. دور المالك لا يُعرض: لا يُسند لأحد، وله كل الصلاحيات.
- الواجهة تترجم الأدوار النظامية بمفتاحها، والمخصصة باسمها.

#### `api.get_permission_catalog` · استعلام · بلا أثر
كتالوج الصلاحيات (2.3) بأسمائه العربية، لمحرر الأدوار.
- **من:** `roles.manage` · **الميزة:** `team`
```ts
in:  {}
out: { permissions: { key: string, module: string, name_ar: string, name_en: string,
                      feature: string | null, owner_only: boolean, supports_limit: boolean,
                      supports_approval: boolean /* may take 'approval' (2.3, 1.6) */,
                      limit_unit: 'bp'|'money'|null /* the limit's unit, as in 2.3 */ }[] }
```

#### `api.list_addons` · استعلام · بلا أثر
كتالوج الإضافات وحالتها في المحل، واقتراح بحسب الاستخدام، مثل «أنشأت 12 تذكرة صيانة».
- **من:** أي عضو. الأسعار لمن يملك `billing.manage` وحده، ولغيره `null` · **الميزة:** —
```ts
in:  {}
out: { addons: { key: string, type: 'toggle'|'quantity'|'consumption', features: string[],
                 price_monthly: money | null /* before VAT */, price_monthly_with_vat: money | null,
                 effective_status: string | null, quantity: int,
                 trial_ends_at: ts | null, current_period_end: ts | null,
                 cancel_at_period_end: boolean, trial_used: boolean,
                 usage_hint: { metric: string, value: int } | null }[] }
```
- **`price_monthly_with_vat`:** السعر الشهري شاملًا ضريبة القيمة المضافة، محسوبًا كما تُجمع فواتير الاشتراك (`private.price_lines`، والسعر قبل الضريبة). فتعرض الواجهة السعرين ولا تحسب مالًا (D13). و`null` حيث `price_monthly` `null`: لمن لا يملك `billing.manage`، ولإضافة الرسائل (باقات تُشترى، لا اشتراك شهري).
- **`usage_hint` في M0:** `active_branches` لـ`extra_branch`، و`credit_balance` لـ`message_credits`، و`null` لغيرهما. كل وحدة تضيف مقياس إضافتها، مثل عدد تذاكر الصيانة في M4.
- `effective_status` بـ`null` لإضافة ليس لها صف في المحل. والباقة نفسها ليست في القائمة.

#### `api.get_monthly_bill` · استعلام · بلا أثر
الفاتورة الشهرية التقديرية: الباقة والإضافات والكميات والضريبة وموعد الخصم التالي.
- **من:** `billing.manage` · **الميزة:** —
```ts
in:  {}
out: { cycle: 'monthly'|'annual', lines: { key: string, quantity: int, amount: money }[],
       subtotal: money, vat: money, total: money, next_charge_at: ts | null,
       message_credits: int, prices_locked_until: ts | null }
```

#### `api.search_global` · استعلام · بلا أثر
بحث ⌘K والقارئ: IMEI أو رقم مستند أو جوال أو نص. يعيد ما يحق للعضو رؤيته وحده.
- **من:** أي عضو، وكل نتيجة بصلاحية نوعها · **الميزة:** الباقة، ونتائج الإضافات إن استُحقت يومًا · **الثوابت:** 12، 13
```ts
in:  { q: string /* >= 2 chars */, types?: ('unit'|'document'|'customer'|'product'|'repair'|'order')[] }
out: { results: { type: string, id: uuid, title: string, subtitle: string, status: string | null,
                  branch_id: uuid | null }[] }
```
- **`subtitle` و`status`:** `subtitle` نص للناس يُعرض كما هو، ولا يحمل رمزًا من رموز القاعدة أبدًا. و`status` رمز حالة النتيجة، يسمّيه التطبيق من كتالوجه، و`null` لنوع بلا حالة.
- **في M0:** لا شيء يُبحث فيه بعد، فتعيد `results: []` بعد التحقق من المدخلات. كل وحدة تضيف نوعها هنا بفحص صلاحيته.
- **من M1:**
  - `unit` لمن يملك `inventory.view`: جزء من الـIMEI أو الرقم التسلسلي، أربعة أحرف على الأقل. و`subtitle` الـIMEI (أو الرقم التسلسلي) واسم الفرع، مثل `352093124182253 · فرع العليا`، و`status` حالته (`UnitStatus`، 3.9).
  - `product` لمن يملك `catalog.view`: الاسم أو العلامة أو الموديل، أو الـSKU أو الباركود بتمامه. و`subtitle` العلامة والموديل، و`status` `null`.
  - عشر نتائج لكل نوع، والمطابقة التامة أولًا.
- **من M2:** `document` في محل فيه `pos`: جزء من رقم المستند، ثلاثة أحرف على الأقل، من المستندات التي يراها العضو في `list_sales_documents`، والأحدث بعد المطابقة التامة. و`subtitle` اسم فرعه، و`status` `zatca_status` كما في `DocumentSummary`: حالة آخر محاولة، و`not_applicable` للمحل غير المسجل في الضريبة.

### M1: الكتالوج والمخزون

#### `api.save_category` · أمر · idempotent
ينشئ تصنيفًا أو يعدّله.
- **من:** `catalog.manage` · **الميزة:** `inventory` · **الثوابت:** 13
```ts
in:  { category_id?: uuid, name: string, parent_id?: uuid }
out: { category_id: uuid }
```
- **الأخطاء:**
  - `not_found`: التصنيف أو أبوه ليس من المحل.
  - `validation_failed` (`parent_id`، القاعدة `cycle`): التصنيف لا يكون تحت نفسه.
- **الآثار:** `categories`.

#### `api.create_product` · أمر · idempotent
ينشئ صنفًا بأنواعه: جهاز، أو إكسسوار، أو قطعة، أو خدمة.
- **من:** `catalog.manage` · **الميزة:** `inventory` · **الثوابت:** 13
```ts
in:  { kind: 'device'|'accessory'|'part'|'service', name: string, brand?: string, model?: string,
       category_id?: uuid, tracking: 'serialized'|'quantity'|'none' /* device: serialized; service: none */,
       warranty_months?: int, tac_codes?: string[] /* 8 digits, for scan suggestions */,
       variants: { color?: string, storage?: string, region?: string, sku?: string, barcode?: string,
                   identity: 'imei'|'imei_dual'|'serial'|'none', price: money,
                   tax_category?: 'S'|'Z'|'E'|'O' /* default S */, reorder_point?: int }[] /* >= 1 */ }
out: { product_id: uuid, variant_ids: uuid[] }
```
- **الأخطاء:**
  - `sku_taken`، بالحقل `sku` أو `barcode`.
  - `amount_out_of_range`.
  - `not_found`: تصنيف ليس من المحل.
  - `validation_failed`: التتبع لا يناسب النوع (القاعدة `kind`)، أو الهوية لا تناسب التتبع (`tracking`)، أو نوعان بالصفات نفسها (`duplicate`).
- **الشروط:**
  - من نوع واحد إلى مئة.
  - رموز TAC ثمانية أرقام، خمسون على الأكثر، بلا تكرار.
- **الآثار:** `products`، `variants`، `variant_costs` (صفر)، `price_history`، `product_tac_codes`.

#### `api.update_product` · أمر · idempotent
يعدّل رأس الصنف.
- **من:** `catalog.manage` · **الميزة:** `inventory` · **الثوابت:** 2
```ts
in:  { product_id: uuid, version: int, name?: string, brand?: string, model?: string,
       category_id?: uuid, warranty_months?: int, tac_codes?: string[], tracking?: string }
out: { product_id: uuid, version: int }
```
- **الأخطاء:** `tracking_locked` (تغيير التتبع بعد أي حركة أو جهاز)، `version_conflict`، `not_found`.
- **تغيير التتبع** يعيد هوية أنواعه لتناسبه: `serial` للمتسلسل، و`none` لغيره.
- **الآثار:** `products`، و`product_tac_codes`، و`variants` إن تغيّر التتبع.

#### `api.save_variant` · أمر · idempotent
يضيف نوعًا لصنف، أو يعدّله ويغيّر سعره.
- **من:** `catalog.manage` · **الميزة:** `inventory` · **الثوابت:** 8
```ts
in:  { product_id: uuid, variant_id?: uuid, version?: int, color?: string, storage?: string,
       region?: string, sku?: string, barcode?: string, identity?: string, price?: money,
       tax_category?: string, reorder_point?: int }
out: { variant_id: uuid, version: int }
```
- **الأخطاء:** `sku_taken`، `tracking_locked` (تغيير `identity` بعد وجود وحدات)، `amount_out_of_range`، `version_conflict`، و`state_conflict` (نوع جديد لصنف مؤرشف).
- **الآثار:** `variants`، و`price_history` إن تغيّر السعر. السعر الجديد يسري على السلال التي تُسعَّر بعده فقط.

#### `api.archive_catalog_item` · أمر · idempotent
يؤرشف صنفًا أو نوعًا أو تصنيفًا، أو يعيده. لا حذف في الكتالوج.
- **من:** `catalog.manage` · **الميزة:** `inventory`
```ts
in:  { entity: 'product'|'variant'|'category', id: uuid, archived: boolean }
out: { archived: boolean }
```
- **الأخطاء:**
  - `catalog_item_in_use`، لما هو قيد الاستعمال:
    - الصنف أو النوع: عليه مخزون في أي دلو وأي فرع، أو جهاز ما زال المحل يملكه، أو سطر في جرد مفتوح، أو أمر شراء مفتوح (M5).
    - التصنيف: تحته صنف أو تصنيف غير مؤرشف.
  - `state_conflict`: إعادة نوع صنفُه مؤرشف، أو تصنيف أبوه مؤرشف.
- **الآثار:** `archived_at` على الكيان وحده. النوع الذي صنفه مؤرشف لا يُستلم ولا يُستورد (`state_conflict`).

#### `api.receive_goods` · أمر · idempotent
يستلم بضاعة بالمسح: من أمر شراء، أو بلا أمر، أو عودة جهاز من المورد. استلام جزئي مسموح.
- **من:** `inventory.receive` · **الميزة:** `inventory`، و`purchasing` إن ارتبط بأمر شراء أو مورد · **الثوابت:** 1، 2، 13
```ts
in:  { supplier_id?: uuid, purchase_order_id?: uuid, rma_return_id?: uuid, supplier_ref?: string,
       lines: { po_line_id?: uuid, variant_id: uuid,
                qty?: int /* quantity items */, unit_cost: money,
                units?: { imei1?: string, imei2?: string, serial_no?: string,
                          condition: 'new'|'open_box'|'used'|'refurbished', grade?: string,
                          price?: money /* used/refurbished/open_box only */,
                          supplier_warranty_until?: date }[] }[],
       approval?: Approval, note?: string }
out: { receipt_id: uuid, receipt_no: string, units: UnitSummary[],
       purchase_order_status?: string }
```
- **الأخطاء:** `imei_invalid`، `imei_duplicate`، `serial_duplicate`، `imei_required`، `receive_exceeds_ordered` (أو `approval_required`)، `amount_out_of_range`، و`state_conflict` (نوع مؤرشف).
- **الشروط:**
  - في فرع الطلب، فـ`branch_id` لازم.
  - أمر الشراء `sent` أو `partially_received`.
  - حتى يصل M5 يُرفض كل `supplier_id` و`purchase_order_id` و`rma_return_id` بـ`not_found`، بعد فحص ميزة `purchasing`.
  - عدد `units` يطابق الكمية في الأصناف المتسلسلة (`validation_failed`، القاعدة `units_count`)، و`qty` فيها اختياري.
  - الصنف الكمّي بلا `units`، والخدمة لا تُستلم (القاعدة `not_stocked`).
  - `identity = 'imei_dual'` يحتاج `imei2`، و`serial` يحتاج `serial_no`.
  - `price` للمفتوح والمستعمل والمجدّد وحدها (القاعدة `condition`)، والجديد يُباع بسعر نوعه.
  - 500 سطر و2000 جهاز على الأكثر.
- **التكلفة:**
  - الجديد يدخل المتوسط (1.11)، وغيره بتكلفته بعينه، وكل جهاز يحفظ تكلفة اقتنائه.
  - `units[].cost` `null` لمن لا يملك `cost.view`.
- **الآثار:**
  - الاستلام: `goods_receipts`، `goods_receipt_lines`.
  - الوحدات: `device_units` (`in_stock`)، `unit_costs`، `unit_events`.
  - المخزون: `stock_movements`، `stock_levels`.
  - التكلفة: `variant_costs` (المتوسط للجديد، 1.11)، و`purchase_order_lines.received_qty`.

#### `api.update_unit` · أمر · idempotent
يعدّل صفات جهاز في المخزون: الدرجة، والسعر للمستعمل، وصحة البطارية، والملاحظات.
- **من:** `catalog.manage` · **الميزة:** `inventory` · **الثوابت:** 1
```ts
in:  { unit_id: uuid, version: int, grade?: string, price?: money, battery_health_pct?: int,
       supplier_warranty_until?: date, notes?: string }
out: { unit: UnitSummary, version: int }
```
- **الأخطاء:**
  - `version_conflict`.
  - `state_conflict`: الوحدة `sold` أو `returned_to_supplier` أو `written_off`.
  - `validation_failed` (`price`، القاعدة `condition`): سعر لجهاز جديد.
- **الشروط:**
  - الوحدة ليست `sold` ولا `returned_to_supplier` ولا `written_off`.
  - **للمحل كله:** لا يُشترط فرع الجهاز، ولا أن يكون من فروع العضو (2.3)، لأن تسعير المستعمل وصفات الجهاز عمل كتالوج. فيعدّلها من يملك `catalog.manage` أينما كان الجهاز.
- **الآثار:** `device_units`، و`unit_events` (تغيّر السعر أو الدرجة).

#### `api.correct_unit_imei` · أمر · idempotent
يصحح IMEI أُدخل خطأ عند الاستلام.
- **من:** `inventory.adjust` · **الميزة:** `inventory` · **الثوابت:** 1
```ts
in:  { unit_id: uuid, imei1?: string, imei2?: string, serial_no?: string, reason: string }
out: { unit: UnitSummary }
```
- **الأخطاء:**
  - `imei_invalid`، `imei_duplicate`، `serial_duplicate`، `reason_required`.
  - `unit_wrong_branch`، و`unit_not_available` (ليست `in_stock`).
  - `state_conflict`: بيعت يومًا.
  - `validation_failed` (`imei1`، القاعدة `unchanged`): لا شيء تغيّر.
- **الشروط:**
  - الوحدة `in_stock` في فرع الطلب، ولم تُبع قط.
  - يأخذ قفل الـIMEI (1.11)، فيعود القديم حرًّا ويُحجز الجديد.
- **الآثار:** `device_units`، و`unit_events` (`imei_corrected` بالقيمتين القديمة والجديدة).

#### `api.adjust_stock` · أمر · idempotent
تسوية بمستند وسبب: تلف، أو فقد، أو سرقة، أو عثور، أو تصحيح، أو استخدام داخلي، أو حجر.
- **من:** `inventory.adjust` · **الميزة:** `inventory` · **الثوابت:** 2، 13
```ts
in:  { reason: 'damaged'|'lost'|'stolen'|'found'|'correction'|'internal_use'|'mark_faulty'|'cleared',
       lines: ({ variant_id: uuid, qty_delta: int /* != 0 */ } | { unit_id: uuid })[],
       attachment_ids?: uuid[], note?: string }
out: { adjustment_id: uuid, adjustment_no: string }
```
- **الأخطاء:**
  - `adjustment_reason_required`، `evidence_required` (`lost` و`stolen`)، `insufficient_stock`، `unit_not_available`، `unit_wrong_branch`.
  - `validation_failed`: إشارة لا تناسب السبب (`sign`)، أو سطر كمية لصنف متسلسل (`unit_required`)، أو `correction` لجهاز (`reason`)، أو سطر مكرر (`duplicate`).
- **الشروط:**
  - الوحدة في الفرع النشط، إلا في `found`: الجهاز المُتلف (`written_off`) يعود إلى فرع الطلب، حيث وُجد، أيًّا كان فرعه المسجل، ولو لم يكن من فروع العضو.
  - **إشارة الكمية:** سالبة في `damaged` و`lost` و`stolen` و`internal_use`، وموجبة في `found`، وبأيهما في `correction`. وموجبة في `mark_faulty` و`cleared`، وهما تنقلان الكمية بين `on_hand` و`faulty`.
  - `found` لوحدة `written_off` أو لكمية موجبة.
  - `mark_faulty` و`cleared` بين `in_stock` و`faulty`.
  - المرفقات من `create_attachment` لكيان `stock_adjustment`، بنوع `evidence` أو `photo` أو `document`، رفعها العضو نفسه. وكل مرفق لتسوية واحدة: ما استعملته تسوية أخرى، أو رفعه غيره، `not_found`. وتأخذ فرع التسوية (2.3).
- **التكلفة:** الكمية بالمتوسط القائم، والجهاز بتكلفته (1.11).
- **الآثار:** `stock_adjustments`، `stock_movements`، `stock_levels`، `device_units`، `unit_events`.

#### `api.start_stocktake` · أمر · idempotent
يبدأ جردًا بلقطة للمتوقع.
- **من:** `stocktake.count` · **الميزة:** `inventory` · **الثوابت:** 3
```ts
in:  { scope: { kind: 'all'|'category'|'brand'|'variants', ids?: string[] }, blind?: boolean /* default true */, note?: string }
out: { stocktake_id: uuid, stocktake_no: string, expected_lines: int }
```
- **الأخطاء:**
  - `stocktake_in_progress`، بمعرّف الجرد المفتوح ورقمه.
  - `not_found`: تصنيف أو نوع ليس من المحل.
  - `validation_failed` (`scope`، القاعدة `empty`): نطاق بلا أصناف.
- **النطاق:** الأصناف المخزّنة دون الخدمات.
  - `all` كلها، و`category` بما تحتها من تصنيفات، و`brand` بلا اعتبار لحالة الأحرف، و`variants` كما سُمّيت.
  - المؤرشف يدخل إن بقي له مخزون في الفرع، أو سُمّي في `variants`.
- في فرع الطلب، والمتوقع `on_hand` فيه لحظة البدء.
- **الآثار:** `stocktakes` (`counting`)، `stocktake_lines` (المتوقع ووقت اللقطة).

#### `api.record_stocktake_counts` · أمر · idempotent
يسجّل عدًّا: كميات الأصناف، وأجهزة ممسوحة بالـIMEI. يُستدعى مرارًا من أكثر من جهاز.
- **من:** `stocktake.count` · **الميزة:** `inventory` · **الثوابت:** 3
```ts
in:  { stocktake_id: uuid,
       counts?: { variant_id: uuid, qty: int /* >= 0, sets this counter's value */ }[] /* <= 2000 */,
       scans?: ({ imei: string } | { serial_no: string } /* devices with no IMEI */)[] /* <= 2000 */ }
out: { counted_lines: int /* lines counted or scanned so far */,
       unexpected: { imei: string | null, serial_no: string | null, unit_id: uuid | null }[] /* this call's scans */ }
```
- **الأخطاء:**
  - `imei_invalid`.
  - `validation_failed`: نوع خارج الجرد (`not_in_stocktake`)، أو عدّ لصنف متسلسل (`scan_required`).
- **الشروط:** الجرد `counting`، والعضو له وصول إلى فرعه. وقواعد العدّ والمسح في 3.8.
- **الآثار:** `stocktake_counts`، `stocktake_scans`.

#### `api.submit_stocktake` · أمر · idempotent
ينهي العدّ ويحسب الفروق.
- **من:** `stocktake.count` · **الميزة:** `inventory` · **الثوابت:** 3
```ts
in:  { stocktake_id: uuid }
out: { variances: int, missing_units: int, unexpected_units: int }
```
- المخرج أعداد لا كميات، فيراه العادّ الأعمى أيضًا.
- **الآثار:** `stocktakes` (`submitted`)، `stocktake_lines` (الفرق محسوبًا بالحركات منذ اللقطة، والأجهزة المفقودة والمعثور عليها، 3.8).

#### `api.reopen_stocktake` · أمر · idempotent
يعيد الجرد للعدّ قبل اعتماده.
- **من:** `stocktake.apply` · **الميزة:** `inventory`
```ts
in:  { stocktake_id: uuid }
out: { status: 'counting' }
```
- **الآثار:** `stocktakes`، و`stocktake_lines` (تُمحى النتائج، ويبقى العدّ والمسح).

#### `api.apply_stocktake` · أمر · idempotent
يعتمد الفروق حركاتِ تسوية بأسبابها.
- **من:** `stocktake.apply` · **الميزة:** `inventory` · **الثوابت:** 2، 3
```ts
in:  { stocktake_id: uuid,
       resolutions: { line_id: uuid, reason: 'lost'|'stolen'|'damaged'|'found'|'correction', attachment_ids?: uuid[] }[] }
out: { adjustment_id: uuid, adjustment_no: string, movements: int, value_delta: money | null /* null without cost.view */ }
```
- **الأخطاء:**
  - `adjustment_reason_required`، `evidence_required`.
  - `not_found`: سطر ليس من الجرد.
  - `insufficient_stock`: بِيع بعد الإرسال ما صار ناقصًا.
  - `state_conflict`: جهاز تغيّرت حالته منذ الإرسال، أو مفقود محجوز. يُعاد فتح الجرد ويُرسل ثانية.
  - `validation_failed`: سطر بلا فرق (`no_variance`)، أو سطر مكرر (`duplicate`)، أو سبب لا يناسب الإشارة (`sign`).
- **الشروط:**
  - الجرد `submitted`، ولكل فرق سبب.
  - السطر الذي ينقص (فرق سالب أو أجهزة مفقودة) سببه `lost` أو `stolen` أو `damaged` أو `correction`. والذي يزيد وحده سببه `found` أو `correction`.
  - `attachment_ids` كمرفقات `adjust_stock`: رفعها العضو نفسه، ولم تستعملها تسوية، وإلا `not_found`. وتأخذ فرع الجرد.
- **التسوية:** واحدة سببها `stocktake`، حتى بلا حركات، وكل حركة بسبب سطرها. الكمية بالمتوسط القائم، والجهاز بتكلفته.
- **الآثار:** `stock_adjustments`، `stock_movements`، `stock_levels`، `device_units` (`written_off` أو `in_stock`)، `unit_events`، `stocktakes` (`applied`).

#### `api.cancel_stocktake` · أمر · idempotent
يلغي جردًا لم يُعتمد.
- **من:** `stocktake.count` · **الميزة:** `inventory`
```ts
in:  { stocktake_id: uuid, reason: string }
out: { status: 'canceled' }
```
- **الأخطاء:** `reason_required`.
- **الآثار:** `stocktakes`.

#### `api.import_batch` · أمر · idempotent
يستورد صفوفًا قرأتها الواجهة من Excel. `validate` يفحص بلا كتابة، و`commit` يكتب الكل أو لا شيء.
- **من:** `import.run`، ومعها `customers.manage` أو `suppliers.manage` لنوعيهما · **الميزة:** `inventory`، أو `customers`، أو `purchasing` بحسب النوع · **الثوابت:** 1، 2
```ts
in:  { kind: 'products'|'opening_stock'|'customers'|'suppliers', mode: 'validate'|'commit',
       rows: object[] /* 1..2000 per call; per-kind column schema below */ }
out: { valid: int, invalid: { row: int /* 0-based */, field: string, key: string, rule?: string }[],
       created?: { products: int, variants: int, categories: int }                    // products
              | { units: int, quantity: int, receipt_id: uuid, receipt_no: string }   // opening_stock
     }
```
- **الأخطاء:** `import_rows_invalid` في `commit` مع أي صف خاطئ، ومعه عددها وأخطاؤها.
- **خطأ الصف:** أول خطأ فيه، بمفتاحه من 2.4، وعموده، وقاعدته إن كانت.
- **`products`:** صف لكل نوع: `{ kind, name, brand?, model?, category?, tracking?, warranty_months?, color?, storage?, region?, sku?, barcode?, identity?, price, tax_category?, reorder_point? }`.
  - صفوف النوع والاسم والعلامة والموديل نفسها صنف واحد.
  - `category` اسم: تصنيف المحل بهذا الاسم، أو تصنيف جديد في الأعلى.
  - **التتبع الافتراضي:** الجهاز متسلسل، والخدمة بلا تتبع، وغيرهما كمّي. **والهوية الافتراضية** للمتسلسل: الجهاز `imei`، وغيره `serial`.
  - الصنف الموجود في المحل لا يُستورد ثانية (`name`، القاعدة `exists`): أنواعه الجديدة بـ`save_variant`.
- **`opening_stock`:** إلى فرع الطلب، صف لكل جهاز: `{ variant_id? | sku? | barcode?, unit_cost, qty /* quantity items */, imei1?, imei2?, serial_no?, condition? /* default new */, grade?, price?, supplier_warranty_until? }`.
  - مستند استلام واحد، وصفوف النوع والتكلفة نفسها سطر واحد فيه.
- **`customers` و`suppliers`:** تصل مع وحدتيهما (M3 وM5). حتى ذلك تُرفض بعد فحص الميزة والصلاحية: `validation_failed` (`kind`، القاعدة `not_supported`).
- `validate` لا يكتب إلا سجل الأمر، ولا يأخذ قفلًا. و`commit` يأخذ قفل الكتالوج أو قفل الـIMEI (1.11)، ثم يكتب الكل.
- **الآثار** في `commit`: كأوامر الإنشاء والاستلام المقابلة، و`import_batches` (بفرع الطلب للرصيد الافتتاحي، وبلا فرع للكتالوج، 2.3). الرصيد الافتتاحي مستند استلام بنوع `opening_balance`.

#### `api.list_products` · استعلام · بلا أثر
قائمة الأصناف بأنواعها ومخزونها في الفرع النشط.
- **من:** `catalog.view` · **الميزة:** `inventory` · **الثوابت:** 12، 13
```ts
in:  { q?: string, kind?: string, category_id?: uuid, brand?: string, archived?: boolean, page?: Page }
out: Paged<{ id: uuid, kind: string, name: string, brand: string | null, model: string | null,
             category_id: uuid | null, tracking: string, archived: boolean,
             variants: { id: uuid, label: string, sku: string | null, barcode: string | null, price: money,
                         on_hand: int, available: int, avg_cost: money | null, archived: boolean }[] }>
```
- **المخزون:** في فرع الطلب، وبلا فرع مجموع فروع المحل.
- **المرشحات:**
  - `category_id` بما تحته من تصنيفات، و`brand` بلا اعتبار لحالة الأحرف.
  - `q` جزء من الاسم أو العلامة أو الموديل، أو الـSKU أو الباركود بتمامه.
  - `archived: true` يعرض المؤرشف بكل أنواعه، وإلا فالقائم بأنواعه القائمة.

#### `api.get_product` · استعلام · بلا أثر
تفاصيل الصنف: أنواعه، ومخزونه في كل فرع، وتاريخ أسعاره.
- **من:** `catalog.view` · **الميزة:** `inventory` · **الثوابت:** 12
```ts
in:  { product_id: uuid }
out: { product: Product, variants: Variant[],
       stock: { variant_id: uuid, branch_id: uuid, on_hand: int, reserved: int, in_transit: int, faulty: int }[],
       price_history: { variant_id: uuid, price: money, at: ts, by: string }[] }
```

#### `api.list_units` · استعلام · بلا أثر
الأجهزة بالـIMEI، بحالتها وفرعها.
- **من:** `inventory.view` · **الميزة:** `inventory` · **الثوابت:** 12، 13
```ts
in:  { status?: UnitStatus[], variant_id?: uuid, condition?: string, q?: string /* IMEI or serial, >= 4 digits */, page?: Page }
out: Paged<UnitSummary & { label: string, product_id: uuid, created_at: ts }>
```
- كل جهاز باسمه كما في `get_unit`: اسم خياره، وصنفه، ومتى استُلم، فتُقرأ القائمة دون استعلام لكل صف.
- الأحدث أولًا، وفي فرع الطلب إن أُرسل، وإلا ففي كل فروع المحل ولو كان العضو محدودًا بفروع (2.3). `q` جزء من أي IMEI أو من الرقم التسلسلي.
- التكلفة: المتوسط للجديد، وتكلفة الجهاز بعينه لغيره، و`null` بلا `cost.view`.

#### `api.get_unit` · استعلام · بلا أثر
صفحة الجهاز: صفاته، وسيرته من شرائه إلى بيعه وصيانته، وضمانه.
- **من:** `inventory.view` · **الميزة:** `inventory` · **الثوابت:** 1، 12
```ts
in:  { unit_id?: uuid, imei?: string }
out: { unit: UnitSummary & { label: string, product_id: uuid, battery_health_pct: int | null, acquisition: string,
                             supplier_id: uuid | null, notes: string | null, created_at: ts, version: int },
       lifeline: { at: ts, type: string, from_status: string | null, to_status: string,
                   branch_id: uuid, document: { type: string, id: uuid, no: string } | null,
                   actor: string, cost_delta: money | null, details: object | null }[],
       warranty: { supplier_until: date | null, customer_until: date | null },
       links: { sale_document_id?: uuid, repair_ticket_ids?: uuid[], transfer_id?: uuid } }
```
- **المدخل:** `unit_id` أو `imei` (أيٌّ من رقمي الجهاز)، لا كلاهما.
- **الأخطاء:** `imei_not_found`، و`imei_invalid`.
- `cost_delta` تكلفة الاقتناء في حدث الاستلام، و`null` بلا `cost.view`. والروابط تضيفها وحدات البيع والصيانة والتحويل.
- الجهاز وسيرته للمحل كله، وفيها أرقام المستندات ولو كانت في فرع ليس من فروع العضو (2.3).

#### `api.check_imei` · استعلام · بلا أثر
فحص فوري عند المسح: صحة Luhn، والموديل المقترح من رمز الطراز (TAC)، ووجوده في المحل.
- **من:** `inventory.view` أو `trade_in.create` · **الميزة:** `inventory` · **الثوابت:** 1
```ts
in:  { imei: string }
out: { valid: boolean, tac: string | null, suggested_variants: { variant_id: uuid, label: string }[],
       existing_unit: { id: uuid, status: UnitStatus, branch_id: uuid } | null }
```
- `valid`: خمسة عشر رقمًا يصح فيها Luhn (D30). أي نص يُجاب ولا يُرفض.
- `tac` والاقتراحات للصالح وحده: الأنواع القائمة التي لصنفها هذا الرمز، عشرة على الأكثر.
- `existing_unit` بأيٍّ من رقمي الجهاز.

#### `api.get_stock_levels` · استعلام · بلا أثر
مستويات المخزون لكل نوع وفرع، مع تنبيه نقطة إعادة الطلب.
- **من:** `inventory.view` · **الميزة:** `inventory` · **الثوابت:** 2
```ts
in:  { all_branches?: boolean, variant_ids?: uuid[], low_stock_only?: boolean, page?: Page }
out: Paged<{ variant_id: uuid, branch_id: uuid, label: string, on_hand: int, reserved: int, available: int,
             in_transit: int, faulty: int, reorder_point: int | null }>
```
- **الفروع:** فرع الطلب، فـ`branch_id` لازم إلا مع `all_branches`. ومعه الفروع النشطة، وأي فرع آخر فيه مخزون، ولو كان العضو محدودًا بفروع (2.3).
- **الأنواع:** المخزّنة، والأصفار معها. والمؤرشف ما دام عليه مخزون، أو إن سُمّي في `variant_ids`.
- `low_stock_only`: ما له نقطة إعادة طلب، والمتاح لا يزيد عليها.

#### `api.list_stock_movements` · استعلام · بلا أثر
دفتر الحركات بمستنداتها.
- **من:** `inventory.view` · **الميزة:** `inventory` · **الثوابت:** 2، 12
```ts
in:  { variant_id?: uuid, unit_id?: uuid, doc_type?: string, from?: date, to?: date, page?: Page }
out: Paged<{ id: uuid, at: ts, branch_id: uuid, variant_id: uuid, unit_id: uuid | null, qty: int, bucket: string,
             document: { type: string, id: uuid, no: string }, reason: string | null,
             unit_cost: money | null, actor: string }>
```
- الأحدث أولًا، وفي فرع الطلب إن أُرسل، وإلا ففي فروع العضو (2.3). `from` و`to` أيام المحل بتوقيته (1.13).

#### `api.list_stocktakes` · استعلام · بلا أثر
- **من:** `stocktake.count` · **الميزة:** `inventory`
```ts
in:  { status?: string, page?: Page }
out: Paged<{ id: uuid, stocktake_no: string, status: string, scope: object, blind: boolean, branch_id: uuid,
             started_at: ts, variances: int | null }>
```
- الأحدث أولًا، وفي فرع الطلب إن أُرسل، وإلا ففي فروع العضو (2.3). `variances` بعد الإرسال، ولمن يرى النتائج (3.8).

#### `api.get_stocktake` · استعلام · بلا أثر
أسطر الجرد. المتوقع والفرق `null` أثناء العدّ الأعمى لمن لا يملك `stocktake.apply`.
- **من:** `stocktake.count` · **الميزة:** `inventory` · **الثوابت:** 3، 12
```ts
in:  { stocktake_id: uuid }
out: { stocktake: object /* with adjustment: { id, no } | null, and unexpected: the scans no line explains */,
       lines: { id: uuid, variant_id: uuid, label: string, tracking: string, expected: int | null, counted: int | null,
                variance: int | null, missing_unit_ids: uuid[], found_unit_ids: uuid[],
                unexpected_imeis: string[], unexpected_serials: string[], value_delta: money | null }[] }
```
- `counted` أثناء العدّ هو ما عُدّ حتى الآن، وبعد الإرسال النتيجة.
- `value_delta` قيمة فرق السطر بعد الإرسال، و`null` بلا `cost.view`.
- جرد فرع ليس من فروع العضو `not_found` (2.3).

#### `api.list_goods_receipts` · استعلام · بلا أثر
- **من:** `inventory.view` · **الميزة:** `inventory`
```ts
in:  { supplier_id?: uuid, purchase_order_id?: uuid, from?: date, to?: date, page?: Page }
out: Paged<{ id: uuid, receipt_no: string, kind: string, at: ts, branch_id: uuid, supplier_id: uuid | null,
             supplier_ref: string | null, lines: int, total_cost: money | null }>
```
- الأحدث أولًا، وفي فرع الطلب إن أُرسل، وإلا ففي فروع العضو (2.3). `from` و`to` أيام المحل، و`total_cost` `null` بلا `cost.view`.

#### `api.get_goods_receipt` · استعلام · بلا أثر
- **من:** `inventory.view` · **الميزة:** `inventory` · **الثوابت:** 12
```ts
in:  { receipt_id: uuid }
out: { receipt: object /* with kind, branch_id, supplier_ref, member, total_cost */,
       lines: { id: uuid, line_no: int, variant_id: uuid, label: string, qty: int, unit_cost: money | null,
                unit_ids: uuid[] }[] }
```
- `unit_cost` و`total_cost` `null` بلا `cost.view`.
- استلام فرع ليس من فروع العضو `not_found` (2.3).

#### `api.get_label_data` · استعلام · بلا أثر
بيانات الملصقات للطباعة: الاسم، والسعر الشامل، والباركود، والـIMEI.
- **من:** `catalog.view` · **الميزة:** `inventory`
```ts
in:  { items: { variant_id?: uuid, unit_id?: uuid, copies?: int /* 1..100 */ }[] /* 1..200 */ }
out: { labels: { title: string, price: money, barcode: string | null, imei: string | null, serial_no: string | null,
                 sku: string | null, copies: int }[] }
```
- `price` ما يدفعه العميل لقطعة واحدة: سعر الجهاز إن كان له سعر وإلا سعر نوعه، بالضريبة إن كانت الأسعار لا تشملها (1.7).
- بيانات فقط، والواجهة ترسم الملصق.

#### `api.list_categories` · استعلام · بلا أثر
- **من:** `catalog.view` · **الميزة:** `inventory`
```ts
in:  { archived?: boolean }
out: { categories: { id: uuid, name: string, parent_id: uuid | null }[] }
```
- `archived: true` يعرض المؤرشفة بدل القائمة.

### M2: البيع والوردية والفاتورة

#### `api.save_register` · أمر · idempotent
ينشئ درجًا في الفرع أو يعدّله أو يوقفه.
- **من:** `shop.settings` · **الميزة:** `pos` · **الثوابت:** 6
```ts
in:  { register_id?: uuid, name: string, active?: boolean }
out: { register_id: uuid }
```
- **الأخطاء:**
  - `register_in_use` (إيقاف درج عليه وردية لم تُقفل، ولو معدودة)، وتفاصيله `{ register_id, shift_id }`.
  - `validation_failed` (`name`، القاعدة `duplicate`): اسم الدرج فريد في فرعه.
  - `not_found`: درج ليس من المحل.
- **الشروط:**
  - الدرج الجديد في فرع الطلب، فـ`branch_id` لازم. والدرج يبقى في فرعه.
  - تعديل الدرج يحتاج فرعه من فروع العضو (`branch_not_allowed`).
- **الآثار:** `registers`.

#### `api.open_shift` · أمر · idempotent
يفتح وردية على درج بعدّ الرصيد الافتتاحي.
- **من:** `shift.open` · **الميزة:** `pos` · **الثوابت:** 6، 7
```ts
in:  { register_id: uuid, opening_counted: money /* >= 0 */, note?: string }
out: { shift_id: uuid, shift_no: string, expected_opening: money, opening_variance: money }
```
- **الأخطاء:**
  - `shift_already_open` (`{ shift_id, status }`): على الدرج وردية لم تُقفل، ولو معدودة.
  - `not_found`: الدرج ليس في فرع الطلب.
  - `state_conflict`: الدرج موقوف.
- **الشروط:** الدرج فعّال في الفرع النشط، ولا وردية مفتوحة عليه. يُقفل صف الدرج قبل الفحص (1.11).
- **الآثار:** `shifts` (`open`، ورقمها `SH-000001` للمحل)، و`cash_movements` (`opening_float`) إن كان المعدود فوق الصفر. المتوقع هو الرصيد المتروك في آخر وردية مقفلة للدرج، وصفر لأول وردية، والفرق يُحفظ.

#### `api.record_cash_movement` · أمر · idempotent
توريد للدرج، أو صرف منه، أو نقل للخزنة، أو إيداع بنكي. كلها بسبب.
- **من:** `shift.cash_move`، وما فوق الحد بموافقة · **الميزة:** `pos` · **الثوابت:** 6، 7
```ts
in:  { shift_id: uuid, type: 'paid_in'|'paid_out'|'drop_to_safe'|'bank_deposit', amount: money /* > 0 */,
       reason: string, attachment_ids?: uuid[], approval?: Approval }
out: { movement_id: uuid, expected_cash: money | null /* null for blind roles */ }
```
- **الأخطاء:**
  - `shift_closed`، و`shift_counted`، و`reason_required`.
  - `cash_exceeds_drawer`: الصرف والنقل والإيداع فوق نقد الدرج. `details`: `{ amount }`، ومعه `cash` لمن يملك `shift.review` وحده، والرسالة لا تسمّي مبلغًا. فالعادّ الأعمى لا يعرف نقد الدرج بمحاولة صرف كبيرة (3.4).
  - `not_found`: وردية في فرع غير فرع الطلب، أو مرفق ليس من المحل، أو ليس لحركة نقد (`entity_type = 'cash_movement'`)، أو استُعمل لحركة أخرى، أو رفعه غير المستدعي.
- **الشروط:**
  - الوردية `open`. الصرف لا يتجاوز النقد المتوقع، ويُقرأ تحت قفل الوردية (1.11).
  - فرع الوردية فرع الأمر، فالموافِق يعمل فيه (1.6).
  - عشرة مرفقات على الأكثر، يرفعها المستدعي قبلها بـ`create_attachment` للكيان `cash_movement`، فتأخذ فرع الحركة (2.3).
- **المخرجات:** `expected_cash` لمن يملك `shift.review`، و`null` لغيره.
- **الآثار:** `cash_movements`، `approvals`، وربط المرفقات بالحركة. المصروف بفاتورة ضريبية يُسجَّل بـ`record_expense` (M7)، فيكتب حركة الدرج بنفسه.

#### `api.park_cart` · أمر · idempotent
يعلّق سلة ليكملها جهاز آخر أو لاحقًا. لا يحجز مخزونًا.
- **من:** `pos.sell` · **الميزة:** `pos`
```ts
in:  { lines: CartLineInput[] /* >= 1 */, customer_id?: uuid, label?: string, note?: string }
out: { parked_cart_id: uuid }
```
- **الأخطاء:**
  - `cart_empty`.
  - `not_found`: نوع أو جهاز ليس من المحل. وكل `customer_id` حتى M3، بعد فحص ميزة `customers`.
  - `state_conflict`: نوع مؤرشف.
- **الشروط:** في فرع الطلب، فـ`branch_id` لازم. تُفحص الأسطر بالكتالوج لا بالتوفر (3.2).
- **الآثار:** `parked_carts`.

#### `api.discard_parked_cart` · أمر · idempotent
يحذف سلة معلّقة.
- **من:** `pos.sell` · **الميزة:** `pos`
```ts
in:  { parked_cart_id: uuid }
out: { discarded: true }
```
- **الأخطاء:** `not_found`.
- **الشروط:** السلة في فرع من فروع العضو (`branch_not_allowed`)، ولو علّقها غيره.
- **الآثار:** `parked_carts`.

#### `api.complete_sale` · أمر · idempotent
يتم البيع في معاملة واحدة: يعيد التسعير، ويصدر الفاتورة، ويسجّل الدفعات، ويخرج المخزون، ويكسب النقاط.
- **من:** `pos.sell`. الخصم بـ`pos.discount` حتى حده، وتغيير السعر بـ`pos.price_override`، وما زاد بموافقة. والاستبدال بـ`trade_in.accept` حتى حده.
- **الميزة:** `pos`، ومعها `promotions` للكوبون، و`loyalty` للنقاط، و`trade_in` للاستبدال، و`messages` لإرسال الإيصال.
- **الثوابت:** 1، 2، 4، 5، 6، 8، 9، 10، 11، 12، 16

```ts
in:  { register_id: uuid, shift_id?: uuid /* default: the drawer's open shift; every sale needs one */,
       parked_cart_id?: uuid, customer_id?: uuid,
       lines: CartLineInput[] /* >= 1 */, doc_discount?: LineDiscount,
       coupon_code?: string, redeem_points?: int,
       trade_in_ids?: uuid[], trade_in_surplus?: 'cash'|'store_credit',
       payments: PaymentInput[] /* >= 1 unless amount_due = 0 */,
       invoice: { subtype: 'simplified'|'standard', buyer?: Buyer /* required for standard */ },
       expected_amount_due?: money /* what the screen showed */,
       approval?: Approval, send_receipt?: { channel: 'whatsapp' } }
out: { sale_id: uuid, document: DocumentSummary, lines: PricedLine[], change: money,
       trade_in_surplus_paid?: money,
       loyalty?: { earned: int, redeemed: int, balance: int, tier: string },
       receipt_queued: boolean }
```

- **الأخطاء:**
  - السلة: `cart_empty`، و`unit_not_available`، و`unit_wrong_branch`، و`insufficient_stock`، و`price_changed`، و`discount_invalid`.
  - الدفع: `payments_mismatch`، و`tender_not_allowed`، و`shift_required`، و`shift_counted`، و`store_credit_insufficient`، و`cash_exceeds_drawer` (فائض الاستبدال نقدًا).
  - العميل: `customer_required`، و`buyer_details_required`.
  - الخصومات: `coupon_invalid`، و`points_insufficient`.
  - الإصدار: `issuing_unit_not_ready`، و`shop_profile_incomplete`.
  - الاستبدال: `state_conflict` (عملية استبدال غير مقيّمة).
- **الشروط:**
  1. التسعير يُعاد كله من القاعدة بـ`private.price_lines()`. أسعار الواجهة لا تُقرأ. اختلاف `expected_amount_due` يرفض الأمر بـ`price_changed`.
  2. كل `unit_id` وحدة `in_stock` في الفرع. كل كمية متاحة.
  3. العميل إلزامي مع: `store_credit`، و`trade_in`، والنقاط، والفاتورة القياسية، وبيع جهاز متسلسل بضمان المحل.
  4. مجموع الدفعات يساوي `amount_due`. والبيع يحتاج وردية `open` على الدرج نفسه، أيًا كانت الوسيلة.
  5. الاستبدال يُطبَّق وسيلة دفع حتى المستحق. فائض قيمته يُدفع نقدًا من الوردية أو رصيدًا للعميل بحسب `trade_in_surplus`.
- **الآثار:**
  - **البيع والمستند:** `sales`، وفاتورة 388 في `tax_documents` و`tax_document_lines`، و`line_costs`، و`payments`، و`zatca_documents` (`queued`)، و`approvals`.
  - **المخزون:** الوحدات `sold` و`unit_events`، و`stock_movements`، و`stock_levels`، و`variant_costs`.
  - **العميل:** `warranties` لكل وحدة، و`loyalty_ledger` (الكسب على المدفوع بعد الخصم، والاستبدال)، و`coupon_redemptions`، و`store_credit_ledger`.
  - **الاستبدال:** `trade_ins` (`completed`)، وفائضه في `cash_movements` أو `store_credit_ledger`.
  - **أخرى:** حذف `parked_carts`، و`outbox` (الإيصال، والبث، والتوقيع)، و`daily_stats`.
  - فشل إرسال الإيصال لا يُفشل البيع، ويعود `receipt_queued: false`.
- **في M2:**
  - **ما ينتظر وحدته:** يُفحص كل حقل بميزته أولًا، ثم يُرفض كما يُرفض الغائب: `customer_id` بـ`not_found` (M3)، و`coupon_code` بـ`coupon_invalid` (`{ code, reason: 'not_found' }`، M10)، و`redeem_points` و`trade_in_ids` ودفعات `store_credit` و`trade_in` بـ`customer_required`. فلا عميل ولا نقاط ولا استبدال، ولا يعود `loyalty` ولا `trade_in_surplus_paid`.
  - **الوردية:** `shift_id` اختياري، وبدونه وردية الدرج المفتوحة، فإن لم تكن فـ`shift_required` ولو دُفع بالبطاقة (1.12). والمرسَل يكون للدرج نفسه (`not_found`)، والمقفل يُرفض بـ`shift_closed`، والمعدود بـ`shift_counted`.
  - **الدرج والسلة:** الدرج فعّال في فرع الطلب (`not_found`، أو `state_conflict` للموقوف). و`parked_cart_id` سلة في الفرع نفسه (`not_found`).
  - **الأجهزة:** الجديد المختوم بنوعه يُختار أقدمه في الفرع (1.11)، فإن لم يبقَ منه شيء فـ`insufficient_stock`. وغير الجديد بـ`unit_id` وحده. وسطر الجهاز `qty` فيه 1، بنوعه أو بعينه، ولا يتكرر الجهاز في السلة، ولا يخالف نوعه `variant_id` إن أُرسل معه (`validation_failed`).
  - **الخصم:** يُفحص حد `pos.discount` على `discount_bp`: أكبر حصة من سعر سطر واحد يُتنازل عنها كما طُلبت (النسبة، أو المبلغ على الإجمالي مقرّبًا لأعلى)، مركّبةً من خصم السطر وخصم المستند: 5% و5% تساوي 975. وما وزّعه أكبر الباقي من هللة لا يُحسب. ونسبة خصم المستند من الأسطر بعد خصوماتها. والخصم فوق قيمة السطر أو المستند `discount_invalid`.
  - **تغيير السعر:** كل سطر سعره غير سعر الرف يحتاج `pos.price_override`، وحده الأعلى 10,000,000 (`amount_out_of_range`).
  - **الفاتورة القياسية:** `invoice.buyer` لازم، وفيه الاسم، وأحد الثلاثة (الرقم الضريبي، أو السجل، أو `other_id`)، والعنوان، وإلا `buyer_details_required`. ومع `require_customer_for_standard` (الافتراضي `true`) تحتاج عميلًا أيضًا، فتُرفض بـ`customer_required` حتى M3. و`buyer` مع المبسطة `validation_failed`.
  - **الإصدار:** كما في 1.10 «الإصدار في M2».
  - **الإيصال:** `send_receipt` يُقرأ ويُتحقق منه، ولا يُرسَل حتى M3، لأن الرقم رقم العميل، فيعود `receipt_queued: false`. والإرسال برقم يُكتب بـ`api.send_receipt`.
  - **المخرجات:** `change` مجموع الباقي في دفعات النقد.
  - **الآثار:** `sales`، والفاتورة، و`line_costs` (تكلفة الوحدة: المتوسط للجديد والكمّي، وتكلفته بعينه لغيره، وصفر للخدمة)، و`unit_sales`، و`payments` بورديتها، و`zatca_documents` مع `outbox` (`zatca_sign`) أو التوقيع المحاكى، و`approvals`، والأجهزة `sold` و`unit_events`، و`stock_movements` بالسبب `sale`، و`stock_levels`، و`qty_basis` في `variant_costs` دون المتوسط (القرار 9)، و`daily_stats` بيوم المحل، وحذف السلة المعلّقة.

#### `api.send_receipt` · أمر · idempotent
يرسل المستند للعميل بواتساب، رسالة خدمة لا تحتاج موافقة تسويق.
- **من:** `messages.send` · **الميزة:** `messages`
```ts
in:  { document_id: uuid, channel: 'whatsapp', phone?: string /* default: customer's */ }
out: { message_id: uuid, credits_left: int }
```
- **الأخطاء:** `message_credits_insufficient` (`{ balance }`)، `phone_invalid`، و`not_found` (مستند ليس من المحل، أو لا يراه المستدعي في `get_document`).
- **في M2:** `phone` لازم (`validation_failed`، القاعدة `required`)، لأن رقم العميل يصل مع M3. والمستند في فرع من فروع العضو (`branch_not_allowed`)، ويراه المستدعي كما في `get_document`: بـ`sales.view_all`، أو بـ`pos.sell` لوردية لم تُقفل، وإلا `not_found`. فلا يرسل `messages.send` وحده مستندًا، ولا يرسل الكاشير إيصال وردية مقفلة. ويُصرف الرصيد تحت قفل صف الاشتراك، فلا يصرف إرسالان معًا آخر رسالة.
- **الآثار:** `message_credit_ledger` (−1)، `messages` (`queued`)، `outbox` (`receipt_message`) لخدمة الرسائل.

#### `api.submit_shift_count` · أمر · idempotent
العدّ الأعمى: يسلّم الكاشير المعدود لكل وسيلة ولا يرى المتوقع. ويعرف بعده هل عدّه ضمن السماح، ولا حركة على الوردية.
- **من:** `shift.close` لورديته، و`shift.review` لوردية غيره · **الميزة:** `pos` · **الثوابت:** 6، 7 · مسموح في وضع القراءة
```ts
in:  { shift_id: uuid, counts: { tender: 'cash'|'card'|'bank_transfer', counted: money }[] /* cash, and every tender with money in or out */,
       note?: string }
out: { count_no: int, expected: { tender: string, amount: money }[] | null, variance: money | null,
       within_tolerance: boolean }
```
- **الأخطاء:** `shift_closed`، و`state_conflict` (وردية `counted`)، و`not_found` (وردية في فرع غير فرع الطلب)، و`validation_failed` (وسيلة مكررة، أو بلا `cash` أو بلا وسيلة فيها حركة: القاعدة `required_tender`، و`expected` الوسيلة الناقصة).
- **الشروط:**
  - الوردية `open` أو `recount_requested`.
  - `shift.close` لورديته، و`shift.review` لوردية فتحها غيره.
  - العدّ تحت قفل الوردية، فينتظر بيعًا جاريًا عليها، ولا بيع بعده (1.11).
- **المخرجات:** `expected` لكل وسيلة فيها حركة، والنقد دائمًا، وهي الوسائل المعدودة. و`variance` مجموع فروقها، و`within_tolerance` كما في 3.4. ولمن لا يملك `shift.review` `expected` و`variance` كلاهما `null`، و`within_tolerance` وحده (3.4).
- **الآثار:** `shift_counts` (لقطة المتوقع والفرق)، `shifts` (`counted`).

#### `api.request_shift_recount` · أمر · idempotent
يطلب المدير إعادة العدّ بعد رؤية الفرق.
- **من:** `shift.review` · **الميزة:** `pos` · **الثوابت:** 7 · مسموح في وضع القراءة
```ts
in:  { shift_id: uuid, reason: string }
out: { status: 'recount_requested', recount_no: int }
```
- **الأخطاء:** `reason_required`، و`shift_closed`، و`state_conflict` (الوردية ليست `counted`).
- **الآثار:** `shifts`، وسطر التدقيق بالسبب. لا صف في `approvals` (3.4).

#### `api.close_shift` · أمر · idempotent
يقفل الوردية نهائيًا، ويحدد الرصيد المتروك والإيداع، ويكتب قيد الوردية.
- **من:** `shift.close` لورديته بعدّ واحد ضمن السماح، وإلا `shift.review` · **الميزة:** `pos` · **الثوابت:** 6، 7، 11 · مسموح في وضع القراءة
```ts
in:  { shift_id: uuid, float_kept: money /* <= counted cash */, bank_deposit?: money, note?: string }
out: { shift_id: uuid, closed_at: ts, variance: money, journal_entry_id: uuid | null /* null until M7 */ }
```
- **الأخطاء:**
  - `variance_requires_review` (`{ shift_id }`): الكاشير يقفل ورديته وقد أُعيد عدّها أو كان في أحد عدّاتها فرق خارج السماح، ولا يملك `shift.review`. ولا يسمّي الفرق، فالعدّ أعمى.
  - `shift_closed`، و`state_conflict` (الوردية ليست `counted`).
  - `validation_failed`: `float_kept` فوق النقد المعدود، أو فوق الصفر مع `float_policy = 'empty'`، أو `bank_deposit` فوق ما بقي بعد الرصيد المتروك (القاعدة `max`).
- **الشروط:**
  - الوردية `counted`.
  - `shift.close` لورديته إن كان عدّها الوحيد ضمن السماح. وما عدا ذلك `shift.review`: وردية فتحها غيره، أو إعادة عدّ، أو عدّ خارج السماح ولو طابق ما بعده (3.4).
- **الآثار:**
  - `shifts` (`closed`، ولا تُفتح بعدها).
  - `cash_movements` بـ`at_close`: فرق العدّ، والإيداع، والنقل للخزنة (3.4).
  - قيد الوردية في `journal_entries` و`journal_lines`: الإيراد بنسبة الضريبة، والضريبة، والوسائل، والفرق في حساب العجز والزيادة. **في M2:** لا قيد حتى M7، و`journal_entry_id: null`.
  - `daily_stats`.

#### `api.price_cart` · استعلام · بلا أثر
يسعّر السلة كما سيسعّرها `complete_sale` تمامًا. الواجهة لا تحسب أي مبلغ. لا يحجز شيئًا.
- **من:** `pos.sell` · **الميزة:** `pos` · **الثوابت:** 8، 16
```ts
in:  { lines: CartLineInput[], customer_id?: uuid, doc_discount?: LineDiscount, coupon_code?: string,
       redeem_points?: int, trade_in_ids?: uuid[],
       payments?: { tender: Tender, amount?: money, tendered?: money }[] /* <= 10 */ }
out: { lines: PricedLine[], totals: Totals,
       promotions: { id: uuid, name: string, discount: money }[],
       coupon: { code: string, valid: boolean, reason: string | null, discount: money } | null,
       points: { balance: int, redeem_value: money } | null,
       trade_in_credit: money,
       line_errors: { line_no: int, key: string, details: object }[],
       approvals_needed: { perm: string, limit: int | null, requested: int | null }[],
       payment: { payments: { tender: string, due: money, amount: money, tendered: money | null, change: money | null }[],
                  paid: money, remaining: money, over: money, change: money } }
```
- **في فرع الطلب**، فـ`branch_id` لازم.
- **`line_errors`:** ما لا يُباع هنا يعود فيها ولا يُفشل التسعير: `unit_not_available`، و`unit_wrong_branch`، و`insufficient_stock` (`{ available }`). أما ما ليس من المحل فـ`not_found`، والمؤرشف `state_conflict`، والخصم فوق القيمة `discount_invalid`، كما في `complete_sale`.
- **`approvals_needed`:** ما لا يغطيه دور المستدعي وتغطيه موافقة: `pos.discount` بحده وبـ`discount_bp` المطلوب (`complete_sale`)، و`pos.price_override` بلا حد ولا مطلوب. ومن لا يملك الصلاحية أصلًا لا تُذكر له، ويرفضه `complete_sale` بـ`permission_denied`.
- **`payment`:** الدفعات كما يدخلها الكاشير، بترتيبها، على المستحق (`private.plan_payments`). فالواجهة تعرض المتبقي والباقي ولا تحسب مبلغًا (1.7):
  - الدفعة بلا `amount` تأخذ ما بقي عند دورها، والنقد حتى `tendered` (ما سلّمه الزبون). و`change` النقد فوق مبلغه.
  - `due` لكل دفعة ما بقي حين جاء دورها، فتعرض الواجهة منه المبالغ السريعة (D30).
  - `remaining` ما بقي ليُدفع، و`over` ما زادت به المبالغ المكتوبة على المستحق، و`change` مجموع الباقي.
  - الدفعة بعد اكتمال الدفع مبلغها 0، فلا تُرسل. وما سواها يُرسل إلى `complete_sale` بمبالغه هذه، ومعه `expected_amount_due`.
  - الوسيلة تُقرأ كما يقرؤها `complete_sale`، في مكان واحد لهما (`private.read_tender`)، فوسيلة جديدة تُضاف هناك. و`tendered` للنقد وحده، ولا يقل عن مبلغ مكتوب. وبطاقة الشبكة والمرجع لا تُرسل هنا.
- **في M2:** `customer_id` يعيد `not_found`، و`redeem_points` و`trade_in_ids` `customer_required`. والوسائل `cash` و`card` و`bank_transfer`: و`store_credit` و`trade_in` تعيدان `customer_required`، والوسائل الإلكترونية `tender_not_allowed`، كما في `complete_sale`. والكوبون `{ code, valid: false, reason: 'not_found', discount: 0 }`، و`promotions: []`، و`points: null`، و`trade_in_credit: 0`.

#### `api.search_sellables` · استعلام · بلا أثر
بحث البيع بالباركود أو الـIMEI أو النص، والهدف أقل من 100ms على 2,000 صنف.
- **من:** `pos.sell` · **الميزة:** `pos`
```ts
in:  { q: string, limit?: int /* default 20, <= 50 */ }
out: { items: { kind: 'unit'|'variant', variant_id: uuid, unit_id: uuid | null, label: string,
                price: money, available_here: int, condition: string | null, grade: string | null }[] }
```
- **في فرع الطلب**، فـ`branch_id` لازم. المطابقة التامة أولًا:
  1. **الـIMEI أو الرقم التسلسلي بتمامه:** الجهاز أينما كان في المحل، و`available_here` 0 إن لم يُبع هنا، فتقول الواجهة أين هو.
  2. **الـSKU أو الباركود بتمامه:** نوعه.
  3. **النص** (الاسم، أو العلامة، أو الموديل، أو اسم النوع): الأنواع، ثم الأجهزة غير الجديدة المعروضة هنا بسعرها ودرجتها.
- **`available_here`:** للنوع المتسلسل عدد أجهزته الجديدة `in_stock` هنا، وللكمّي `on_hand - reserved`، و`null` للخدمة. و`price` ما يدفعه الزبون لواحد.
- **الـIMEI الممسوح** يبحث هنا دائمًا: يجد الجهاز أينما كان. والنص تبحثه شاشة البيع في `list_sellables` عندها.

#### `api.list_sellables` · استعلام · بلا أثر
كل ما يبيعه الفرع في نداء واحد، لتبحث فيه شاشة البيع عندها وهو يكتب، بلا رحلة إلى الخادم لكل حرف (أقل من 100ms على 2,000 صنف).
- **من:** `pos.sell` · **الميزة:** `pos`
```ts
in:  {}
out: { items: { kind: 'variant'|'unit', variant_id: uuid, unit_id: uuid | null,
                product_kind: 'device'|'accessory'|'part'|'service', tracking: 'serialized'|'quantity'|'none',
                label: string, brand: string | null, model: string | null, sku: string | null, barcode: string | null,
                price: money, available_here: int | null, condition: string | null, grade: string | null,
                imei1: string | null, imei2: string | null, serial_no: string | null }[] }
```
- **في فرع الطلب**، فـ`branch_id` لازم. مرتبة بالاسم.
- **`variant`:** كل نوع غير مؤرشف لصنف غير مؤرشف، ولو نفد هنا، و`available_here` كما في `search_sellables`. والجهاز الجديد يُباع بنوعه، ويختار `complete_sale` أقدمه، فلا تُذكر أجهزته.
- **`unit`:** كل جهاز غير جديد `in_stock` هنا، بسعره ودرجته وأرقامه، و`available_here` 1.
- **`price`:** ما يدفعه الزبون لواحد، كما في `search_sellables`: السعر نفسه حين تشمل الأسعار الضريبة، وإلا فبضريبته (`private.shelf_price`).

#### `api.get_pos_context` · استعلام · بلا أثر
كل ما يحتاجه وضع البيع عند فتحه، في نداء واحد.
- **من:** `pos.sell` · **الميزة:** `pos`
```ts
in:  { register_id?: uuid }
out: { registers: { id: uuid, name: string, open_shift_id: uuid | null }[],
       open_shift: { id: uuid, shift_no: string, opened_at: ts, opened_by: string } | null,
       tenders: Tender[], my_limits: { discount_bp: int | null, price_override: 'allow'|'approval'|null,
       cash_move: int | null, trade_in_accept: int | null },
       vat_registered: boolean, prices_include_vat: boolean, receipt: object }
```
- **في فرع الطلب**، فـ`branch_id` لازم. `registers` أدراجه الفعّالة، و`open_shift` وردية الدرج المختار التي لم تُقفل، ومعها `status`: فالمعدودة تظهر وتمنع البيع حتى تُقفل.
- **`my_limits`:** `null` بلا حد (المالك، أو مسموح بلا حد)، والحد بوحدته، و0 حين يحتاج كل استعمال موافقة أو لا يملكها الدور. و`price_override`: `allow` أو `approval` أو `null`.
- **`receipt`:** `{ paper, language, footer, show_logo }` من إعدادات الإيصال، و`shop` (الاسم التجاري والرسمي، والرقمان، والجوال، والعنوان، والشعار)، و`branch` (الاسم، والرمز، والعنوان).
- **في M2:** `tenders` هي `cash` و`card` و`bank_transfer` (1.12).

#### `api.list_approvers` · استعلام · بلا أثر
من يوافق الآن على ما يحتاج موافقة (1.6)، لتعرضه الواجهة حين يطلب الأمر رمز مدير.
- **من:** أي عضو · **الميزة:** الباقة
```ts
in:  { needs: { perm: string, requested?: int }[] /* 1..5 */ }
out: { approvers: { member_id: uuid, name: string, role_key: string | null, role_name: string,
                    is_owner: boolean, locked_until: ts | null }[] }
```
- **الموافِق** كما يفحصه `private.verify_approval`: عضو فعّال غير المستدعي، يعمل في فرع الطلب (أو كل الأعضاء بلا `branch_id`)، يملك كل صلاحية مطلوبة بوضع `allow` وحدها لا يقل عن المطلوب، أو المالك. وله رمز.
- **`needs`:** الصلاحية مما يقبل الموافقة (`app.permissions.approvable`)، وإلا `validation_failed` (القاعدة `not_supported`). و`requested` بوحدة حدها، لازم لما له حد، ومرفوض لما ليس له (كـ`price_cart` في `approvals_needed`).
- **`locked_until`:** رمز مقفل بعد خمس محاولات خاطئة، حتى متى. و`null` لغيره.
- الأعضاء غير المالك أولًا، ثم بالاسم.

#### `api.list_parked_carts` · استعلام · بلا أثر
- **من:** `pos.sell` · **الميزة:** `pos`
```ts
in:  {}
out: { carts: { id: uuid, label: string | null, note: string | null, customer_name: string | null, lines: int,
                items: CartLineInput[], parked_at: ts, by: string, branch_id: uuid }[] }
```
- سلال فرع الطلب، أو فروع العضو بلا `branch_id`، الأحدث أولًا. و`items` أسطرها كما عُلّقت لتعود إلى السلة. و`customer_name` `null` حتى M3.

#### `api.get_shift` · استعلام · بلا أثر
تقرير X للوردية المفتوحة، أو Z للمقفلة، من التجميع نفسه. المتوقع `null` حتى الإقفال لمن لا يملك `shift.review`.
- **من:** `shift.open` لورديته، و`shift.review` · **الميزة:** `pos` · **الثوابت:** 6، 7
```ts
in:  { shift_id: uuid }
out: { shift: { id: uuid, shift_no: string, status: string, register_id: uuid, opened_at: ts, closed_at: ts | null },
       totals_by_tender: { tender: string, in: money, out: money, expected: money | null }[],
       movements: { type: string, amount: money | null, reason: string | null, at: ts, by: string }[],
       counts: { count_no: int, counted: object, variance: money | null, at: ts }[],
       documents: { type_code: int, count: int, amount: money | null }[] }
```
- **من يقرأ:** الكاشير ورديته وحدها (`permission_denied` لغيرها)، ومن يملك `shift.review` كل ورديات فروعه، وفيها كل عدّاتها بفروقها.
- **العمى:** للوردية التي لم تُقفل (`open` و`counted` و`recount_requested`)، ولمن لا يملك `shift.review`: `in` و`out` و`expected` كلها `null`، لأن المتوقع يُستنتج منها، وكذلك `amount` في `movements` وفي `documents`، وفرق العدّ في `counts` (3.4). فالرصيد الافتتاحي وبيع نقدي وصرف بمبالغها تعطي المتوقع، والفرق مع المعدود يعطيه. ويبقى عدد المستندات، وحركات النقد بلا مبالغها، و`within_tolerance` لكل عدّ كما عرفه من جوابه. وبعد الإقفال يرى ما يراه المراجع. **مقبول:** جمع مبالغ البيوع واحدًا واحدًا من الدفتر (`list_sales_documents`)، فالفرق مدقَّق.
- **حقول أخرى في M2:** في `shift`: `register_name`، و`branch_id`، و`opened_by`، و`opening_counted`، و`expected_opening`، و`recount_no`، و`closed_by`، و`float_kept`، و`bank_deposit`، و`variance`. وفي `movements`: `direction` و`at_close`. وفي `counts`: `within_tolerance` و`by`.

#### `api.list_shifts` · استعلام · بلا أثر
- **من:** `shift.review` أو `reports.view` · **الميزة:** `pos`
```ts
in:  { register_id?: uuid, status?: string, from?: date, to?: date, page?: Page }
out: Paged<{ id: uuid, shift_no: string, register_id: uuid, status: string, opened_at: ts,
             closed_at: ts | null, sales: money, variance: money | null }>
```
- ورديات فرع الطلب، أو فروع العضو بلا `branch_id`، الأحدث فتحًا أولًا. و`from` و`to` على يوم الفتح بتقويم المحل.
- `sales` مجموع مستحق فواتير بيعها، و`variance` فرق المقفلة، أو آخر عدّ قبل الإقفال، و`null` للمفتوحة.
- **حقول أخرى في M2:** `register_name`، و`branch_id`، و`opened_by`.

#### `api.list_sales_documents` · استعلام · بلا أثر
دفتر المبيعات الواحد: فواتير البيع والمرتجعات وطلبات المتجر وفواتير الصيانة والعربون.
- **من:** `sales.view_all`. ومن يملك `pos.sell` وحده يرى مستندات ورديته · **الميزة:** `pos` · **الثوابت:** 9، 13
```ts
in:  { type_codes?: (388|381|383|386)[], channels?: ('pos'|'online'|'repair')[], customer_id?: uuid,
       shift_id?: uuid, from?: date, to?: date, q?: string /* document_no */, page?: Page }
out: Paged<DocumentSummary & { channel: string, customer_name: string | null, branch_id: uuid }>
```
- **من يرى ماذا:** من يملك `sales.view_all` يرى مستندات فروعه. ومن يملك `pos.sell` وحده يرى مستندات الورديات التي لم تُقفل في فروعه، أيًا كان من باعها، فيعيد الكاشير طباعة إيصال زميله على الدرج نفسه. والبيع بلا وردية، كطلب المتجر، في الدفتر الكامل وحده.
- مستندات فرع الطلب، أو فروع العضو بلا `branch_id`، الأحدث إصدارًا أولًا. و`q` جزء من رقم المستند، و`from` و`to` على يوم الإصدار بتقويم المحل.
- **في M2:** `customer_id` يعيد `not_found`، و`customer_name` `null`.

#### `api.get_document` · استعلام · بلا أثر
المستند كاملًا للعرض والطباعة: الأسطر، والدفعات، والمراجع، وحالة ZATCA، والـQR، ولقطتا البائع والمشتري.
- **من:** كما في `list_sales_documents` · **الميزة:** `pos` · **الثوابت:** 4، 12
```ts
in:  { document_id?: uuid, document_no?: string }
out: { document: DocumentSummary, lines: (PricedLine & { cost_at_sale: money | null, original_line_id: uuid | null,
         disposition: string | null })[],
       payments: { tender: string, direction: 'in'|'out', amount: money, reference: string | null }[],
       seller: object, buyer: object | null, references: { id: uuid, document_no: string, type_code: int }[],
       credited: money, zatca: { status: string, qr_tlv: string | null, attempts: int }, reason: string | null }
```
- **البحث:** بـ`document_id` أو `document_no` بلا اعتبار لحالة الأحرف. والمستند الذي لا يراه المستدعي (`list_sales_documents`) `not_found`.
- **حقول أخرى في M2:**
  - في الأسطر: `line_discount`، و`doc_discount`، و`total`، و`discount_reason`. و`cost_at_sale` `null` لمن لا يملك `cost.view`.
  - في الدفعات: `card_network`، و`tendered`، و`change`.
  - `sale`: `{ id, channel, register_name, shift_no, cashier }`.
- **`zatca`:** حالة آخر محاولة، و`not_applicable` للمحل غير المسجل في الضريبة.
- **في M2:** `references: []`، و`credited: 0`، و`disposition: null`، حتى المرتجعات (M3).

#### `api.get_today` · استعلام · بلا أثر
شاشة «اليوم» في نداء واحد. كل قسم يظهر بحسب الصلاحية والميزة.
- **من:** أي عضو · **الميزة:** الباقة · **الثوابت:** 12
```ts
in:  { all_branches?: boolean }
out: { date: date,
       sales: { count: int, amount: money, net: money, vat: money, avg_ticket: money } | null,
       by_tender: { tender: string, amount: money }[] | null,
       returns: { count: int, amount: money } | null, profit: money | null,
       open_shifts: { id: uuid, register: string, opened_by: string }[],
       low_stock: int | null, pending_approvals: int | null,
       repairs: { due_today: int, ready: int, awaiting_approval: int } | null,
       orders: { new: int, to_ship: int } | null,
       einvoicing: { unreported_over_12h: int, rejected: int } | null }
```
- **النطاق:** فرع الطلب، أو فروع العضو مع `all_branches` أو بلا `branch_id`. و`date` يوم المحل بتقويمه.
- **الأقسام وصلاحياتها:**

  | القسم | يظهر لمن |
  |---|---|
  | `sales`، و`by_tender`، و`returns` | `pos`، ومعها `sales.view_all` أو `reports.view`. من `daily_stats` |
  | `profit` | كالسابق، ومعها `cost.view`: صافي اليوم ناقص تكلفة أسطر فواتيره (`line_costs`) |
  | `open_shifts` | كل عضو في محل فيه `pos`، لورديات فروعه التي لم تُقفل. ومعها `shift_no`، و`status`، و`branch_id`، و`opened_at` |
  | `low_stock` | `inventory.view`: الأنواع المتاح منها عند حد إعادة الطلب أو تحته، تُعدّ لكل فرع من فروعه |
  | `pending_approvals` | `shift.review`: الورديات المعدودة التي يقفلها المراجع (أُعيد عدّها، أو في أحد عدّاتها فرق خارج السماح، 3.4) |
  | `einvoicing` | محل مسجل في الضريبة، و`shop.settings` أو `reports.vat`: ما لم يُبلَّغ بعد 12 ساعة من إصداره، والمرفوض، بحالة آخر محاولة |
  | `repairs`، `orders` | `null` حتى M4 وM9 |

### M3: المرتجعات والعملاء وشراء المستعمل

**افتراض:** الاستبدال بين صنفين عمليتان متتاليتان في الواجهة: مرتجع برصيد للعميل، ثم بيع يُدفع بهذا الرصيد. ولا مرتجع بلا فاتورة، لأن الإشعار يجب أن يشير إلى أصله.

**ضريبة المستعمل:** على كامل سعر البيع. نظام هامش الربح (المادة 48 من اللائحة التنفيذية) مقصور على السيارات المستعملة حتى ديسمبر 2026، فلا ينطبق على الجوالات (`research/notes/saudi_compliance.md`). والشراء من فرد بلا ضريبة مدخلات.

#### `api.create_return` · أمر · idempotent
مرتجع جزئي أو كامل على فاتورة 388: إشعار دائن يعكس الضريبة والخصم والتكلفة المختومة على الأسطر، ويعيد الأجهزة بالـIMEI، ويعكس النقاط والكوبون.
- **من:** `returns.create`، وبعد مدة الإرجاع بموافقة · **الميزة:** `returns` · **الثوابت:** 1، 2، 4، 5، 6، 8، 9، 10
```ts
in:  { document_id: uuid /* type 388 */,
       lines: { line_id: uuid, qty: int, imei?: string /* serialized: must equal the sold unit */,
                disposition: 'restock'|'restock_as_used'|'faulty' }[],
       refunds: { tender: 'cash'|'card'|'bank_transfer'|'store_credit'|'online_card', amount: money, reference?: string }[],
       reason: 'customer_return'|'defective'|'withdrawal'|'exchange'|'other', reason_text?: string,
       shift_id?: uuid /* required for cash */, approval?: Approval }
out: { credit_note: DocumentSummary, refunded: money, loyalty_reversed: int, units: UnitSummary[] }
```
- **الأخطاء:** `return_window_expired` (`details`: `{ days, window }`، الأيام منذ الفاتورة ومدة الإرجاع)، `return_qty_exceeds`، `imei_mismatch`، `credit_exceeds_original`، `payments_mismatch`، `cash_exceeds_drawer`، `shift_required`، `customer_required` (`store_credit`).
- **الشروط:**
  - الكمية ≤ المبيع ناقص المرتجع من قبل.
  - المبالغ من السطر الأصلي، لا من سعر اليوم.
  - **الاسترداد:** كل وسيلة حتى ما دُفع بها ناقص ما رُد منها. الجزء المدفوع برصيد استبدال يُرد نقدًا أو رصيدًا.
  - مجموع الاسترداد = إجمالي الإشعار.
- **الآثار:**
  - المستند: إشعار 381 (`billing_reference` للفاتورة، والأسطر بـ`original_line_id` و`disposition`)، و`payments` (`out`)، و`line_costs` (عكس)، و`zatca_documents`.
  - الأجهزة: `in_stock` أو `faulty`، و`unit_events`.
  - المخزون: `stock_movements`، و`stock_levels`، و`variant_costs` (يعود بتكلفته المختومة).
  - العميل: `warranties` (تُلغى للمرتجع)، و`loyalty_ledger` (عكس الكسب، وإعادة النقاط المستبدلة بنسبتها)، و`coupon_redemptions` (تُستعاد عند المرتجع الكامل)، و`store_credit_ledger`.
  - أخرى: `approvals`، و`outbox`، و`daily_stats`.

#### `api.issue_credit_note` · أمر · idempotent
إشعار دائن لتعديل سعر بعد البيع بلا إرجاع بضاعة، مثل مطابقة سعر أو خصم لاحق.
- **من:** `invoices.adjust` · **الميزة:** `returns` · **الثوابت:** 4، 5، 6، 8، 10
```ts
in:  { document_id: uuid, lines: { line_id: uuid, amount: money /* VAT-inclusive reduction */ }[],
       reason_code: 'price_adjustment'|'discount_after_sale'|'other', reason_text: string,
       refunds: { tender: string, amount: money, reference?: string }[], shift_id?: uuid }
out: { credit_note: DocumentSummary }
```
- **الأخطاء:** `credit_exceeds_original`، `reason_required`، `payments_mismatch`، `cash_exceeds_drawer`.
- **الآثار:** إشعار 381 بلا حركة مخزون، و`payments` (`out`)، و`loyalty_ledger` (عكس بنسبة التخفيض)، و`zatca_documents`، و`daily_stats`.

#### `api.issue_debit_note` · أمر · idempotent
إشعار مدين لتصحيح نقص في فاتورة.
- **من:** `invoices.adjust` · **الميزة:** `returns` · **الثوابت:** 4، 5، 6، 8
```ts
in:  { document_id: uuid, lines: { line_id?: uuid, description: string, amount: money /* VAT-inclusive */ }[],
       reason_code: 'price_correction'|'additional_charge'|'other', reason_text: string,
       payments: PaymentInput[], shift_id?: uuid }
out: { debit_note: DocumentSummary }
```
- **الأخطاء:** `reason_required`، `payments_mismatch`، `shift_required`.
- **الآثار:** مستند 383، و`payments` (`in`)، و`zatca_documents`، و`daily_stats`.

#### `api.reissue_invoice` · أمر · idempotent
يصحح مشتري الفاتورة: منشأة تعود تطلب فاتورة برقمها الضريبي لبيع صدر مبسطًا، أو قياسية رفضتها ZATCA لخطأ في بيانات المشتري. يصدر إشعار دائن كامل للأصل، ثم فاتورة قياسية بالأسطر نفسها، بلا حركة مخزون ولا مال.
- **من:** `invoices.adjust` · **الميزة:** `returns` · **الثوابت:** 4، 5، 6، 9
```ts
in:  { document_id: uuid /* 388: simplified, or standard with a rejected ZATCA attempt; not credited */, buyer: Buyer }
out: { credit_note: DocumentSummary, invoice: DocumentSummary }
```
- **الأخطاء:** `buyer_details_required`.
- **الشروط:** الفاتورة لم يصدر عليها أي إشعار. القياسية آخر محاولة لها `rejected`.
- **الآثار:**
  - إشعار 381 بسبب `buyer_details_correction`، وفاتورة 388 قياسية.
  - التسوية بينهما دفعتان داخليتان بوسيلة `document_transfer`، لا تظهر للمستخدم ولا تمس الوردية. **افتراض:** وسيلة داخلية تضاف إلى `Tender` لهذا الأمر وحده.
  - `unit_events` (ربط الوحدة بالسطر الجديد)، و`zatca_documents` للمستندين.

#### `api.create_customer` · أمر · idempotent
ينشئ عميلًا، والجوال مفتاح بحثه الأول.
- **من:** `customers.manage` · **الميزة:** `customers` · **الثوابت:** 13
```ts
in:  { name: string, phone: string, email?: string, address?: Address, notes?: string,
       consents?: { channel: 'whatsapp'|'sms'|'email', purpose: 'marketing'|'service_updates', granted: boolean }[] }
out: { customer_id: uuid }
```
- **الأخطاء:** `phone_invalid`، `customer_phone_taken`.
- **الآثار:** `customers`، `customer_consents`.

#### `api.update_customer` · أمر · idempotent
- **من:** `customers.manage` · **الميزة:** `customers`
```ts
in:  { customer_id: uuid, version: int, name?: string, phone?: string, email?: string, address?: Address, notes?: string }
out: { customer_id: uuid, version: int }
```
- **الأخطاء:** `phone_invalid`، `customer_phone_taken`، `version_conflict`.
- **الآثار:** `customers`.

#### `api.record_consent` · أمر · idempotent
يسجّل موافقة أو سحبها لكل قناة ولكل غرض، بدليلها. السحب بسهولة المنح نفسها.
- **من:** `customers.manage` · **الميزة:** `customers`
```ts
in:  { customer_id: uuid, channel: 'whatsapp'|'sms'|'email', purpose: 'marketing'|'service_updates',
       granted: boolean, evidence: 'in_person'|'signed_form'|'link'|'message_reply', note?: string }
out: { consent_id: uuid }
```
- **الآثار:** `customer_consents` (صف جديد في كل تغيير، والأحدث هو الساري).

#### `api.export_customer_data` · قراءة مدققة
طلب صاحب البيانات نسخة من بياناته (نظام حماية البيانات، خلال 30 يومًا). يعيد ملف JSON ويسجّل الطلب.
- **من:** `customers.privacy` · **الميزة:** `customers` (استُحقت يومًا) · مسموح في وضع القراءة
```ts
in:  { customer_id: uuid, request_ref?: string }
out: { generated_at: ts, data: { profile: object, documents: object[], devices: object[], repairs: object[],
       trade_ins: object[], consents: object[], loyalty: object[], store_credit: object[] } }
```
- **الآثار:** `audit_events` (نوع الطلب ومرجعه).

#### `api.anonymize_customer` · أمر · idempotent
طلب الحذف: تُستبدل البيانات الشخصية بقيم مجهولة. المستندات الضريبية تبقى 6 سنوات بلقطتها، لأن المادة 66 تفرض الاحتفاظ بها.
- **من:** `customers.privacy` · **الميزة:** `customers` · مسموح في وضع القراءة
```ts
in:  { customer_id: uuid, reason: string, request_ref?: string }
out: { anonymized_at: ts }
```
- **الأخطاء:** `customer_has_balance` (رصيد محل، أو تذكرة مفتوحة، أو طلب مفتوح).
- **الآثار:** `customers` (`anonymized_at`، وحقول مجهولة)، و`customer_consents` (السجل يبقى بلا هوية)، و`audit_events`.

#### `api.set_trade_in_prices` · أمر · idempotent
جدول أسعار شراء المستعمل: النوع (موديل وسعة)، والدرجة، والسعر.
- **من:** `trade_in.prices` · **الميزة:** `trade_in`
```ts
in:  { rows: { variant_id: uuid, grade: string, price: money }[], replace_all?: boolean }
out: { rows: int }
```
- **الأخطاء:** `amount_out_of_range`.
- **الآثار:** `trade_in_prices`.

#### `api.start_trade_in` · أمر · idempotent
يبدأ شراء جهاز من عميل: هوية الجهاز، والبائع برقم هويته بلا صورتها، والصور.
- **من:** `trade_in.create` · **الميزة:** `trade_in` · **الثوابت:** 1، 15
```ts
in:  { seller_customer_id: uuid,
       seller_id: { type: 'national_id'|'iqama'|'passport'|'gcc_id', number: string },
       device: { imei1?: string, imei2?: string, serial_no?: string, variant_id?: uuid, description?: string },
       photo_attachment_ids?: uuid[] }
out: { trade_in_id: uuid, trade_in_no: string, existing_unit_id: uuid | null }
```
- **الأخطاء:** `seller_id_required`، `id_image_forbidden`، `imei_invalid`، `unit_not_available` (الـIMEI لوحدة في مخزون المحل).
- **الآثار:** `trade_ins` (`draft`)، `attachments`.

**حالات الشراء من العميل:**
- `draft`، ثم `assessed`، ثم `completed`.
- أو `canceled` من `draft` و`assessed`.
- `completed` يصل إليه `accept_trade_in`، أو `complete_sale` حين يُستخدم الاستبدال وسيلة دفع.

#### `api.assess_trade_in` · أمر · idempotent
يسجّل الفحص والدرجة والعرض، وإقرارات البائع.
- **من:** `trade_in.create` · **الميزة:** `trade_in` · **الثوابت:** 15
```ts
in:  { trade_in_id: uuid, version: int, variant_id: uuid, grade: string, battery_health_pct?: int,
       checks: { find_my_off: boolean, frp_off: boolean, mdm_free: boolean, carrier_unlocked: boolean,
                 blocklist: 'clear'|'flagged'|'unknown', notes?: string },
       accessories?: string[], needs_refurbishment: boolean,
       declarations: { ownership: boolean, data_erased: boolean },
       offer?: money /* default from trade_in_prices */ }
out: { status: 'assessed', offer: money, matrix_price: money | null }
```
- **الأخطاء:** `device_lock_active` (قفل حساب، أو FRP، أو MDM، أو مبلّغ عنه)، `ownership_declaration_required`، `amount_out_of_range`، `version_conflict`.
- **الآثار:** `trade_ins` (`assessed`).

#### `api.accept_trade_in` · أمر · idempotent
يتم الشراء منفصلًا عن بيع: يدفع للبائع، ويُدخل الجهاز المخزون أو التجديد.
- **من:** `trade_in.accept`، وما فوق الحد بموافقة · **الميزة:** `trade_in` · **الثوابت:** 1، 2، 6، 15
```ts
in:  { trade_in_id: uuid, agreed_price?: money /* default offer */,
       payout: { method: 'cash'|'bank_transfer'|'store_credit', reference?: string },
       shift_id?: uuid /* required for cash */, approval?: Approval }
out: { unit: UnitSummary, purchase_no: string, paid: money }
```
- **الأخطاء:** `cash_exceeds_drawer`، `shift_required`، `customer_required` (`store_credit`).
- **الشروط:** الشراء `assessed`.
- **الآثار:**
  - الوحدة: `device_units`، أو الصف نفسه إن باعه المحل من قبل (3.9)، بحالة `in_stock` أو `in_repair` و`condition = 'used'`. ومعها `unit_costs` (تكلفة بعينها = السعر المتفق عليه، بلا ضريبة مدخلات)، و`unit_events`.
  - المخزون: `stock_movements`، و`stock_levels`.
  - الدفع: `cash_movements` (`trade_in_payout`)، أو `store_credit_ledger`.
  - `trade_ins` (`completed`، ورقم سند الشراء). سند الشراء ليس فاتورة ضريبية.

#### `api.cancel_trade_in` · أمر · idempotent
- **من:** `trade_in.create` · **الميزة:** `trade_in`
```ts
in:  { trade_in_id: uuid, reason: string }
out: { status: 'canceled' }
```
- **الآثار:** `trade_ins` (`canceled`).

#### `api.start_refurbishment` · أمر · idempotent
ينقل جهازًا مستعملًا أو معيبًا يملكه المحل إلى التجديد.
- **من:** `inventory.adjust` · **الميزة:** `trade_in` · **الثوابت:** 2
```ts
in:  { unit_id: uuid, note?: string }
out: { unit: UnitSummary }
```
- **الشروط:** الوحدة `in_stock` أو `faulty`، وحالتها `used` أو `refurbished`، أو معيبة من مرتجع.
- **الآثار:** `device_units` (`in_repair`)، `stock_levels`، `unit_events`.

#### `api.finish_refurbishment` · أمر · idempotent
ينهي التجديد: يستهلك القطع ويضيف تكلفتها إلى الجهاز، ويحدد الدرجة والسعر.
- **من:** `inventory.adjust` · **الميزة:** `trade_in` · **الثوابت:** 2، 12
```ts
in:  { unit_id: uuid, parts?: { variant_id: uuid, qty: int }[], grade: string, price: money,
       condition?: 'used'|'refurbished' }
out: { unit: UnitSummary, cost_added: money | null }
```
- **الأخطاء:** `insufficient_stock`، `amount_out_of_range`.
- **الآثار:** `stock_movements` للقطع بمتوسطها، و`unit_costs` (+ تكلفة القطع)، و`device_units` (`in_stock`)، و`stock_levels`، و`unit_events`.

#### `api.list_customers` · استعلام · بلا أثر
- **من:** `customers.view` · **الميزة:** `customers` · **الثوابت:** 13
```ts
in:  { q?: string /* phone or name */, tier?: string, page?: Page }
out: Paged<{ id: uuid, name: string, phone: string, tier: string | null, points: int | null,
             store_credit: money, last_visit_at: ts | null }>
```

#### `api.get_customer` · استعلام · بلا أثر
ملف العميل: مستنداته، وأجهزته وضماناتها، وصيانته، وشراء المستعمل منه، ورصيده، ونقاطه، وموافقاته.
- **من:** `customers.view` · **الميزة:** `customers` · **الثوابت:** 10، 13
```ts
in:  { customer_id: uuid }
out: { customer: object, documents: DocumentSummary[],
       devices: { unit_id: uuid, imei1: string, label: string, sold_at: ts, warranty_until: date | null }[],
       repairs: object[], trade_ins: object[],
       store_credit: { balance: money, ledger: object[] }, loyalty: { points: int, tier: string, ledger: object[] } | null,
       consents: { channel: string, purpose: string, granted: boolean, at: ts, evidence: string }[] }
```

#### `api.check_warranty` · استعلام · بلا أثر
ضمان جهاز بالـIMEI أو بالفاتورة. الخادم يحسب الانتهاء من تاريخ التسليم.
- **من:** `customers.view` أو `repairs.intake` · **الميزة:** `customers`
```ts
in:  { imei?: string, document_id?: uuid }
out: { items: { unit_id: uuid, imei1: string, document_no: string, delivered_at: ts,
                customer_until: date | null, supplier_until: date | null, active: boolean }[] }
```

#### `api.get_returnable_lines` · استعلام · بلا أثر
ما يمكن إرجاعه من فاتورة: الكميات، والـIMEI، وسقف كل وسيلة استرداد، وحال مدة الإرجاع.
- **من:** `returns.create` · **الميزة:** `returns` · **الثوابت:** 4، 6
```ts
in:  { document_id: uuid }
out: { lines: { line_id: uuid, description: string, sold_qty: int, returnable_qty: int, unit_imei: string | null,
                amount_per_unit: money }[],
       refund_caps: { tender: string, max: money }[],
       window: { days_since: int, window_days: int, expired: boolean } }
```

#### `api.list_trade_ins` · استعلام · بلا أثر
- **من:** `trade_in.create` · **الميزة:** `trade_in`
```ts
in:  { status?: string, from?: date, to?: date, page?: Page }
out: Paged<{ id: uuid, trade_in_no: string, status: string, device_label: string, offer: money | null,
             agreed_price: money | null, created_at: ts }>
```

#### `api.get_trade_in` · استعلام · بلا أثر
رقم هوية البائع يظهر كاملًا لمن يملك `trade_in.accept`، ولغيره آخر 4 أرقام.
- **من:** `trade_in.create` · **الميزة:** `trade_in` · **الثوابت:** 15
```ts
in:  { trade_in_id: uuid }
out: { trade_in: object, seller: { customer_id: uuid, name: string, id_type: string, id_number: string },
       checks: object, photos: uuid[], unit_id: uuid | null }
```

#### `api.get_trade_in_quote` · استعلام · بلا أثر
السعر المقترح من الجدول، مع خصومات البطارية والملحقات الناقصة.
- **من:** `trade_in.create` · **الميزة:** `trade_in`
```ts
in:  { variant_id: uuid, grade: string, battery_health_pct?: int, missing_accessories?: string[] }
out: { matrix_price: money | null, deductions: { reason: string, amount: money }[], suggested: money | null }
```

### M4: الصيانة

**المبادئ:**
- جهاز العميل ليس وحدة مخزون. بياناته في التذكرة، وإن كان المحل باعه ارتبطت التذكرة بوحدته (`unit_id`) تلقائيًا من الـIMEI.
- شاشة الاستلام تستدعي بالتتابع `create_repair_ticket`، ثم `set_repair_estimate`، ثم `record_repair_decision`، ثم `take_repair_deposit`، ولكل أمر مفتاحه. فلا يحتاج «الاستلام مع الموافقة» أمرًا خاصًا.
- القطع تُحجز عند الموافقة، وتُستهلك من المخزون عند التسليم، حين يُعترف بالإيراد.
- ترقيم التذاكر من `doc_counters` (`R-000123`)، فهي ليست مستندًا ضريبيًا.

#### `api.create_repair_ticket` · أمر · idempotent
يستلم جهاز العميل: الحالة الظاهرة، وقائمة الفحص، والصور، والملحقات، ورمز القفل، وقبول الشروط بنسختها.
- **من:** `repairs.intake` · **الميزة:** `repairs`، و`customers` · **الثوابت:** 13، 14
```ts
in:  { customer_id: uuid,
       device: { imei?: string, serial_no?: string, brand: string, model: string, color?: string,
                 description?: string },
       problem: string,
       checklist: { item_key: string, state: 'ok'|'faulty'|'not_tested'|'na' }[] /* covers every required item */,
       condition_notes?: string, accessories?: string[], photo_attachment_ids?: uuid[],
       passcode?: { kind: 'pin'|'pattern'|'password'|'none', value?: string },
       acceptance: { terms_version: int /* must equal current */, method: 'signature'|'in_person',
                     signature_attachment_id?: uuid /* required for signature */ },
       warranty_of_ticket_id?: uuid, warranty_of_unit_id?: uuid,
       priority?: 'normal'|'urgent', promised_at?: ts, assign_to_member_id?: uuid,
       updates_consent?: boolean /* whatsapp service updates */ }
out: { ticket_id: uuid, ticket_no: string, linked_unit_id: uuid | null,
       tracking_path: string /* /r/<token>, shown once to share */, warranty: { covered: boolean, until: date | null } | null }
```
- **الأخطاء:** `customer_required`، `imei_invalid`، `warranty_expired`، `validation_failed` (`checklist` ناقصة، أو `terms_version` قديمة).
- **الشروط:**
  - تذكرة الضمان تشير إلى تذكرة مسلّمة أو وحدة مبيعة، وضمانها ساري.
  - لا صورة هوية بين المرفقات (الثابت 15).
- **الآثار:**
  - التذكرة: `repair_tickets` (`received`)، و`repair_events`، و`attachments` (ربط الصور والتوقيع)، و`repair_links` (بصمة الرمز لا الرمز).
  - السر: `repair_secrets`، جدول بلا صلاحية `select` لأي دور ولا قاعدة وصول تفتحه، فلا يقرؤه إلا `reveal_repair_passcode`. يُحذف عند التسليم أو الإغلاق. **افتراض:** بلا تشفير داخل القاعدة لأن الخطة (3.3) تتجنب `pgcrypto`، ويكفي تشفير القرص عند المزود مع الحذف المبكر.
  - العميل: `customer_consents` (`whatsapp`، `service_updates`، الدليل `in_person`) إن أُرسل `updates_consent`.

#### `api.update_repair_ticket` · أمر · idempotent
يعدّل بيانات التذكرة غير المالية: وصف العطل، والملاحظات، والموعد، والأولوية، والملحقات.
- **من:** `repairs.intake` · **الميزة:** `repairs`
```ts
in:  { ticket_id: uuid, version: int, problem?: string, condition_notes?: string, accessories?: string[],
       promised_at?: ts, priority?: 'normal'|'urgent', device?: { color?: string, description?: string } }
out: { ticket_id: uuid, version: int }
```
- **الأخطاء:** `version_conflict`.
- **الشروط:** التذكرة ليست `delivered` ولا `closed_unrepaired`. الـIMEI والطراز لا يتغيران بعد الاستلام.
- **الآثار:** `repair_tickets`، `repair_events`.

#### `api.assign_repair` · أمر · idempotent
يسند التذكرة إلى فني، أو يلغي الإسناد.
- **من:** `repairs.manage` · **الميزة:** `repairs`
```ts
in:  { ticket_id: uuid, member_id: uuid | null }
out: { ticket_id: uuid, assigned_to: uuid | null }
```
- **الشروط:** العضو فعّال في فرع التذكرة ويملك `repairs.work`.
- **الآثار:** `repair_tickets.assigned_to`، `repair_events`.

#### `api.set_repair_estimate` · أمر · idempotent
يسجّل التشخيص والتقدير نسخةً جديدة، وينقل التذكرة إلى انتظار الموافقة. السعر حر، لأن موافقة العميل هي الضابط.
- **من:** `repairs.diagnose` · **الميزة:** `repairs`، و`messages` للإرسال · **الثوابت:** 8، 14
```ts
in:  { ticket_id: uuid, diagnosis: string,
       lines: { kind: 'service'|'part', variant_id: uuid /* product type service or part */, qty: int,
                unit_price?: money /* default variant price, VAT-inclusive */, description?: string }[],
       estimated_ready_at?: ts, valid_days?: int /* default 7 */, send_to_customer?: boolean }
out: { estimate_id: uuid, version: int, lines: PricedLine[], totals: Totals,
       parts_availability: { variant_id: uuid, needed: int, available: int }[], message_queued: boolean }
```
- **الأخطاء:** `amount_out_of_range`، `consent_missing` و`message_credits_insufficient` (مع `send_to_customer`).
- **الشروط:** الحالة `received` أو `diagnosing`، أو ما بعد الموافقة بتقدير يختلف عن المعتمد (3.5). تذكرة الضمان تقديرها صفر.
- **الآثار:** `repair_estimates` (نسخة جديدة، والقديمة تبقى)، `repair_estimate_lines` بأسعار `private.price_lines()`، `repair_tickets` (`awaiting_approval`)، `repair_events`، و`messages` و`outbox` و`message_credit_ledger` إن أُرسل. الحجز السابق يبقى حتى القرار الجديد.

#### `api.record_repair_decision` · أمر · idempotent
يسجّل موافقة العميل أو رفضه لآخر نسخة تقدير، حضوريًا أو بتوقيع.
- **من:** `repairs.intake` · **الميزة:** `repairs` · **الثوابت:** 2، 14
```ts
in:  { ticket_id: uuid, estimate_version: int, decision: 'approve'|'decline',
       evidence: { method: 'signature'|'in_person', signature_attachment_id?: uuid }, note?: string }
out: { status: 'approved'|'declined', reserved_parts: { variant_id: uuid, qty: int }[],
       backordered_parts: { variant_id: uuid, qty: int }[] }
```
- **الأخطاء:** `estimate_required`، `state_conflict` (النسخة ليست الأخيرة).
- **الشروط:** الحالة `awaiting_approval`. الدليل `in_person` يسجّل اسم الموظف تلقائيًا.
- **الآثار:**
  - `repair_approvals` (القناة، والدليل، والوقت، والنسخة، والموظف)، `repair_tickets`، `repair_events`.
  - عند الموافقة: لكل سطر قطعة متاح صف `repair_parts` (`reserved`)، و`stock_levels.reserved`. وما لا يتوفر يُعاد في `backordered_parts`.
  - عند رفض نسخة معدّلة: تُحرَّر حجوزات النسخة السابقة.

#### `api.take_repair_deposit` · أمر · idempotent
يأخذ عربونًا بفاتورة دفعة مقدمة (386) مستقلة، في الوردية والدفتر.
- **من:** `repairs.deliver` · **الميزة:** `repairs` · **الثوابت:** 4، 5، 6، 8، 9
```ts
in:  { ticket_id: uuid, amount: money /* > 0 */, payments: PaymentInput[], shift_id?: uuid /* required for cash */ }
out: { document: DocumentSummary, deposits_total: money }
```
- **الأخطاء:** `estimate_required`، `deposit_exceeds_estimate`، `payments_mismatch`، `tender_not_allowed` (`trade_in`)، `shift_required`، `issuing_unit_not_ready`، `shop_profile_incomplete`.
- **الشروط:** التذكرة مفتوحة ولها تقدير. مجموع العربون لا يتجاوز إجمالي آخر تقدير.
- **الآثار:** فاتورة 386 بسطر «دفعة مقدمة للتذكرة» بالفئة `S`، و`payments`، و`cash_movements` عبر الوردية، و`zatca_documents`، و`repair_tickets.deposits_total`، و`repair_events`، و`daily_stats`.

#### `api.add_repair_part` · أمر · idempotent
يحجز قطعة للتذكرة: لسطر في التقدير المعتمد، أو مستهلكًا داخليًا بلا فوترة (لاصق، براغٍ).
- **من:** `repairs.work`، ومسند إليه أو `repairs.manage` · **الميزة:** `repairs` · **الثوابت:** 2، 12، 14
```ts
in:  { ticket_id: uuid, variant_id: uuid, qty: int, unit_id?: uuid /* serialized part */,
       estimate_line_id?: uuid /* absent: unbilled consumable */ }
out: { repair_part_id: uuid, status: 'reserved' }
```
- **الأخطاء:** `repair_approval_required`، `technician_not_assigned`، `insufficient_stock`، `unit_not_available`.
- **الشروط:** موافقة مسجلة على آخر تقدير. القطعة المفوترة لا تتجاوز كمية سطرها. القطعة الإضافية المفوترة تحتاج تقديرًا جديدًا.
- **الآثار:** `repair_parts` (`reserved`)، `stock_levels.reserved`، `repair_events`. تكلفة المستهلك الداخلي تُضاف عند التسليم إلى تكلفة سطر الخدمة في `line_costs`.

#### `api.remove_repair_part` · أمر · idempotent
يفك حجز قطعة: تعود للمخزون، أو تُتلف إن تلفت أثناء التركيب.
- **من:** `repairs.work`، ومسند إليه أو `repairs.manage` · **الميزة:** `repairs` · **الثوابت:** 2
```ts
in:  { repair_part_id: uuid, disposition: 'return_to_stock'|'scrapped', reason?: string /* required for scrapped */ }
out: { status: 'released'|'scrapped' }
```
- **الأخطاء:** `technician_not_assigned`، `reason_required`.
- **الشروط:** القطعة `reserved`.
- **الآثار:** `repair_parts`، `stock_levels.reserved`. الإتلاف يكتب `stock_adjustments` بسبب `damaged`، و`stock_movements`، و`unit_events` للقطعة المتسلسلة.

#### `api.start_repair` · أمر · idempotent
يبدأ الإصلاح. لا يمر إلا بموافقة مسجلة على آخر تقدير.
- **من:** `repairs.work`، ومسند إليه · **الميزة:** `repairs` · **الثوابت:** 14
```ts
in:  { ticket_id: uuid, note?: string }
out: { status: 'in_repair', started_at: ts }
```
- **الأخطاء:** `repair_approval_required`، `technician_not_assigned`.
- **الشروط:** الحالة `approved`. التذكرة غير المسندة تُسند لمن بدأها إن ملك `repairs.work`.
- **الآثار:** `repair_tickets` (`in_repair`، `started_at`)، `repair_events`.

#### `api.move_repair` · أمر · idempotent
ينقل التذكرة بين حالات العمل: التشخيص، وانتظار القطع، والإصلاح، والفحص.
- **من:** `repairs.diagnose` إلى `diagnosing`، و`repairs.work` ومسند إليه لغيرها · **الميزة:** `repairs` · **الثوابت:** 14
```ts
in:  { ticket_id: uuid, to: 'diagnosing'|'waiting_parts'|'in_repair'|'qc', note?: string }
out: { status: string }
```
- **الأخطاء:** `repair_approval_required` (إلى `in_repair`)، `technician_not_assigned`.
- **الشروط:** الانتقال في جدول 3.5.
- **الآثار:** `repair_tickets`، `repair_events`.

#### `api.record_repair_qc` · أمر · idempotent
يسجّل فحص الجودة بقائمته. النجاح يجعل الجهاز جاهزًا، والفشل يعيده للإصلاح.
- **من:** `repairs.qc` · **الميزة:** `repairs`، و`messages` للإبلاغ
```ts
in:  { ticket_id: uuid, results: { item_key: string, passed: boolean, note?: string }[],
       passed: boolean, notify_customer?: boolean }
out: { status: 'ready'|'in_repair', message_queued: boolean, message_skipped_reason: string | null }
```
- **الأخطاء:** `qc_required` (`passed = true` وفي القائمة بند فاشل أو ناقص).
- **الشروط:** الحالة `qc`.
- **الآثار:** `repair_events` (النتائج)، `repair_tickets` (`ready_at`). الإبلاغ يكتب `messages` و`outbox` و`message_credit_ledger`. غياب الموافقة أو الرصيد لا يُفشل الفحص، ويعود سببه في `message_skipped_reason`.

#### `api.deliver_repair` · أمر · idempotent · (تصفية)
يسلّم الجهاز: فاتورة 388 بالتقدير المعتمد تخصم كل عربون، واستهلاك القطع، والضمان، وحذف رمز القفل.
- **من:** `repairs.deliver`، والخصم بـ`pos.discount` حتى حده · **الميزة:** `repairs`، و`loyalty` للنقاط · **الثوابت:** 2، 4، 5، 6، 8، 9، 10، 12
```ts
in:  { ticket_id: uuid, payments: PaymentInput[] /* may be empty when deposits cover all */,
       shift_id?: uuid, doc_discount?: LineDiscount, approval?: Approval,
       invoice: { subtype: 'simplified'|'standard', buyer?: Buyer },
       expected_amount_due?: money,
       handover: { method: 'signature'|'in_person', signature_attachment_id?: uuid, collected_by?: string } }
out: { document: DocumentSummary, refund_note: DocumentSummary | null, change: money,
       warranty_until: date | null, loyalty?: { earned: int, balance: int, tier: string } }
```
- **الأخطاء:** `payments_mismatch`، `price_changed`، `discount_invalid`، `shift_required`، `buyer_details_required`، `issuing_unit_not_ready`، `shop_profile_incomplete`.
- **الشروط:**
  - الحالة `ready`.
  - الأسطر هي أسطر آخر تقدير معتمد، مسعّرة بـ`private.price_lines()`.
  - `prepaid_amount` مجموع فواتير 386 للتذكرة. إن زاد على الإجمالي: 381 جزئي على 386 بالفائض ويُرد، ثم تخصم 388 الباقي.
- **الآثار:**
  - المستند: 388 بـ`billing_reference` لكل 386 ومجاميع الدفعة المقدمة (KSA-31 إلى 34)، و`payments`، و`line_costs` (القطع بمتوسطها، ومعها المستهلك الداخلي)، و`zatca_documents`.
  - المخزون: `repair_parts` (`consumed`)، و`stock_movements`، و`stock_levels`.
  - العميل: `warranties` (`repair_months`، وتذكرة الضمان لا تمدد الأصلي)، و`loyalty_ledger`.
  - التذكرة: `repair_tickets` (`delivered`)، وحذف `repair_secrets`، و`repair_events`.
  - أخرى: `outbox`، و`daily_stats`.

#### `api.close_repair_unrepaired` · أمر · idempotent · (تصفية)
يغلق تذكرة بلا إصلاح: رفض، أو تعذّر، أو انسحاب، أو جهاز متروك. يحرر القطع، ويأخذ رسم فحص إن وُجد، ويرد فائض العربون.
- **من:** `repairs.deliver` · **الميزة:** `repairs` · **الثوابت:** 2، 4، 5، 6، 8
```ts
in:  { ticket_id: uuid, reason: 'declined'|'unrepairable'|'customer_withdrew'|'abandoned', note?: string,
       inspection_fee?: { variant_id: uuid /* service */, amount: money },
       payments?: PaymentInput[] /* fee beyond deposits */, refund_tender?: 'cash'|'card'|'bank_transfer'|'store_credit',
       shift_id?: uuid, handover?: { method: 'signature'|'in_person', signature_attachment_id?: uuid } }
out: { fee_document: DocumentSummary | null, credit_notes: DocumentSummary[], refunded: money }
```
- **الأخطاء:** `payments_mismatch`، `cash_exceeds_drawer`، `shift_required`، `reason_required`.
- **الشروط:**
  - الحالة من `received` حتى `in_repair`، أو `declined` (3.5).
  - `abandoned` بعد `abandon_notice_days` من آخر إشعار للعميل.
- **الآثار:**
  - `repair_parts` (`released`)، و`stock_levels.reserved`.
  - **العربون بلا رسم:** 381 كامل على كل 386 ويُرد. **مع رسم:** 381 جزئي بالفائض، ثم 388 بالرسم تخصم الباقي.
  - `payments`، و`cash_movements`، و`zatca_documents`، وحذف `repair_secrets`، و`repair_tickets` (`closed_unrepaired`)، و`repair_events`، و`daily_stats`.

#### `api.add_repair_note` · أمر · idempotent
ملاحظة داخلية، أو ملاحظة تظهر للعميل في صفحة التتبع.
- **من:** `repairs.intake` أو `repairs.work` · **الميزة:** `repairs`
```ts
in:  { ticket_id: uuid, body: string, visibility: 'internal'|'customer' }
out: { note_id: uuid }
```
- **الآثار:** `repair_notes`.

#### `api.send_repair_update` · أمر · idempotent
يرسل للعميل تحديثًا بقالب معتمد عبر واتساب. رسالة خدمة، تحتاج موافقة `service_updates`.
- **من:** `messages.send` · **الميزة:** `messages`، و`repairs`
```ts
in:  { ticket_id: uuid, template: 'received'|'estimate_ready'|'ready_for_pickup'|'pickup_reminder' }
out: { message_id: uuid, credits_left: int }
```
- **الأخطاء:** `consent_missing`، `message_credits_insufficient`، `phone_invalid`.
- **الآثار:** `messages`، `outbox`، `message_credit_ledger` (−1)، `repair_events`.

#### `api.reveal_repair_passcode` · قراءة مدققة
يكشف رمز قفل الجهاز للفني، ويسجّل من كشفه ومتى.
- **من:** `repairs.work` ومسند إليه، أو `repairs.manage` · **الميزة:** `repairs`
```ts
in:  { ticket_id: uuid, reason?: string }
out: { kind: 'pin'|'pattern'|'password'|'none', value: string | null }
```
- **الأخطاء:** `technician_not_assigned`، `not_found` (حُذف بعد التسليم).
- **الآثار:** `audit_events` (حساس)، `repair_events`. لا مفتاح تكرار، لأن الرد سر لا يُحفظ في `private.idempotency` (1.1).

#### `api.public_get_repair_status` · عام · بلا أثر
صفحة التتبع للعميل برمز الرابط: الحالة، والتقدير المنتظر، وملاحظات العميل. لا اسم ولا جوال.
- **من:** زائر برمز صالح · **الميزة:** `repairs` (استُحقت يومًا)
```ts
in:  { token: string }
out: { shop: { name: string, phone: string | null, branch_name: string }, ticket_no: string,
       status: string, device_label: string, promised_at: ts | null,
       estimate: { version: int, lines: { description: string, amount: money }[], total: money,
                   valid_until: date, awaiting_response: boolean } | null,
       deposits_total: money, notes: { at: ts, body: string }[], timeline: { status: string, at: ts }[] }
```
- **الأخطاء:** `repair_link_invalid`، `rate_limited`.
- **الشروط:** الرمز يُقارن ببصمته في `repair_links`. ينتهي بعد 30 يومًا من إغلاق التذكرة.

#### `api.public_respond_repair_estimate` · عام · idempotent
موافقة العميل أو رفضه من الرابط، على نسخة التقدير التي يراها.
- **من:** زائر برمز صالح · **الميزة:** `repairs` · **الثوابت:** 14
```ts
in:  { token: string, estimate_version: int, decision: 'approve'|'decline' }
out: { status: 'approved'|'declined' }
```
- **الأخطاء:** `repair_link_invalid`، `rate_limited`، `state_conflict` (ليست آخر نسخة، أو التذكرة ليست `awaiting_approval`).
- **الآثار:** كـ`record_repair_decision` بالقناة `link`، والدليل وقت الرد ونسخة التقدير. **افتراض:** لا تُحفظ بصمة جهاز العميل ولا عنوانه الشبكي، فالرمز نفسه هو الدليل.

#### `api.list_repair_tickets` · استعلام · بلا أثر
لوحة الصيانة ولوحة الفني. `overdue` محسوب من `promised_at`، وللجاهز غير المستلَم من `ready_at`.
- **من:** `repairs.view` · **الميزة:** `repairs`
```ts
in:  { status?: string[], assigned_to?: uuid | 'me' | 'none', overdue?: boolean,
       q?: string /* ticket_no, phone, imei */, page?: Page }
out: Paged<{ id: uuid, ticket_no: string, status: string, customer_name: string, device_label: string,
             assigned_to: string | null, priority: string, promised_at: ts | null, overdue: boolean,
             estimate_total: money | null, deposits_total: money, created_at: ts }>
```

#### `api.get_repair_ticket` · استعلام · بلا أثر
التذكرة كاملة. تكلفة القطع `null` بلا `cost.view`.
- **من:** `repairs.view` · **الميزة:** `repairs` · **الثوابت:** 12
```ts
in:  { ticket_id: uuid }
out: { ticket: object, customer: { id: uuid, name: string, phone: string },
       device: object, linked_unit: UnitSummary | null, checklist: object[], photos: uuid[],
       estimates: { version: int, lines: PricedLine[], totals: Totals, created_at: ts, by: string }[],
       approvals: { version: int, decision: string, channel: string, at: ts, by: string | null }[],
       parts: { id: uuid, variant_id: uuid, qty: int, status: string, billed: boolean, cost: money | null }[],
       deposits: DocumentSummary[], invoice: DocumentSummary | null,
       events: { type: string, from: string | null, to: string | null, at: ts, by: string }[],
       notes: object[], has_passcode: boolean, tracking_path: string | null }
```

#### `api.get_repair_message_preview` · استعلام · بلا أثر
نص الرسالة كما سيصل، وحال الموافقة والرصيد، قبل الإرسال.
- **من:** `repairs.view` · **الميزة:** `repairs`
```ts
in:  { ticket_id: uuid, template: 'received'|'estimate_ready'|'ready_for_pickup'|'pickup_reminder' }
out: { text: string, phone: string, consent: boolean, credits_needed: int, credits_left: int | null }
```

### M5: الشراء والموردون

**المبادئ:**
- التكلفة في الشراء بلا ضريبة، لأن ضريبة المدخلات تُسترد للمسجل. **افتراض:** المحل غير المسجل في الضريبة يحمّل ضريبة المورد على التكلفة.
- الاستلام نفسه `receive_goods` في M1. حقله `rma_return_id` هو `supplier_returns.id` من هذا القسم.
- رصيد المورد محسوب لا مخزّن (3.7).
- **تعديل التكلفة بعد الاستلام (D18، وIAS 2.11):** الشحن والجمارك والتخليص والتأمين تُضاف إلى تكلفة المخزون، والتخفيض اللاحق من المورد يُنقصها. وكلاهما بآلية واحدة:
  - يوزَّع المبلغ على أسطر الاستلام المعنية بنسبة قيمتها، بطريقة أكبر الباقي.
  - ما بقي في المخزون تتغير تكلفته: `variant_costs` للكمية، و`unit_costs` للوحدة بعينها.
  - وما بيع منه قبل التعديل يذهب فرقه إلى تكلفة المبيعات في القيد.
  - هي آلية فرق السعر نفسها في `record_supplier_bill`.

#### `api.create_supplier` · أمر · idempotent
- **من:** `suppliers.manage` · **الميزة:** `purchasing` · **الثوابت:** 13
```ts
in:  { name: string, vat_number?: string, cr_number?: string, phone?: string, email?: string,
       address?: Address, payment_terms_days?: int /* 0..180, default 0 */, notes?: string }
out: { supplier_id: uuid }
```
- **الأخطاء:** `vat_number_invalid`، `cr_number_invalid`، `phone_invalid`.
- **الآثار:** `suppliers`.

#### `api.update_supplier` · أمر · idempotent
يعدّل المورد، أو يوقفه إن لم يبقَ له رصيد ولا أمر مفتوح.
- **من:** `suppliers.manage` · **الميزة:** `purchasing`
```ts
in:  { supplier_id: uuid, version: int, name?: string, vat_number?: string, cr_number?: string,
       phone?: string, email?: string, address?: Address, payment_terms_days?: int, notes?: string,
       active?: boolean }
out: { supplier_id: uuid, version: int }
```
- **الأخطاء:** `vat_number_invalid`، `cr_number_invalid`، `phone_invalid`، `supplier_has_balance` (عند الإيقاف)، `version_conflict`.
- **الآثار:** `suppliers`.

#### `api.create_purchase_order` · أمر · idempotent
ينشئ أمر شراء مسودة لفرع الاستلام (الفرع النشط).
- **من:** `purchasing.order` · **الميزة:** `purchasing`
```ts
in:  { supplier_id: uuid, lines: { variant_id: uuid, qty: int /* >= 1 */, unit_cost: money /* VAT-exclusive */ }[],
       expected_at?: date, note?: string }
out: { purchase_order_id: uuid, po_no: string }
```
- **الأخطاء:** `amount_out_of_range`، `state_conflict` (المورد موقوف).
- **الآثار:** `purchase_orders` (`draft`)، `purchase_order_lines`.

#### `api.update_purchase_order` · أمر · idempotent
يستبدل أسطر المسودة وملاحظتها.
- **من:** `purchasing.order` · **الميزة:** `purchasing`
```ts
in:  { purchase_order_id: uuid, version: int, lines?: { variant_id: uuid, qty: int, unit_cost: money }[],
       expected_at?: date, note?: string }
out: { purchase_order_id: uuid, version: int }
```
- **الأخطاء:** `amount_out_of_range`، `version_conflict`.
- **الشروط:** الحالة `draft`.
- **الآثار:** `purchase_orders`، `purchase_order_lines`.

#### `api.send_purchase_order` · أمر · idempotent
يعتمد الأمر ويجعله قابلًا للاستلام. الإرسال الفعلي للمورد ملف PDF من الواجهة.
- **من:** `purchasing.order` · **الميزة:** `purchasing`
```ts
in:  { purchase_order_id: uuid }
out: { status: 'sent', sent_at: ts }
```
- **الشروط:** الحالة `draft`، وفيه سطر واحد على الأقل.
- **الآثار:** `purchase_orders`.

#### `api.cancel_purchase_order` · أمر · idempotent
- **من:** `purchasing.order` · **الميزة:** `purchasing`
```ts
in:  { purchase_order_id: uuid, reason: string }
out: { status: 'canceled' }
```
- **الأخطاء:** `reason_required`.
- **الشروط:** الحالة `draft` أو `sent`، بلا أي استلام.
- **الآثار:** `purchase_orders`.

#### `api.close_purchase_order` · أمر · idempotent
إقفال قصير: الباقي غير المستلم لن يصل.
- **من:** `purchasing.order` · **الميزة:** `purchasing`
```ts
in:  { purchase_order_id: uuid, reason: string }
out: { status: 'closed', canceled_qty: int }
```
- **الشروط:** الحالة `partially_received`.
- **الآثار:** `purchase_orders`، `purchase_order_lines.canceled_qty`.

#### `api.record_supplier_bill` · أمر · idempotent
يسجّل فاتورة المورد مطابقةً للاستلام (مطابقة ثلاثية)، ويعيد تقييم المتبقي إن اختلف السعر.
- **من:** `purchasing.bill` · **الميزة:** `purchasing` · **الثوابت:** 2، 12
```ts
in:  { supplier_id: uuid, supplier_invoice_no: string, invoice_date: date, due_date?: date,
       lines: { receipt_line_id?: uuid /* stock lines */,
                landed_cost_for?: uuid[] /* receipt ids: freight, customs, clearance, insurance */,
                description?: string, qty: int,
                unit_cost: money /* VAT-exclusive */, vat_rate_bp: bp }[],
       vat_total: money /* as printed on the supplier invoice */, attachment_ids?: uuid[] }
out: { bill_id: uuid, total: money, revaluation: money | null /* null without cost.view */ }
```
- **الأخطاء:** `bill_exceeds_received`، `supplier_bill_duplicate`، `amount_out_of_range`، `validation_failed` (`vat_total` بعيد عن المحسوب).
- **الشروط:**
  - الكمية المفوترة لكل سطر استلام ≤ المستلم غير المفوتر.
  - `vat_total` يُقبل كما طبعه المورد، بفرق تقريب لا يتجاوز هللة لكل سطر.
  - **سطر `landed_cost_for`** تكلفة إضافية على استلامات المحل المذكورة، ولو كانت من مورد آخر. فشركة الشحن أو المخلّص مورد يسجّل فاتورته هنا. يوزَّع على أسطرها كما في مبادئ M5.
  - السطر بلا `receipt_line_id` ولا `landed_cost_for` خدمة أو مصروف من المورد، ولا يمس المخزون.
- **الآثار:**
  - `supplier_bills`، `supplier_bill_lines`.
  - فرق السعر عن تكلفة الاستلام، وسطر `landed_cost_for`: يعدّل `variant_costs` للكمية الباقية، و`unit_costs` للوحدات الباقية. وما بيع منها قبل الفاتورة يذهب فرقه إلى تكلفة المبيعات في القيد.
  - قيد الفاتورة في `journal_entries` و`journal_lines` (المخزون، وضريبة المدخلات، والمورد).

#### `api.record_supplier_payment` · أمر · idempotent
يسجّل دفعة للمورد ويوزّعها على فواتيره، الأقدم أولًا إن لم يُحدَّد.
- **من:** `purchasing.pay` · **الميزة:** `purchasing` · **الثوابت:** 6
```ts
in:  { supplier_id: uuid, amount: money /* > 0 */,
       source: 'drawer'|'safe'|'bank', method: 'cash'|'bank_transfer'|'card'|'cheque', reference?: string,
       paid_on?: date /* default today */, shift_id?: uuid /* required for drawer */,
       allocations?: { bill_id: uuid, amount: money }[] }
out: { payment_id: uuid, balance_after: money }
```
- **الأخطاء:** `payment_exceeds_balance`، `cash_exceeds_drawer`، `shift_required`، `period_locked`.
- **الشروط:** المبلغ ≤ رصيد المورد. مجموع التوزيع = المبلغ، وكل توزيع ≤ المتبقي من فاتورته.
- **الآثار:** `supplier_payments`، `supplier_payment_allocations`، و`cash_movements` (`supplier_payment`) إن كان من الدرج، وقيد الدفعة.

#### `api.create_supplier_return` · أمر · idempotent
يعيد أجهزة أو كميات للمورد، لعيب أو خطأ أو إصلاح بالضمان. تخرج من المخزون بتكلفتها.
- **من:** `purchasing.return` · **الميزة:** `purchasing` · **الثوابت:** 1، 2
```ts
in:  { supplier_id: uuid, reason: 'defective'|'wrong_item'|'excess'|'warranty_repair',
       lines: ({ unit_id: uuid } | { variant_id: uuid, qty: int })[], rma_no?: string, note?: string }
out: { supplier_return_id: uuid, return_no: string, value: money | null }
```
- **الأخطاء:** `unit_not_available`، `insufficient_stock`.
- **الشروط:** الوحدة `in_stock` أو `faulty` في الفرع النشط.
- **الآثار:**
  - `supplier_returns`، `supplier_return_lines` (بتكلفة الاقتناء للوحدة، وبالمتوسط للكمية).
  - الوحدات `returned_to_supplier`، و`unit_events`، و`stock_movements`، و`stock_levels`.
  - `warranty_repair` ينتظر عودة الجهاز بـ`receive_goods` (`rma_return_id`). وغيره ينتظر إشعار المورد، وقيمته مستحقة على المورد حتى يُسجَّل.

#### `api.record_supplier_credit` · أمر · idempotent
يسجّل إشعارًا دائنًا من المورد: عن مرتجع، أو تخفيض لاحق على فاتورة.
- **من:** `purchasing.bill` · **الميزة:** `purchasing`
```ts
in:  { supplier_id: uuid, supplier_credit_no: string, credit_date: date,
       supplier_return_id?: uuid, bill_id?: uuid, net: money, vat: money, attachment_ids?: uuid[] }
out: { credit_id: uuid, balance_after: money }
```
- **الأخطاء:** `supplier_bill_duplicate`، `amount_out_of_range`.
- **الشروط:** إشعار المرتجع لا يتجاوز قيمة المرتجع غير المسوّاة.
- **الآثار:** `supplier_credits`، وقيده.
- **التخفيض اللاحق بلا مرتجع يُنقص التكلفة، لا إيرادًا آخر** (D18، وIAS 2.11):
  - **مع `bill_id`:** يوزَّع على أسطر الفاتورة المخزنية كما في مبادئ M5. الباقي في المخزون تنقص تكلفته، وما بيع ينقص من تكلفة المبيعات.
  - **بلا `bill_id`،** مثل خصم الكمية السنوي: ينقص من تكلفة المبيعات مباشرة.

#### `api.list_suppliers` · استعلام · بلا أثر
- **من:** `suppliers.view` · **الميزة:** `purchasing`
```ts
in:  { q?: string, active?: boolean, page?: Page }
out: Paged<{ id: uuid, name: string, phone: string | null, balance: money, overdue: money,
             open_purchase_orders: int, active: boolean }>
```

#### `api.get_supplier` · استعلام · بلا أثر
المورد وكشف حسابه برصيد متراكم.
- **من:** `suppliers.view` · **الميزة:** `purchasing`
```ts
in:  { supplier_id: uuid, from?: date, to?: date }
out: { supplier: object, balance: money,
       statement: { date: date, kind: 'bill'|'payment'|'credit'|'return', ref: string,
                    debit: money, credit: money, running_balance: money }[] }
```

#### `api.list_purchase_orders` · استعلام · بلا أثر
- **من:** `purchasing.order` أو `suppliers.view` · **الميزة:** `purchasing`
```ts
in:  { status?: string[], supplier_id?: uuid, from?: date, to?: date, page?: Page }
out: Paged<{ id: uuid, po_no: string, supplier_name: string, status: string, billing_status: string,
             ordered_qty: int, received_qty: int, total_cost: money | null, created_at: ts }>
```

#### `api.get_purchase_order` · استعلام · بلا أثر
- **من:** `purchasing.order` أو `suppliers.view` · **الميزة:** `purchasing` · **الثوابت:** 12
```ts
in:  { purchase_order_id: uuid }
out: { purchase_order: object,
       lines: { id: uuid, variant_id: uuid, label: string, qty: int, received_qty: int, billed_qty: int,
                canceled_qty: int, unit_cost: money | null }[],
       receipts: { id: uuid, receipt_no: string, at: ts }[], bills: { id: uuid, supplier_invoice_no: string, total: money }[] }
```

#### `api.list_supplier_bills` · استعلام · بلا أثر
- **من:** `purchasing.bill` أو `suppliers.view` · **الميزة:** `purchasing`
```ts
in:  { supplier_id?: uuid, payment_status?: 'unpaid'|'partially_paid'|'paid', overdue?: boolean,
       from?: date, to?: date, page?: Page }
out: Paged<{ id: uuid, supplier_name: string, supplier_invoice_no: string, invoice_date: date,
             due_date: date | null, total: money, paid: money, payment_status: string }>
```

#### `api.get_supplier_bill` · استعلام · بلا أثر
- **من:** `purchasing.bill` أو `suppliers.view` · **الميزة:** `purchasing`
```ts
in:  { bill_id: uuid }
out: { bill: object, lines: object[], allocations: { payment_id: uuid, amount: money, paid_on: date }[],
       credits: { id: uuid, net: money, vat: money }[], attachments: uuid[] }
```

### M6: الفروع والتحويلات

**المبادئ:**
- الفرع الأول يأتي مع المحل. ما بعده يحتاج كمية في إضافة `extra_branch` تُضاف قبله بالدفع (M8).
- الفرع يعمل إذا كان بين أول `quota` من الفروع الفعّالة مرتبةً بـ`ordinal` (1.9).
- التحويل لا يغيّر التكلفة، لأن المتوسط للمحل كله (1.11).

#### `api.create_branch` · أمر · idempotent
ينشئ فرعًا بوحدة إصداره ودرجه وترقيمه.
- **من:** `branches.manage` (مالك فقط) · **الميزة:** `branches_extra` · **الثوابت:** 5، 11
```ts
in:  { name: string, code?: string /* default next 'B0n' */, address?: Address, phone?: string }
out: { branch_id: uuid, ordinal: int, issuing_unit_code: string, register_id: uuid }
```
- **الأخطاء:** `branch_code_taken`، `national_address_invalid`، `phone_invalid`.
- **الشروط:** `private.require_quota('branches')` تقفل صف الاشتراك، ثم تعدّ الفروع الفعّالة.
- **الآثار:** `branches`، و`issuing_units` (`not_onboarded`، أو `simulated` في الديمو)، و`registers`، و`membership_branches` للمالك.

#### `api.update_branch` · أمر · idempotent
- **من:** `branches.manage` · **الميزة:** الباقة
```ts
in:  { branch_id: uuid, version: int, name?: string, address?: Address, phone?: string }
out: { branch_id: uuid, version: int }
```
- **الأخطاء:** `national_address_invalid`، `phone_invalid`، `version_conflict`.
- **الآثار:** `branches`. عنوان الفرع يدخل لقطة البائع في المستندات القادمة وحدها.

#### `api.deactivate_branch` · أمر · idempotent
يوقف فرعًا فارغًا، فتتحرر حصته.
- **من:** `branches.manage` · **الميزة:** الباقة
```ts
in:  { branch_id: uuid, reason?: string }
out: { active: false }
```
- **الأخطاء:** `branch_has_open_shift`، `branch_has_stock`، `state_conflict` (الفرع الأول).
- **الشروط:** لا وردية مفتوحة، ولا مخزون، ولا تذكرة أو تحويل أو طلب مفتوح في الفرع.
- **الآثار:** `branches.active`، و`issuing_units` تتوقف عن الإصدار. المستندات والسجل تبقى.

#### `api.reactivate_branch` · أمر · idempotent
- **من:** `branches.manage` · **الميزة:** `branches_extra` · **الثوابت:** 11
```ts
in:  { branch_id: uuid }
out: { active: true, operable: boolean }
```
- **الشروط:** `require_quota('branches')`.
- **الآثار:** `branches.active`.

#### `api.create_transfer` · أمر · idempotent
مسودة تحويل من الفرع النشط إلى فرع آخر.
- **من:** `transfers.create` · **الميزة:** `transfers` · **الثوابت:** 11
```ts
in:  { to_branch_id: uuid, lines: ({ unit_id: uuid } | { variant_id: uuid, qty: int })[], note?: string }
out: { transfer_id: uuid, transfer_no: string }
```
- **الأخطاء:** `transfer_same_branch`، `branch_inactive`، `quota_exceeded` (الوجهة خارج الحصة).
- **الآثار:** `transfers` (`draft`)، `transfer_lines`. لا أثر على المخزون.

#### `api.update_transfer` · أمر · idempotent
- **من:** `transfers.create` · **الميزة:** `transfers`
```ts
in:  { transfer_id: uuid, version: int, lines?: ({ unit_id: uuid } | { variant_id: uuid, qty: int })[], note?: string }
out: { transfer_id: uuid, version: int }
```
- **الأخطاء:** `version_conflict`.
- **الشروط:** الحالة `draft`.
- **الآثار:** `transfer_lines`.

#### `api.ship_transfer` · أمر · idempotent
يشحن التحويل بالمسح. المنقول يخرج من المتاح فورًا.
- **من:** `transfers.ship` في المصدر · **الميزة:** `transfers` · **الثوابت:** 1، 2
```ts
in:  { transfer_id: uuid, scanned_unit_ids?: uuid[] /* must equal the unit lines */ }
out: { status: 'shipped', shipped_at: ts }
```
- **الأخطاء:** `unit_not_available`، `unit_wrong_branch`، `insufficient_stock`، `transfer_unit_unexpected`.
- **الشروط:** الحالة `draft`. كل وحدة `in_stock` في المصدر، وكل كمية متاحة.
- **الآثار:** الوحدات `in_transfer`، و`unit_events`، و`stock_movements` (المصدر إلى الطريق)، و`stock_levels` (`on_hand` إلى `in_transit`).

#### `api.receive_transfer` · أمر · idempotent · (تصفية)
يستلم التحويل بالمسح في الوجهة، كله أو بعضه.
- **من:** `transfers.receive` في الوجهة · **الميزة:** `transfers` · **الثوابت:** 1، 2
```ts
in:  { transfer_id: uuid, units?: ({ unit_id: uuid } | { imei: string })[],
       lines?: { variant_id: uuid, qty: int }[] }
out: { status: 'received'|'received_partial', missing: { unit_id?: uuid, variant_id: uuid, qty: int }[] }
```
- **الأخطاء:** `transfer_unit_unexpected`، `imei_not_found`.
- **الشروط:** الحالة `shipped` أو `received_partial`، والفرع النشط هو الوجهة.
- **الآثار:** الوحدات `in_stock` في الوجهة، و`unit_events`، و`stock_movements` (الطريق إلى الوجهة)، و`stock_levels`. الناقص يبقى `in_transfer`.

#### `api.resolve_transfer_discrepancy` · أمر · idempotent · (تصفية)
يحسم الناقص: وُجد فيُستلم، أو فُقد فيُشطب بمرفق.
- **من:** `inventory.adjust` · **الميزة:** `transfers` · **الثوابت:** 2
```ts
in:  { transfer_id: uuid,
       items: (({ unit_id: uuid } | { variant_id: uuid, qty: int }) & { resolution: 'found'|'lost' })[],
       attachment_ids?: uuid[] /* required when any lost */, note?: string }
out: { status: 'received' }
```
- **الأخطاء:** `evidence_required`.
- **الشروط:** الحالة `received_partial`، وكل ناقص محسوم.
- **الآثار:** `found` كالاستلام. `lost`: الوحدة `written_off`، و`stock_adjustments` بسبب `lost_in_transit`، و`stock_movements`.

#### `api.cancel_transfer` · أمر · idempotent
- **من:** `transfers.create` · **الميزة:** `transfers`
```ts
in:  { transfer_id: uuid, reason?: string }
out: { status: 'canceled' }
```
- **الشروط:** الحالة `draft`.
- **الآثار:** `transfers`.

#### `api.list_branches` · استعلام · بلا أثر
فروع المحل التي يصل إليها العضو، وحال كل فرع.
- **من:** أي عضو · **الميزة:** الباقة
```ts
in:  { include_inactive?: boolean }
out: { branches: BranchSummary[], quota: int, used: int }
```

#### `api.list_transfers` · استعلام · بلا أثر
- **من:** `transfers.create` أو `transfers.ship` أو `transfers.receive` · **الميزة:** `transfers`
```ts
in:  { direction?: 'outgoing'|'incoming', status?: string[], page?: Page }
out: Paged<{ id: uuid, transfer_no: string, from_branch: string, to_branch: string, status: string,
             units: int, qty: int, shipped_at: ts | null, received_at: ts | null }>
```

#### `api.get_transfer` · استعلام · بلا أثر
- **من:** كما في `list_transfers` · **الميزة:** `transfers`
```ts
in:  { transfer_id: uuid }
out: { transfer: object,
       lines: { unit: UnitSummary | null, variant_id: uuid, label: string, qty: int, received_qty: int,
                resolution: 'found'|'lost' | null }[],
       events: { type: string, at: ts, by: string }[] }
```

### M7: التقارير والمحاسبة

**التعريفات** (مأخوذة من v1 `salesMath`):
- **المبيعات:** مجموع المستندات شاملًا الضريبة، أي ما دفعه العميل. فواتير 388 و383، ناقص 381.
- **الصافي:** المبيعات ناقص الضريبة.
- **الربح:** الصافي ناقص تكلفة البضاعة المختومة على الأسطر (`line_costs`). يظهر لمن يملك `cost.view` وحده.
- **اليوم:** يوم العمل بتوقيت المحل (1.8). المقارنة الشهرية من أول الشهر حتى اللحظة نفسها في الشهر السابق، لا الشهر السابق كاملًا.

**القيود الآلية** (تُكتب دائمًا، 2.1):
- مستندات الوردية ونقدها: قيد واحد عند `close_shift`.
- كل مستند بلا وردية، وكل فاتورة مورد ودفعة وإشعار، وكل مصروف وتسوية وجرد وشراء مستعمل: قيد لحظة إصداره.
- لا مهمة مجدولة تكتب قيدًا.

**قفل الفترة:** كل أمر يكتب قيدًا بتاريخ ≤ `lock_date` يُرفض بـ`period_locked`. تاريخ القفل قبل اليوم دائمًا، فلا يمنع بيع اليوم.

#### `api.report_sales` · استعلام · بلا أثر
المبيعات والمرتجعات والصافي والضريبة والربح، مجمّعة كما يُطلب.
- **من:** `reports.view`. التكلفة والربح بـ`cost.view` · **الميزة:** `reports` · **الثوابت:** 9، 12
```ts
in:  { from: date, to: date, group_by: 'day'|'branch'|'member'|'category'|'variant'|'tender'|'channel',
       branch_ids?: uuid[], compare?: 'previous_period'|'month_to_date' }
out: { rows: { key: string, label: string, documents: int, sales: money, returns: money, net: money,
               vat: money, cost: money | null, profit: money | null }[],
       totals: { sales: money, returns: money, net: money, vat: money, cost: money | null, profit: money | null },
       comparison: { from: date, to: date, sales: money, net: money, profit: money | null } | null }
```

#### `api.report_vat` · استعلام · بلا أثر
إقرار الضريبة للفترة: المخرجات من المستندات، والمدخلات من الموردين والمصروفات، والصافي المستحق.
- **من:** `reports.vat` · **الميزة:** `reports` · **الثوابت:** 4، 8
```ts
in:  { from: date, to: date }
out: { output: { by_category: { category: 'S'|'Z'|'E'|'O', taxable: money, vat: money }[],
                 credit_notes: { taxable: money, vat: money }, debit_notes: { taxable: money, vat: money },
                 prepayments_deducted: { taxable: money, vat: money }, total_vat: money },
       input: { purchases: { net: money, vat: money }, expenses: { net: money, vat: money },
                supplier_credits: { net: money, vat: money }, total_vat: money },
       net_vat_due: money,
       check: { documents: int, lines_match_documents: boolean, unreported_documents: int } }
```
- **القواعد:**
  - الفاتورة 386 تدخل فترة استلامها. والفاتورة 388 التي تخصمها تطرح ضريبتها في `prepayments_deducted`، فلا تُحسب مرتين.
  - شراء المستعمل من فرد لا ضريبة مدخلات فيه.
  - المجاميع من رؤوس المستندات، و`check` يطابقها مع الأسطر.

#### `api.report_inventory_valuation` · استعلام · بلا أثر
قيمة المخزون بالتكلفة وبسعر البيع، الآن أو في تاريخ سابق من الحركات.
- **من:** `reports.view` و`cost.view` · **الميزة:** `reports` · **الثوابت:** 2، 12
```ts
in:  { as_of?: date /* default today */, group_by: 'variant'|'category'|'branch'|'condition', branch_ids?: uuid[] }
out: { rows: { key: string, label: string, qty: int, cost_value: money, retail_value: money }[],
       totals: { qty: int, cost_value: money, retail_value: money } }
```

#### `api.report_shifts` · استعلام · بلا أثر
- **من:** `reports.view` أو `shift.review` · **الميزة:** `reports` · **الثوابت:** 6، 7
```ts
in:  { from: date, to: date, register_id?: uuid, member_id?: uuid }
out: { rows: { shift_id: uuid, shift_no: string, register: string, opened_by: string, opened_at: ts,
               closed_at: ts | null, recounts: int,
               by_tender: { tender: string, expected: money, counted: money | null, variance: money | null }[] }[],
       totals: { variance: money, shifts_with_variance: int } }
```

#### `api.export_dataset` · قراءة مدققة
يصدّر بيانات المحل صفحةً صفحة. الواجهة تكتبها CSV أو Excel. حق المحل في بياناته لا ينقطع بانتهاء الاشتراك.
- **من:** `data.export`، ومعه صلاحية رؤية المجموعة (`customers.view` للعملاء، و`cost.view` لأعمدة التكلفة) · **الميزة:** — · مسموح في وضع القراءة · **الثوابت:** 12، 13
```ts
in:  { dataset: 'products'|'units'|'stock_levels'|'customers'|'documents'|'document_lines'|'payments'|
                'stock_movements'|'suppliers'|'purchase_orders'|'supplier_bills'|'repairs'|'trade_ins'|'orders',
       from?: date, to?: date, cursor?: string /* up to 5,000 rows per call */ }
out: { columns: string[], rows: (string | number | boolean | null)[][], next_cursor: string | null }
```
- **الآثار:** `audit_events` (المجموعة والفترة وعدد الصفوف).

#### `api.record_expense` · أمر · idempotent
يسجّل مصروفًا بفاتورته. ضريبة المدخلات تُسترد بفاتورة ضريبية فيها رقم المورد الضريبي.
- **من:** `expenses.manage` · **الميزة:** `accounting` · **الثوابت:** 6
```ts
in:  { expense_date: date, account_id: uuid /* expense account */, description: string,
       amount: money /* VAT-inclusive */, vat_rate_bp?: bp /* default 0; > 0 needs vendor.vat_number */,
       vendor?: { name: string, vat_number?: string }, vendor_invoice_no?: string,
       paid_from: 'drawer'|'safe'|'bank'|'card'|'owner', shift_id?: uuid /* required for drawer */,
       attachment_ids?: uuid[] }
out: { expense_id: uuid, expense_no: string, net: money, vat: money }
```
- **الأخطاء:** `period_locked`، `vat_number_invalid`، `cash_exceeds_drawer`، `shift_required`.
- **الآثار:** `expenses`، و`cash_movements` (`paid_out` مرتبط بالمصروف) إن كان من الدرج، وقيده: المصروف وضريبة المدخلات، والمقابل بحسب `paid_from` (`owner` إلى جاري المالك).

#### `api.reverse_expense` · أمر · idempotent
يعكس مصروفًا أُدخل خطأ بقيد معاكس بتاريخ اليوم. لا يمس الدرج، والنقد العائد يُسجَّل `paid_in`.
- **من:** `expenses.manage` · **الميزة:** `accounting`
```ts
in:  { expense_id: uuid, reason: string }
out: { reversal_entry_id: uuid }
```
- **الأخطاء:** `reason_required`، `state_conflict` (معكوس من قبل).
- **الآثار:** `expenses.reversed_at`، `journal_entries`، `journal_lines`.

#### `api.save_account` · أمر · idempotent
ينشئ حسابًا في الدليل أو يعدّله أو يوقفه. الدليل يُبذر عند `create_shop` بدليل مبسط لمحل صغير.
- **من:** `accounting.manage` · **الميزة:** `accounting`
```ts
in:  { account_id?: uuid, code: string, name: string, type: 'asset'|'liability'|'equity'|'revenue'|'expense',
       parent_id?: uuid, active?: boolean }
out: { account_id: uuid }
```
- **الأخطاء:** `account_code_taken`، `state_conflict` (تغيير النوع بعد وجود قيود، أو إيقاف حساب مربوط).
- **الآثار:** `accounts`.

#### `api.save_account_mapping` · أمر · idempotent
يربط كل دور محاسبي بحساب. يسري على القيود القادمة وحدها.
- **من:** `accounting.manage` · **الميزة:** `accounting`
```ts
in:  { mappings: { key: 'sales_revenue'|'repair_revenue'|'other_income'|'vat_output'|'vat_input'|
                        'cash_drawer'|'cash_safe'|'bank'|'card_clearing'|'online_clearing'|'cod_receivable'|
                        'customer_deposits'|'store_credit_liability'|'inventory'|'cogs'|'inventory_loss'|
                        'cash_over_short'|'supplier_payable'|'owner_current', account_id: uuid }[] }
out: { updated: int }
```
- **الأخطاء:** `state_conflict` (حساب موقوف، أو نوعه لا يناسب الدور).
- **الآثار:** `account_mappings`.

#### `api.set_lock_date` · أمر · idempotent
يقفل الفترة حتى تاريخ. إرجاعه للوراء للمالك وحده.
- **من:** `accounting.manage` · **الميزة:** `accounting`
```ts
in:  { lock_date: date /* < today */, note?: string }
out: { lock_date: date }
```
- **الأخطاء:** `validation_failed` (اليوم أو بعده)، `permission_denied` (إرجاع من غير المالك).
- **الآثار:** `period_locks` (صف لكل تغيير).

#### `api.post_journal_entry` · أمر · idempotent
قيد يدوي متوازن. حد 1.7 لا يسري عليه، فقد يكون رأس مال.
- **من:** `accounting.manage` · **الميزة:** `accounting`
```ts
in:  { entry_date: date, memo: string,
       lines: { account_id: uuid, debit: money, credit: money /* exactly one > 0 */, branch_id?: uuid, note?: string }[] /* >= 2 */,
       attachment_ids?: uuid[] }
out: { journal_entry_id: uuid, entry_no: string }
```
- **الأخطاء:** `journal_unbalanced`، `period_locked`.
- **الآثار:** `journal_entries` (`source = 'manual'`)، `journal_lines`.

#### `api.reverse_journal_entry` · أمر · idempotent
يعكس قيدًا يدويًا. القيد الآلي يُصحَّح من مستنده لا من هنا.
- **من:** `accounting.manage` · **الميزة:** `accounting`
```ts
in:  { journal_entry_id: uuid, entry_date?: date /* default today */, reason: string }
out: { reversal_entry_id: uuid }
```
- **الأخطاء:** `period_locked`، `state_conflict` (قيد آلي، أو معكوس من قبل).
- **الآثار:** `journal_entries`، `journal_lines`.

#### `api.list_accounts` · استعلام · بلا أثر
- **من:** `accounting.view` · **الميزة:** `accounting`
```ts
in:  { include_inactive?: boolean }
out: { accounts: { id: uuid, code: string, name: string, type: string, parent_id: uuid | null,
                   active: boolean, balance: money }[],
       mappings: { key: string, account_id: uuid | null }[] }
```

#### `api.list_journal_entries` · استعلام · بلا أثر
- **من:** `accounting.view` · **الميزة:** `accounting`
```ts
in:  { from?: date, to?: date, source?: ('shift'|'document'|'supplier'|'expense'|'inventory'|'manual')[],
       account_id?: uuid, page?: Page }
out: Paged<{ id: uuid, entry_no: string, entry_date: date, source: string, ref: string | null,
             memo: string, total: money, reversed: boolean }>
```

#### `api.get_journal_entry` · استعلام · بلا أثر
- **من:** `accounting.view` · **الميزة:** `accounting`
```ts
in:  { journal_entry_id: uuid }
out: { entry: object, lines: { account_code: string, account_name: string, debit: money, credit: money,
                               branch_id: uuid | null, note: string | null }[],
       source: { type: string, id: uuid, ref: string } | null }
```

#### `api.get_trial_balance` · استعلام · بلا أثر
- **من:** `accounting.view` · **الميزة:** `accounting`
```ts
in:  { from: date, to: date, branch_id?: uuid }
out: { rows: { account_id: uuid, code: string, name: string, opening: money, debit: money, credit: money,
               closing: money }[],
       totals: { debit: money, credit: money, balanced: boolean } }
```

#### `api.report_profit_loss` · استعلام · بلا أثر
- **من:** `accounting.view` و`cost.view` · **الميزة:** `accounting` · **الثوابت:** 12
```ts
in:  { from: date, to: date, branch_ids?: uuid[], compare?: 'previous_period' }
out: { revenue: { sales: money, repairs: money, other: money, total: money }, cogs: money,
       gross_profit: money, expenses: { account: string, amount: money }[], cash_over_short: money,
       inventory_loss: money, net_profit: money, comparison: object | null }
```

#### `api.list_expenses` · استعلام · بلا أثر
- **من:** `expenses.manage` أو `accounting.view` · **الميزة:** `accounting`
```ts
in:  { from?: date, to?: date, account_id?: uuid, page?: Page }
out: Paged<{ id: uuid, expense_no: string, expense_date: date, account: string, description: string,
             net: money, vat: money, paid_from: string, reversed: boolean }>
```

#### `api.export_accounting` · قراءة مدققة
تصدير المحاسب: القيود، أو ميزان المراجعة، أو إقرار الضريبة، أو الدليل.
- **من:** `accounting.manage` · **الميزة:** `accounting` (استُحقت يومًا) · مسموح في وضع القراءة
```ts
in:  { kind: 'journal'|'trial_balance'|'vat_return'|'chart_of_accounts', from?: date, to?: date, cursor?: string }
out: { columns: string[], rows: (string | number | null)[][], next_cursor: string | null }
```
- **الآثار:** `audit_events`.

### M8: الفريق والاشتراك والفوترة

**الدفع:** الأمر في القاعدة لا يكلّم بوابة الدفع. يكتب فاتورة الاشتراك ويطلب الخصم في `outbox`، وخدمة الفوترة تخصم من البطاقة المحفوظة ثم تستدعي `billing_apply`. في الديمو تُحاكى النتيجة في المعاملة نفسها، أو بـ`demo_simulate_payment`.

#### `api.invite_member` · أمر · idempotent
يدعو شخصًا بدور وفروع. الرابط يُعرض للمالك ليشاركه، وينتهي بعد 7 أيام.
- **من:** `team.manage` (مالك فقط) · **الميزة:** `team` · **الثوابت:** 11
```ts
in:  { name: string, phone?: string, email?: string /* one of the two */, role_id: uuid,
       branch_ids: uuid[] | 'all' }
out: { invite_id: uuid, invite_path: string /* /join/<token> */, expires_at: ts }
```
- **الأخطاء:** `member_exists`، `phone_invalid`، `validation_failed` (دور المالك لا يُسند).
- **الآثار:** `invites` (بصمة الرمز لا الرمز). **افتراض:** رسالة الدعوة على حساب المنصة، لا من رصيد المحل.

#### `api.revoke_invite` · أمر · idempotent
- **من:** `team.manage` · **الميزة:** `team`
```ts
in:  { invite_id: uuid }
out: { revoked: true }
```
- **الآثار:** `invites.revoked_at`.

#### `api.accept_invite` · أمر · idempotent
ينضم المستخدم المسجّل إلى المحل بالرابط.
- **من:** المستخدم الذي يطابق جواله أو بريده الدعوة (لا `shop_id` في الغلاف) · **الميزة:** —
```ts
in:  { token: string }
out: { shop_id: uuid, member_id: uuid }
```
- **الأخطاء:** `invite_invalid` (منتهية، أو مستخدمة، أو ملغاة، أو لغير هذا المستخدم)، `member_exists`.
- **الآثار:** `memberships`، `membership_branches`، `invites.accepted_at`.

#### `api.update_member` · أمر · idempotent
يغيّر دور العضو أو فروعه أو اسمه الظاهر.
- **من:** `team.manage` · **الميزة:** `team` · **الثوابت:** 11
```ts
in:  { member_id: uuid, version: int, role_id?: uuid, branch_ids?: uuid[] | 'all', display_name?: string }
out: { member_id: uuid, version: int, perm_version: int }
```
- **الأخطاء:** `owner_protected`، `version_conflict`.
- **الآثار:** `memberships` (`perm_version + 1`)، `membership_branches`.

#### `api.deactivate_member` · أمر · idempotent
يوقف عضوًا فورًا. ورديته المفتوحة تبقى ليقفلها مدير.
- **من:** `team.manage` · **الميزة:** `team` · **الثوابت:** 11
```ts
in:  { member_id: uuid, reason?: string }
out: { active: false, open_shift_ids: uuid[] }
```
- **الأخطاء:** `owner_protected`.
- **الآثار:** `memberships` (`active = false`، `perm_version + 1`).

#### `api.reactivate_member` · أمر · idempotent
- **من:** `team.manage` · **الميزة:** `team`
```ts
in:  { member_id: uuid }
out: { active: true }
```
- **الآثار:** `memberships`.

#### `api.set_my_pin` · أمر · idempotent
يضبط العضو رمز موافقته، ويفك قفله.
- **من:** أي عضو لنفسه · **الميزة:** الباقة
```ts
in:  { pin: string /* 4..8 digits */ }
out: { has_pin: true }
```
- **الأخطاء:** `pin_invalid` (الصيغة، أو رمز ضعيف مثل `0000` و`1234`)، `rate_limited`.
- **الآثار:** `memberships` (`pin_hash` = `sha256(salt || pin)` بملح جديد، وتصفير المحاولات والقفل).

#### `api.start_checkout` · أمر · idempotent
يبدأ دفعًا بصفحة البوابة: الاشتراك بعد التجربة مع الإضافات المختارة، أو دفع المتأخر، أو حفظ بطاقة، أو رصيد رسائل.
- **من:** `billing.manage` · **الميزة:** — · مسموح في وضع القراءة
```ts
in:  { purpose: 'subscription'|'pay_past_due'|'save_card'|'message_credits',
       cycle?: 'monthly'|'annual' /* subscription */, keep_addons?: string[] /* subscription */,
       pack?: string /* message_credits */ }
out: { checkout_id: uuid, lines: { key: string, quantity: int, amount: money }[],
       subtotal: money, vat: money, total: money, provider: 'moyasar'|'demo',
       redirect_url: string | null, expires_at: ts }
```
- **الآثار:** `subscription_invoices` (`pending`، ومعرّفها هو `checkout_id`). النتيجة تصل بـ`billing_apply`. تحويل الدورة إلى سنوي يسري من الدورة التالية.

#### `api.add_addon` · أمر · idempotent
يفعّل إضافة فورًا بمبلغ نسبي حتى نهاية دورة الباقة.
- **من:** `billing.manage` · **الميزة:** — · **الثوابت:** 11
```ts
in:  { addon_key: 'extra_branch'|'repairs'|'online_store'|'loyalty_marketing'|'accounting',
       quantity?: int /* extra_branch, >= 1 */,
       trial?: boolean /* 14 days for an add-on never trialed, e.g. one launched after the shop trial */ }
out: { status: 'trialing'|'active', prorated_amount: money, invoice_id: uuid | null }
```
- **الأخطاء:** `addon_already_active`، `trial_already_used`، `payment_method_required`، `subscription_not_active` (`extra_branch` أثناء التجربة).
- **الشروط:**
  - داخل تجربة المحل: الإضافة الملغاة تعود `trialing` حتى `trial_ends_at` نفسه، بلا دفع.
  - `trial = true` لإضافة `trial_used = false` وحدها.
  - غير ذلك: بطاقة محفوظة، ومبلغ نسبي (2.2).
- **الآثار:** `shop_addons`، و`subscription_invoices`، و`outbox` (طلب الخصم). فشل الخصم يصل بـ`billing_apply`، فتصير `past_due`.

#### `api.cancel_addon` · أمر · idempotent
يلغي الإضافة في نهاية الدورة، أو فورًا أثناء التجربة. البيانات تبقى.
- **من:** `billing.manage` · **الميزة:** — · مسموح في وضع القراءة
```ts
in:  { addon_key: string, reason?: string }
out: { status: string, cancel_at_period_end: boolean, effective_until: ts }
```
- **الآثار:** `shop_addons` (3.10).

#### `api.resume_addon` · أمر · idempotent
يلغي الإلغاء المؤجل قبل نهاية الدورة.
- **من:** `billing.manage` · **الميزة:** —
```ts
in:  { addon_key: string }
out: { status: 'active', cancel_at_period_end: false }
```
- **الشروط:** `cancel_at_period_end = true`، و`clock_now() < current_period_end`.
- **الآثار:** `shop_addons` (يُعاد `grace_ends_at`).

#### `api.change_addon_quantity` · أمر · idempotent
يغيّر عدد الفروع الإضافية. الزيادة فورًا بمبلغ نسبي، والإنقاص في نهاية الدورة.
- **من:** `billing.manage` · **الميزة:** — · **الثوابت:** 11
```ts
in:  { addon_key: 'extra_branch', quantity: int /* >= 0 */ }
out: { quantity: int, pending_quantity: int | null, prorated_amount: money, invoice_id: uuid | null }
```
- **الأخطاء:** `addon_quantity_below_usage`، `payment_method_required`، `subscription_not_active`.
- **الآثار:** `shop_addons` (`quantity` أو `pending_quantity`)، `subscription_invoices`، `outbox`.

#### `api.cancel_subscription` · أمر · idempotent
يلغي الباقة وكل الإضافات في نهاية الدورة. بعدها وضع القراءة، والتصدير متاح.
- **من:** `billing.manage` · **الميزة:** — · مسموح في وضع القراءة
```ts
in:  { reason?: string, feedback?: string }
out: { cancel_at_period_end: true, effective_until: ts }
```
- **الآثار:** `shop_subscription`، `shop_addons`.

#### `api.resume_subscription` · أمر · idempotent
- **من:** `billing.manage` · **الميزة:** — · مسموح في وضع القراءة
```ts
in:  {}
out: { cancel_at_period_end: false, current_period_end: ts }
```
- **الشروط:** قبل نهاية الدورة. بعدها يمر الرجوع بـ`start_checkout`.
- **الآثار:** `shop_subscription`، و`shop_addons` التي أُلغيت معها.

#### `api.buy_message_credits` · أمر · idempotent
يشتري باقة رسائل بالبطاقة المحفوظة. الرصيد يُضاف عند نجاح الدفع.
- **من:** `billing.manage` · **الميزة:** —
```ts
in:  { pack: string /* catalog key, section 5 */ }
out: { invoice_id: uuid, credits: int, status: 'pending'|'paid' }
```
- **الأخطاء:** `payment_method_required`.
- **الآثار:** `subscription_invoices`، `outbox`. ثم `message_credit_ledger` من `billing_apply`.

#### `api.billing_apply` · خدمة
يطبّق حدثًا من بوابة الدفع. التكرار بـ`event_id` لا بمفتاح.
- **من:** `service_role` فقط · **الميزة:** —
```ts
in:  { event_id: string /* provider event id */, provider: 'moyasar'|'demo',
       type: 'payment_succeeded'|'payment_failed'|'refunded'|'card_saved',
       shop_id: uuid, invoice_id?: uuid, amount?: money, occurred_at: ts,
       card?: { brand: string, last4: string, token_ref: string } }
out: { applied: boolean, duplicate: boolean,
       subscription: { status: string, current_period_end: ts | null, shop_mode: 'full'|'read_only' } }
```
- **الأخطاء:** `billing_event_invalid` (محل أو فاتورة غير معروفة، أو مبلغ لا يطابق الفاتورة، أو رقم حدث وصل لمحل أو فاتورة أخرى: السبب `duplicate_event`)، و`billing_event_early` (استرداد قبل دفعه، يُعاد إرساله بعده).
- **ترتيب الأحداث:** القسم 3.10. لا تعود دورة ولا مهلة إلى الوراء بحدث متأخر.
- **الشروط:**
  - `(provider, event_id)` فريد في `billing_events`. الحدث المكرر يعيد `duplicate: true` بلا أثر.
  - الحدث الذي لا يناسب حالة الفاتورة، كنجاح ثانٍ لفاتورة مدفوعة، يُسجَّل ويعود بـ`applied: false`.
  - يُقفل صف `shop_subscription` أولًا، فحدثان متزامنان لمحل واحد يمران بالترتيب.
- **الآثار:**
  - `billing_events` (الحدث كاملًا، إلا مرجع البطاقة فيُكتب `"[kept]"`).
  - النجاح: `subscription_invoices` (`paid`، برقم من سلسلة فواتير المنصة `PIXA-000001`)، وتقدّم الدورة في `shop_subscription` و`shop_addons` مع `grace_ends_at` إن كانت دورة الفاتورة أحدث، وتطبيق `pending_quantity`، و`message_credit_ledger` لباقات الرسائل. مجاميع الفاتورة من `private.price_lines`: ضريبة المجموع لا مجموع ضرائب السطور (المتجه `exclusive_halala_lines`).
  - **البائع في فاتورة الاشتراك:** `private.platform_seller()`، وفيه اسم PIXA وحده حتى تُعرف بيانات الشركة النظامية (المرحلة 5). بلا رقم ضريبي لا يُولَّد QR.
  - الاسترداد: `refunded`، ويُسحب من رصيد الرسائل ما بقي منه، فلا ينزل تحت الصفر.
  - الفشل: `past_due`. وتنبيه المالك برابط الدفع في `outbox` يُضاف مع الصندوق الصادر (M2).
  - البطاقة: مرجعها في `shop_subscription` (عمود لا تقرؤه أدوار الواجهة)، والنوع وآخر 4 أرقام. لا بيانات بطاقة في القاعدة.

#### `api.list_members` · استعلام · بلا أثر
الأعضاء والدعوات. الجوال والدعوات لمن يملك `team.manage` وحده، ولغيره الاسم والدور فقط.
- **من:** أي عضو · **الميزة:** الباقة
```ts
in:  { include_inactive?: boolean }
out: { members: { id: uuid, name: string, role_id: uuid, role: string, is_owner: boolean,
                  branch_ids: uuid[] | 'all', active: boolean, has_pin: boolean,
                  phone: string | null, last_active_at: ts | null }[],
       invites: { id: uuid, name: string, role: string, expires_at: ts }[] | null }
```

#### `api.get_subscription` · استعلام · بلا أثر
- **من:** `billing.manage` · **الميزة:** —
```ts
in:  {}
out: { base: { status: string, effective_status: string, cycle: 'monthly'|'annual', trial_ends_at: ts | null,
               current_period_end: ts | null, grace_ends_at: ts | null, cancel_at_period_end: boolean },
       addons: { key: string, effective_status: string, quantity: int, pending_quantity: int | null,
                 cancel_at_period_end: boolean, price_locked_until: ts | null }[],
       card: { brand: string, last4: string } | null, shop_mode: 'full'|'read_only',
       next_invoice: { at: ts, total: money } | null }
```

#### `api.list_subscription_invoices` · استعلام · بلا أثر
- **من:** `billing.manage` · **الميزة:** —
```ts
in:  { page?: Page }
out: Paged<{ id: uuid, invoice_no: string | null, issued_at: ts, total: money, status: 'pending'|'paid'|'failed'|'refunded' }>
```

#### `api.get_subscription_invoice` · استعلام · بلا أثر
فاتورة PIXA للمحل، فاتورة ضريبية ممتثلة: البائع PIXA والمشتري المحل.
- **من:** `billing.manage` · **الميزة:** —
```ts
in:  { invoice_id: uuid }
out: { invoice: { id: uuid, invoice_no: string | null, issued_at: ts, period: { from: ts, to: ts },
                  lines: { key: string, description: string, quantity: int, net: money, vat: money }[],
                  totals: { net: money, vat: money, total: money }, status: string, qr_tlv: string | null },
       seller: object, buyer: object }
```

#### `api.list_audit_events` · استعلام · بلا أثر
سجل التدقيق. القيم قبل وبعد للأفعال الحساسة، والتكلفة فيها `null` بلا `cost.view`.
- **من:** `audit.view` · **الميزة:** `team` · **الثوابت:** 12
```ts
in:  { actor_member_id?: uuid, entity_type?: string, entity_id?: uuid, command?: string,
       from?: date, to?: date, page?: Page }
out: Paged<{ id: uuid, at: ts, actor: string, branch: string | null, command: string,
             entity_type: string, entity_id: uuid | null, summary: string,
             before: object | null, after: object | null, approval_by: string | null }>
```
- حدث الفرع لأعضائه، والحدث بلا فرع للمحل كله (2.3).

#### `api.get_message_balance` · استعلام · بلا أثر
- **من:** `messages.send` أو `billing.manage` · **الميزة:** —
```ts
in:  {}
out: { balance: int, used_this_month: { utility: int, marketing: int }, low: boolean }
```

#### `api.list_messages` · استعلام · بلا أثر
- **من:** `messages.send` أو `campaigns.manage` · **الميزة:** `messages` (استُحقت يومًا)
```ts
in:  { status?: string, kind?: 'utility'|'marketing', from?: date, to?: date, page?: Page }
out: Paged<{ id: uuid, at: ts, to_masked: string, template: string, kind: string,
             status: 'queued'|'sent'|'delivered'|'read'|'failed', credits: int,
             entity: { type: string, id: uuid } | null }>
```

### M9: المتجر والشحن

**المبادئ:**
- الطلب بيع في الدفتر نفسه (`sales.channel = 'online'`)، ووحدة إصداره `WEB` (الثابت 9). التسعير من `private.price_lines()` نفسها، والعروض بقناة `online`.
- **نقاط الزائر** (`public_`): `security definer` بأعمدة محددة بالاسم، وحد للمعدل لكل عنوان شبكي ولكل جوال. تعمل للمتجر المنشور الذي يستحق `online_store` الآن، وإلا `store_not_available`. لا تكلفة ولا بيانات عميل آخر.
- **التوفر:** الشحن من `fulfillment_branch_id`، والاستلام من فرع يختاره العميل بين `pickup_branch_ids`. الكمية المعروضة هي المتاح في ذلك الفرع.
- **لا رسم على الدفع عند الاستلام (الثابت 16).** رسم الشحن يتبع طريقة التسليم والمدينة، وهو سطر خدمة بضريبته في الفاتورة.
- **الإفصاح** (نظام التجارة الإلكترونية): الاسم النظامي، والسجل، والعنوان، والرقم الضريبي، ووسيلة التواصل، والسياسات، كلها شرط للنشر وتظهر للزائر.

#### `api.update_store_settings` · أمر · idempotent
- **من:** `store.manage` · **الميزة:** `online_store`
```ts
in:  { version: int, slug?: string /* [a-z0-9-]{3,40} */, display_name?: string, logo_attachment_id?: uuid,
       theme?: { primary: string /* #RRGGBB */ }, about?: string,
       policies?: { returns: string, shipping: string, privacy: string, warranty: string },
       contact?: { phone: string, whatsapp?: string, email?: string },
       fulfillment_branch_id?: uuid, pickup_branch_ids?: uuid[],
       delivery?: { shipping: boolean, pickup: boolean },
       payment?: { online_card: boolean, cod: boolean, pay_at_pickup: boolean },
       shipping_rates?: { city: string | null /* null: default rate */, fee: money, free_over?: money, eta_days?: int }[] }
out: { version: int, publish_ready: boolean, missing: string[] }
```
- **الأخطاء:** `slug_taken`، `phone_invalid`، `branch_inactive`، `version_conflict`.
- **الآثار:** `store_settings`.

#### `api.publish_store` · أمر · idempotent
ينشر المتجر أو يخفيه. النشر يشترط اكتمال الإفصاح.
- **من:** `store.manage` · **الميزة:** `online_store`
```ts
in:  { published: boolean }
out: { published: boolean, url: string }
```
- **الأخطاء:** `store_profile_incomplete`.
- **الآثار:** `store_settings.published_at`. الإخفاء لا يمس الطلبات المفتوحة.

#### `api.set_store_listing` · أمر · idempotent
يعرض أصنافًا في المتجر أو يخفيها. الجديد بالنوع، والمستعمل والمجدد بالوحدة بسعرها ودرجتها وصورها.
- **من:** `store.manage` · **الميزة:** `online_store`
```ts
in:  { items: (({ variant_id: uuid } | { unit_id: uuid }) & { listed: boolean, title?: string, description?: string,
                photo_attachment_ids?: uuid[], sort?: int })[] }
out: { listed: int, unlisted: int }
```
- **الأخطاء:** `unit_not_available` (وحدة غير `in_stock`).
- **الآثار:** `store_listings`. السعر سعر النوع أو الوحدة نفسه، فلا سعر خاص بالمتجر.

#### `api.save_shipping_carrier` · أمر · idempotent
شركة شحن برقم تتبع يدوي الآن. الربط الآلي في المرحلة 6.
- **من:** `store.manage` · **الميزة:** `shipping`
```ts
in:  { carrier_id?: uuid, name: string, kind: 'manual'|'smsa'|'aramex'|'spl'|'other',
       tracking_url_template?: string /* contains {tracking_no} */, active?: boolean }
out: { carrier_id: uuid }
```
- **الآثار:** `carriers`.

#### `api.prepare_order` · أمر · idempotent
يبدأ التجهيز ويربط كل سطر جديد متسلسل بوحدة بعينها.
- **من:** `orders.manage` · **الميزة:** `online_store` · **الثوابت:** 1، 2
```ts
in:  { order_id: uuid, units?: { order_line_id: uuid, unit_id: uuid }[] }
out: { status: 'preparing' }
```
- **الأخطاء:** `unit_not_available`، `unit_wrong_branch`.
- **الشروط:** الحالة `placed`. كل سطر جديد متسلسل له وحدة `in_stock` في فرع التجهيز. وحدات المستعمل المعروضة محجوزة من قبل.
- **الآثار:** الوحدات `reserved`، و`unit_events`، و`order_lines.unit_id`، و`stock_reservations` تتحول إلى الوحدات.

#### `api.ship_order` · أمر · idempotent
يسلّم الطلب للناقل. البضاعة تخرج، وفاتورة الدفع عند الاستلام تصدر الآن (التوريد).
- **من:** `orders.manage` · **الميزة:** `shipping` · **الثوابت:** 1، 2، 4، 5، 6، 9
```ts
in:  { order_id: uuid, carrier_id: uuid, tracking_no?: string, packages?: int }
out: { status: 'shipped', shipment_id: uuid, document: DocumentSummary | null }
```
- **الأخطاء:** `national_address_invalid`، `issuing_unit_not_ready`، `shop_profile_incomplete`.
- **الشروط:** الحالة `preparing`، وطريقة التسليم `shipping`، والناقل فعّال.
- **الآثار:**
  - `shipments`، و`orders`.
  - الوحدات `sold`، و`unit_events`، و`stock_movements`، و`stock_levels` (`on_hand` و`reserved`)، و`line_costs`.
  - للدفع عند الاستلام: فاتورة 388 بدفعة `cod`، و`zatca_documents`، و`daily_stats`.
  - `outbox` (رسالة الشحن برقم التتبع).

#### `api.mark_order_ready` · أمر · idempotent
طلب الاستلام جاهز في الفرع.
- **من:** `orders.manage` · **الميزة:** `online_store`
```ts
in:  { order_id: uuid, notify?: boolean /* default true */ }
out: { status: 'ready_for_pickup', message_queued: boolean }
```
- **الشروط:** الحالة `preparing`، وطريقة التسليم `pickup`.
- **الآثار:** `orders`، و`outbox` و`messages` و`message_credit_ledger` إن أُبلغ العميل.

#### `api.complete_order` · أمر · idempotent
يتم الطلب بالتسليم أو الاستلام: الفاتورة إن لم تصدر، والنقاط والكوبون نهائيًا، وبداية الضمان.
- **من:** `orders.manage`، أو `service_role` لحدث الناقل · **الميزة:** `online_store`، و`loyalty` للنقاط · **الثوابت:** 1، 2، 4، 5، 6، 9، 10
```ts
in:  { order_id: uuid, outcome: 'delivered'|'picked_up',
       payments?: PaymentInput[] /* pickup orders not yet paid */, shift_id?: uuid,
       cod_collected?: boolean, handover?: { method: 'signature'|'in_person', collected_by?: string } }
out: { status: 'delivered'|'picked_up', document: DocumentSummary,
       loyalty?: { earned: int, balance: int, tier: string } }
```
- **الأخطاء:** `payments_mismatch`، `shift_required`، `issuing_unit_not_ready`.
- **الشروط:** `delivered` من `shipped`، و`picked_up` من `ready_for_pickup`. الطلب غير المدفوع عند الاستلام يُدفع الآن بالكامل.
- **الآثار:** فاتورة 388 إن لم تصدر، و`payments`، والوحدات `sold` للاستلام، و`orders.payment_status`، و`loyalty_ledger`، و`coupon_redemptions` (`final`)، و`warranties` من تاريخ التسليم، و`daily_stats`.

#### `api.cancel_order` · أمر · idempotent · (تصفية)
يلغي طلبًا لم يُشحن. يحرر الحجز، ويصدر إشعارًا دائنًا ويرد المبلغ إن كان مدفوعًا.
- **من:** `orders.manage` · **الميزة:** `online_store` · **الثوابت:** 2، 4، 5، 6، 10
```ts
in:  { order_id: uuid, reason: string,
       refund?: { tender: 'online_card'|'store_credit'|'bank_transfer'|'cash', reference?: string },
       shift_id?: uuid }
out: { status: 'canceled', credit_note: DocumentSummary | null, refunded: money }
```
- **الأخطاء:** `order_not_cancellable`، `reason_required`، `cash_exceeds_drawer`، `shift_required`.
- **الشروط:** الحالة `placed` أو `preparing` أو `ready_for_pickup`. الاسترداد بطريقة الدفع الأصلية افتراضًا.
- **الآثار:** `stock_reservations` و`stock_levels.reserved` تُحرَّر، والوحدات `in_stock`، و`unit_events`. إن صدرت الفاتورة: 381 كامل، و`payments` (`out`)، و`zatca_documents`، و`outbox` (طلب الاسترداد من البوابة). و`coupon_redemptions` تُستعاد.

#### `api.public_get_store` · عام · بلا أثر
- **من:** زائر · **الميزة:** `online_store` (الآن)
```ts
in:  { slug: string }
out: { store: { name: string, logo_url: string | null, theme: object, about: string | null,
                policies: object, contact: object,
                delivery: { shipping: boolean, pickup: boolean },
                payment: { online_card: boolean, cod: boolean, pay_at_pickup: boolean } },
       disclosure: { legal_name: string, cr_number: string, vat_number: string | null, address: Address },
       categories: { id: uuid, name: string }[], pickup_branches: { id: uuid, name: string, city: string }[] }
```
- **الأخطاء:** `store_not_available`، `rate_limited`.

#### `api.public_list_store_items` · عام · بلا أثر
- **من:** زائر · **الميزة:** `online_store` (الآن)
```ts
in:  { slug: string, category_id?: uuid, q?: string, condition?: 'new'|'used'|'refurbished',
       sort?: 'newest'|'price_asc'|'price_desc', page?: Page }
out: Paged<{ listing_id: uuid, title: string, photo_url: string | null, price: money,
             promo_price: money | null, condition: string, grade: string | null, in_stock: boolean }>
```
- **الأخطاء:** `store_not_available`، `rate_limited`.

#### `api.public_get_store_item` · عام · بلا أثر
- **من:** زائر · **الميزة:** `online_store` (الآن)
```ts
in:  { slug: string, listing_id: uuid }
out: { listing_id: uuid, title: string, description: string | null, photos: string[], price: money,
       promotion: { name: string, price: money } | null, condition: string, grade: string | null,
       battery_health_pct: int | null, warranty_months: int, specs: object,
       availability: { shipping: boolean, pickup_branch_ids: uuid[] },
       siblings: { listing_id: uuid, label: string, price: money, in_stock: boolean }[] }
```
- **الأخطاء:** `store_not_available`، `store_item_unavailable`، `rate_limited`.

#### `api.public_price_cart` · عام · بلا أثر
يسعّر سلة الزائر كما سيسعّرها `public_place_order`.
- **من:** زائر · **الميزة:** `online_store` (الآن) · **الثوابت:** 8، 16
```ts
in:  { slug: string, lines: { listing_id: uuid, qty: int }[], coupon_code?: string,
       delivery: { method: 'shipping'|'pickup', city?: string, pickup_branch_id?: uuid } }
out: { lines: { listing_id: uuid, title: string, qty: int, unit_price: money, discount: money, amount: money,
                vat: money }[],
       shipping: { fee: money, eta_days: int | null } | null, totals: Totals,
       coupon: { code: string, valid: boolean, reason: string | null, discount: money } | null,
       line_errors: { listing_id: uuid, key: string }[] }
```
- **الأخطاء:** `store_not_available`، `rate_limited`.

#### `api.public_place_order` · عام · idempotent
يضع الزائر طلبه: يعيد التسعير، ويحجز المخزون، وينشئ العميل أو يربطه بجواله.
- **من:** زائر · **الميزة:** `online_store` (الآن) · **الثوابت:** 1، 2، 8، 9، 16
```ts
in:  { slug: string, lines: { listing_id: uuid, qty: int }[], coupon_code?: string,
       customer: { name: string, phone: string, email?: string },
       delivery: { method: 'shipping'|'pickup', address?: Address /* shipping */, pickup_branch_id?: uuid },
       payment: 'online_card'|'cod'|'pay_at_pickup', expected_amount_due: money,
       invoice?: { subtype: 'standard', buyer: Buyer },
       accept_terms: true, marketing_consent?: boolean }
out: { order_id: uuid, order_no: string, tracking_token: string /* shown once */,
       status: 'awaiting_payment'|'placed', amount_due: money,
       payment: { redirect_url: string, expires_at: ts } | null }
```
- **الأخطاء:** `store_not_available`، `store_item_unavailable`، `price_changed`، `coupon_invalid`، `tender_not_allowed` (طريقة دفع معطلة)، `national_address_invalid`، `phone_invalid`، `rate_limited`.
- **الشروط:** كل سطر متاح في الفرع المعني. `expected_amount_due` يطابق التسعير الجديد.
- **الآثار:**
  - العميل: `customers` (بحث بالجوال أو إنشاء، ولا يُغيَّر عميل موجود)، و`customer_consents` (`service_updates` بالدليل `link`، و`marketing` إن اختارها).
  - الطلب: `sales` (`online`)، و`orders`، و`order_lines`.
  - الحجز: `stock_reservations` (15 دقيقة للبطاقة، وبلا انتهاء لغيرها)، و`stock_levels.reserved`، ووحدات المستعمل المعروضة `reserved`، و`coupon_redemptions` (`reserved`).
  - البطاقة: جلسة دفع في `outbox`.

#### `api.public_track_order` · عام · بلا أثر
تتبع الطلب برمز التتبع، أو برقم الطلب وآخر 4 أرقام من الجوال. لا يكشف اسمًا ولا جوالًا ولا عنوانًا.
- **من:** زائر · **الميزة:** `online_store` (استُحقت يومًا)
```ts
in:  { token: string } | { order_no: string, phone_last4: string }
out: { order_no: string, status: string, placed_at: ts, delivery_method: string,
       timeline: { status: string, at: ts }[],
       shipment: { carrier: string, tracking_no: string | null, tracking_url: string | null } | null,
       lines: { title: string, qty: int }[], amount_due: money, payment_status: string, can_cancel: boolean }
```
- **الأخطاء:** `tracking_not_found`، `rate_limited` (5 محاولات خاطئة لرقم الطلب تقفله 15 دقيقة).

#### `api.public_retry_payment` · عام · idempotent
جلسة دفع جديدة لطلب ينتظر الدفع بعد رفض البطاقة، ضمن المهلة نفسها.
- **من:** زائر برمز التتبع · **الميزة:** `online_store` (الآن)
```ts
in:  { token: string }
out: { redirect_url: string, expires_at: ts }
```
- **الأخطاء:** `checkout_expired`، `tracking_not_found`، `rate_limited`، `state_conflict` (الطلب ليس `awaiting_payment`).
- **الشروط:** `clock_now() < expires_at`. المهلة لا تتمدد، فالحجز لا يطول بالمحاولات.
- **الآثار:** `outbox` (جلسة دفع جديدة).

#### `api.public_cancel_order` · عام · idempotent
يلغي العميل طلبه قبل الشحن برمز التتبع.
- **من:** زائر برمز التتبع · **الميزة:** `online_store` (استُحقت يومًا) · **الثوابت:** 2، 4، 6
```ts
in:  { token: string, reason?: string }
out: { status: 'canceled', refund: { amount: money, tender: string } | null }
```
- **الأخطاء:** `order_not_cancellable`، `tracking_not_found`، `rate_limited`.
- **الشروط:** الحالة `awaiting_payment` أو `placed` أو `preparing`.
- **الآثار:** كـ`cancel_order`، والاسترداد بطريقة الدفع الأصلية.

#### `api.store_payment_apply` · خدمة
يطبّق نتيجة دفع البطاقة من البوابة. التكرار بـ`event_id`.
- **من:** `service_role`، أو `demo_simulate_payment` · **الميزة:** `online_store` · **الثوابت:** 4، 5، 6، 9
```ts
in:  { event_id: string, provider: 'tap'|'demo', order_id: uuid, outcome: 'paid'|'failed',
       amount: money, provider_ref: string, occurred_at: ts }
out: { applied: boolean, duplicate: boolean, order_status: string, document: DocumentSummary | null }
```
- **الأخطاء:** `billing_event_invalid` (طلب غير معروف، أو مبلغ لا يطابق المستحق).
- **الآثار:**
  - `store_payment_events` (الحدث كاملًا).
  - **الدفع في المهلة:** الطلب `placed`، و`payment_status = 'paid'`، وفاتورة 388 بدفعة `online_card`، والحجز بلا انتهاء.
  - **الدفع بعد المهلة:** يُحجز من جديد إن توفر. وإلا: 386 بالمبلغ، ثم 381 كامل عليه، وطلب استرداد، والطلب `canceled`.
  - **الفشل:** يُسجَّل الحدث، ويبقى الطلب حتى انتهاء مهلته.

#### `api.get_store_settings` · استعلام · بلا أثر
- **من:** `store.manage` · **الميزة:** `online_store`
```ts
in:  {}
out: { settings: object, version: int, published: boolean, url: string | null,
       publish_ready: boolean, missing: string[],
       carriers: { id: uuid, name: string, kind: string, active: boolean }[] }
```

#### `api.list_store_listings` · استعلام · بلا أثر
الأصناف المعروضة وغير المعروضة، لإدارة العرض.
- **من:** `store.manage` · **الميزة:** `online_store`
```ts
in:  { listed?: boolean, q?: string, page?: Page }
out: Paged<{ listing_id: uuid | null, variant_id: uuid, unit_id: uuid | null, title: string,
             price: money, listed: boolean, available: int }>
```

#### `api.list_orders` · استعلام · بلا أثر
- **من:** `orders.view` · **الميزة:** `online_store`
```ts
in:  { status?: string[], payment_status?: string[], delivery_method?: 'shipping'|'pickup',
       from?: date, to?: date, q?: string /* order_no, phone */, page?: Page }
out: Paged<{ id: uuid, order_no: string, status: string, payment_status: string, customer_name: string,
             total: money, delivery_method: string, placed_at: ts }>
```

#### `api.get_order` · استعلام · بلا أثر
- **من:** `orders.view` · **الميزة:** `online_store` · **الثوابت:** 12
```ts
in:  { order_id: uuid }
out: { order: object, customer: { id: uuid, name: string, phone: string }, delivery: object,
       lines: { id: uuid, title: string, qty: int, unit: UnitSummary | null, amount: money }[],
       payments: object[], documents: DocumentSummary[], shipments: object[],
       timeline: { status: string, at: ts, by: string | null }[] }
```

### M10: الولاء والتسويق

**المبادئ:**
- **النقاط** تُكسب عند الاكتمال وحده: `complete_sale`، و`complete_order`، و`deliver_repair`. وتُعكس بالمرتجع بنسبته (الثابت 10).
  ```text
  earned = floor(amount_due * points_per_sar * tier_multiplier_bp / (100 * 10000))
  ```
- **الاستبدال** خصم يُنقص وعاء الضريبة (1.7): `redeem_value = points * point_value`، بحد أدنى للنقاط وسقف من الفاتورة.
- **المستوى** من النقاط المكتسبة في آخر 12 شهرًا، محسوب عند القراءة. انتهاء النقاط معطّل افتراضيًا. **افتراض:** حين يُفعَّل يُحسب عند القراءة (الأقدم أولًا) بلا مهمة مجدولة.
- **الكوبونات والعروض** في `private.price_lines()`، فالسعر واحد في البيع والمتجر. لكل سطر أفضل عرض واحد، والتعادل بالأولوية. الكوبون يُجمع مع العرض إن سُمح.
- **لا شرط على وسيلة الدفع (الثابت 16):** أي شرط على `tender` أو `payment_method` أو `card_network` أو `bin` يُرفض بـ`payment_surcharge_forbidden`، لا بـ`unknown_field`، ليفهم المستخدم السبب.
- **الحملات** لمن وافق على التسويق في القناة نفسها وحده، خارج الساعات الهادئة (22:00 إلى 09:00 بتوقيت المحل). تُفحص الموافقة والساعات مرة عند الجدولة ومرة عند الإرسال.
- **القناة:** `whatsapp` وحدها الآن (D11). `sms` في الأنواع للمستقبل، ويُرفض بـ`validation_failed` حتى يُربط مزوده. والموافقة عليه تُسجَّل من الآن.

#### `api.update_loyalty_program` · أمر · idempotent
- **من:** `loyalty.manage` · **الميزة:** `loyalty`
```ts
in:  { version: int, enabled: boolean,
       earn: { points_per_sar: int /* default 1 */, exclude_category_ids?: uuid[] },
       redeem: { point_value: money /* halalas per point, default 1 */, min_points: int /* default 500 */,
                 max_bill_bp: bp /* default 5000 */ },
       tiers: { key: 'base'|'silver'|'gold', name: string, min_points_12m: int, earn_multiplier_bp: bp }[] /* exactly 3 */,
       expiry_months?: int | null }
out: { version: int }
```
- **الافتراضي:** `base` من 0 بمعامل 10000، و`silver` من 2000 بمعامل 12500، و`gold` من 5000 بمعامل 15000. أي 1% للمستوى الأول (نقطة لكل ريال، و100 نقطة بريال). العتبات من v1 بعد حذف مستوى الـ500.
- **الأخطاء:** `validation_failed` (ليست 3 مستويات، أو العتبات غير تصاعدية، أو الأول لا يبدأ من 0)، `version_conflict`.
- **الآثار:** `loyalty_programs` (نسخة جديدة). الكسب السابق يبقى بنسخته.

#### `api.adjust_points` · أمر · idempotent
تعديل يدوي للنقاط بسبب، مثل تعويض عميل.
- **من:** `loyalty.manage` · **الميزة:** `loyalty`
```ts
in:  { customer_id: uuid, delta: int /* != 0 */, reason: string }
out: { balance: int, tier: string }
```
- **الأخطاء:** `points_insufficient`، `reason_required`.
- **الآثار:** `loyalty_ledger` (`manual`).

#### `api.create_coupon` · أمر · idempotent
- **من:** `promotions.manage` · **الميزة:** `promotions` · **الثوابت:** 16
```ts
in:  { code: string /* [A-Z0-9]{4,20} */, kind: 'amount'|'percent', value: int /* money or bp */,
       max_discount?: money, min_subtotal?: money, channels: ('pos'|'online')[],
       applies_to?: { category_ids?: uuid[], variant_ids?: uuid[] },
       starts_at: ts, ends_at?: ts, usage_limit_total?: int, usage_limit_per_customer?: int,
       stackable_with_promotions?: boolean,
       conditions?: { new_customers_only?: boolean, tiers?: string[] } }
out: { coupon_id: uuid }
```
- **الأخطاء:** `code_taken`، `payment_surcharge_forbidden`، `amount_out_of_range`.
- **الآثار:** `coupons`.

#### `api.update_coupon` · أمر · idempotent
يعدّل الكوبون أو يوقفه. الرمز لا يتغير بعد أول استخدام.
- **من:** `promotions.manage` · **الميزة:** `promotions` · **الثوابت:** 16
```ts
in:  { coupon_id: uuid, version: int, active?: boolean, ends_at?: ts, usage_limit_total?: int,
       max_discount?: money, min_subtotal?: money, channels?: ('pos'|'online')[],
       conditions?: { new_customers_only?: boolean, tiers?: string[] } }
out: { coupon_id: uuid, version: int }
```
- **الأخطاء:** `payment_surcharge_forbidden`، `version_conflict`.
- **الآثار:** `coupons`.

#### `api.create_promotion` · أمر · idempotent
عرض تلقائي بلا رمز، بنفس الأثر في البيع والمتجر.
- **من:** `promotions.manage` · **الميزة:** `promotions` · **الثوابت:** 8، 16
```ts
in:  { name: string, kind: 'percent_off'|'amount_off'|'fixed_price', value: int /* bp or money */,
       applies_to: { category_ids?: uuid[], variant_ids?: uuid[], conditions_of_goods?: ('new'|'used'|'refurbished')[] },
       channels: ('pos'|'online')[], starts_at: ts, ends_at: ts, priority?: int,
       conditions?: { min_qty?: int, tiers?: string[] } }
out: { promotion_id: uuid }
```
- **الأخطاء:** `payment_surcharge_forbidden`، `amount_out_of_range`، `validation_failed` (سعر ثابت أعلى من السعر، أو نهاية قبل البداية).
- **الآثار:** `promotions`.

#### `api.update_promotion` · أمر · idempotent
- **من:** `promotions.manage` · **الميزة:** `promotions` · **الثوابت:** 16
```ts
in:  { promotion_id: uuid, version: int, name?: string, value?: int, ends_at?: ts, priority?: int,
       channels?: ('pos'|'online')[], conditions?: { min_qty?: int, tiers?: string[] } }
out: { promotion_id: uuid, version: int }
```
- **الأخطاء:** `payment_surcharge_forbidden`، `version_conflict`، `state_conflict` (عرض منتهٍ).
- **الآثار:** `promotions`.

#### `api.end_promotion` · أمر · idempotent
- **من:** `promotions.manage` · **الميزة:** `promotions`
```ts
in:  { promotion_id: uuid }
out: { ended_at: ts }
```
- **الآثار:** `promotions.ends_at = clock_now()`.

#### `api.create_campaign` · أمر · idempotent
حملة مسودة بجمهور وقالب معتمد، وتقدير عدد المستلمين والرصيد.
- **من:** `campaigns.manage` · **الميزة:** `campaigns`
```ts
in:  { name: string, channel: 'whatsapp'|'sms', template_key: string, params?: Record<string, string>,
       audience: { tiers?: string[], last_visit_before?: date, last_visit_after?: date,
                   purchased_category_ids?: uuid[], min_spend_12m?: money, branch_ids?: uuid[] },
       coupon_id?: uuid, scheduled_at?: ts }
out: { campaign_id: uuid, eligible: int, excluded_no_consent: int, credits_needed: int }
```
- **الأخطاء:** `quiet_hours`، `campaign_no_recipients`.
- **الآثار:** `campaigns` (`draft`).

#### `api.send_campaign` · أمر · idempotent
يرسل الحملة الآن أو يجدولها. يلتقط المستلمين الموافقين لحظتها، ويخصم الرصيد.
- **من:** `campaigns.manage` · **الميزة:** `campaigns`، و`messages`
```ts
in:  { campaign_id: uuid, scheduled_at?: ts /* default now */ }
out: { status: 'scheduled'|'sending', recipients: int, credits_debited: int }
```
- **الأخطاء:** `quiet_hours`، `campaign_no_recipients`، `message_credits_insufficient`.
- **الشروط:** الحالة `draft`.
- **الآثار:** `campaign_recipients` (لقطة الموافقين)، و`message_credit_ledger` (خصم الكل)، و`messages` و`outbox` بموعدها، و`campaigns`. من سحب موافقته قبل الإرسال يُتخطى ويُرد رصيده.

#### `api.cancel_campaign` · أمر · idempotent
- **من:** `campaigns.manage` · **الميزة:** `campaigns`
```ts
in:  { campaign_id: uuid }
out: { status: 'canceled', credits_refunded: int }
```
- **الشروط:** الحالة `draft` أو `scheduled`، أو `sending` لم يُرسَل كله.
- **الآثار:** `messages` غير المرسلة تُلغى، و`message_credit_ledger` (رد)، و`campaigns`.

#### `api.get_loyalty_program` · استعلام · بلا أثر
البرنامج، وتوزيع العملاء على المستويات، وقيمة النقاط القائمة (التزام على المحل).
- **من:** `customers.view` · **الميزة:** `loyalty`
```ts
in:  {}
out: { program: object, version: int,
       stats: { members_by_tier: { tier: string, count: int }[], points_outstanding: int, liability: money } }
```

#### `api.list_coupons` · استعلام · بلا أثر
- **من:** `promotions.manage` · **الميزة:** `promotions`
```ts
in:  { active?: boolean, channel?: 'pos'|'online', page?: Page }
out: Paged<{ id: uuid, code: string, kind: string, value: int, channels: string[], starts_at: ts,
             ends_at: ts | null, used: int, usage_limit_total: int | null, active: boolean }>
```

#### `api.list_promotions` · استعلام · بلا أثر
- **من:** `promotions.manage` · **الميزة:** `promotions`
```ts
in:  { status?: 'scheduled'|'active'|'ended', page?: Page }
out: Paged<{ id: uuid, name: string, kind: string, value: int, channels: string[], starts_at: ts,
             ends_at: ts, status: string, uses: int, discount_given: money }>
```

#### `api.list_campaigns` · استعلام · بلا أثر
- **من:** `campaigns.manage` · **الميزة:** `campaigns`
```ts
in:  { status?: string, page?: Page }
out: Paged<{ id: uuid, name: string, channel: string, status: string, recipients: int, delivered: int,
             scheduled_at: ts | null, sent_at: ts | null }>
```

#### `api.get_campaign` · استعلام · بلا أثر
- **من:** `campaigns.manage` · **الميزة:** `campaigns`
```ts
in:  { campaign_id: uuid }
out: { campaign: object,
       stats: { queued: int, sent: int, delivered: int, read: int, failed: int, skipped_no_consent: int,
                opted_out: int, credits_used: int, credits_refunded: int },
       coupon: { code: string, redemptions: int } | null }
```

#### `api.preview_campaign_audience` · استعلام · بلا أثر
- **من:** `campaigns.manage` · **الميزة:** `campaigns`
```ts
in:  { channel: 'whatsapp'|'sms', audience: object /* as in create_campaign */ }
out: { matching: int, eligible: int, excluded_no_consent: int, credits_needed: int,
       sample: { name_masked: string, tier: string }[] /* up to 5 */ }
```

### الفوترة الإلكترونية وخدمات الخادم (المرحلة 6)

**المبادئ:**
- خدمة ZATCA (Node داخل المملكة) تعمل بدور `service_role`، ولا تكتب في الجداول مباشرة. كل أثر عبر هذه الأوامر، فتبقى الحالة في 3.1 هي المرجع.
- الخدمة تضبط سياق المحل لكل نداء بـ`shop_id` في الغلاف، فتسري الأقفال والتدقيق كأوامر الأعضاء.
- التوقيع بترتيب `icv` لكل وحدة إصدار، لأن `pih` كل مستند بصمة ما قبله.
- في الديمو لا تُستدعى هذه النقاط. `private.zatca_simulate()` يكتب نتيجة محاكاة داخل أمر الإصدار.

#### `api.start_einvoicing_onboarding` · أمر · idempotent
يبدأ ربط وحدة إصدار بمنصة «فاتورة» برمز OTP يولّده المالك من البوابة (صالح ساعة).
- **من:** `shop.settings` · **الميزة:** `einvoicing`
```ts
in:  { issuing_unit_id: uuid, otp: string /* 6 digits */, environment: 'simulation'|'production' }
out: { egs_status: 'onboarding', job_id: uuid }
```
- **الأخطاء:** `shop_profile_incomplete`، `state_conflict` (الوحدة `active`، أو قاعدة الديمو).
- **الآثار:** `issuing_units` (`onboarding`)، و`outbox` (مهمة CSR تحمل الرمز، وتُحذف بعد استهلاكه). الرمز لا يُحفظ في غيرها.

#### `api.get_einvoicing_status` · استعلام · بلا أثر
حال كل وحدة إصدار وطابورها: ما لم يُبلَّغ، وأقدمه، والمرفوض.
- **من:** `shop.settings` أو `reports.vat` · **الميزة:** `einvoicing`
```ts
in:  {}
out: { units: { id: uuid, code: string, branch_id: uuid | null, egs_status: string,
                environment: 'simulation'|'production' | null, csid_expires_at: ts | null, last_icv: int,
                queue: { queued: int, signed_unreported: int, oldest_unreported_at: ts | null,
                         over_12h: int, over_24h: int },
                rejected: { document_id: uuid, document_no: string, at: ts, errors: string[] }[],
                warnings_7d: int }[] }
```

#### `api.zatca_record_onboarding` · خدمة
نتيجة ربط وحدة الإصدار: شهادة الإنتاج، أو الفشل.
- **من:** `service_role` · **الميزة:** `einvoicing`
```ts
in:  { job_id: uuid, issuing_unit_id: uuid, outcome: 'active'|'failed', environment: 'simulation'|'production',
       csid_expires_at?: ts, error?: string }
out: { egs_status: 'active'|'not_onboarded' }
```
- **الأخطاء:** `state_conflict` (المهمة منتهية أو لغير هذه الوحدة).
- **الآثار:** `issuing_units`. التفعيل يسمح بالإصدار الحقيقي، والفشل يعيدها `not_onboarded` مع الخطأ.

#### `api.zatca_claim_documents` · خدمة
يحجز دفعة من المستندات للتوقيع بترتيب `icv`، بمهلة تمنع توقيعها مرتين.
- **من:** `service_role` · **الميزة:** `einvoicing` · **الثوابت:** 4، 5
```ts
in:  { issuing_unit_id?: uuid, limit?: int /* <= 50 */, lease_seconds?: int /* default 120 */ }
out: { documents: { document_id: uuid, attempt: int, issuing_unit_id: uuid, icv: int, uuid: uuid,
                    pih: string, payload: object /* seller, buyer, lines, totals, references: all UBL inputs */ }[] }
```
- **الشروط:** المستند قابل للحجز إن كانت محاولته `queued`، وما قبله في الوحدة موقّع.
- **الآثار:** `zatca_documents.claimed_until`.

#### `api.zatca_record_signature` · خدمة
يسجّل التوقيع والبصمة والـQR. المبسطة تصير قابلة للطباعة.
- **من:** `service_role` · **الميزة:** `einvoicing` · **الثوابت:** 4، 5
```ts
in:  { document_id: uuid, attempt: int, invoice_hash: string, qr_tlv: string, xml_path: string, signed_at: ts }
out: { status: 'signed' }
```
- **الأخطاء:** `state_conflict` (المحاولة ليست `queued`، أو مهلتها انتهت، أو `pih` لا يطابق بصمة ما قبلها).
- **الآثار:** `zatca_documents`.

#### `api.zatca_record_result` · خدمة
يسجّل رد ZATCA: إبلاغ، أو تخليص، أو رفض.
- **من:** `service_role` · **الميزة:** `einvoicing`
```ts
in:  { document_id: uuid, attempt: int, http_status: int,
       status: 'reported'|'reported_with_warnings'|'cleared'|'cleared_with_warnings'|'reported_without_clearance'|'rejected',
       warnings?: string[], errors?: string[], cleared_xml_path?: string, cleared_qr_tlv?: string }
out: { status: string, printable: boolean }
```
- **الأخطاء:** `state_conflict` (المحاولة ليست `signed`، أو الحالة لا تناسب نوع المستند).
- **الآثار:** `zatca_documents` (3.1). القياسية تصير قابلة للطباعة بعد التخليص أو رد 303.

#### `api.zatca_retry_document` · خدمة
يعيد إرسال مستند رُفض لخلل تقني بعد إصلاحه: محاولة جديدة بـ`uuid` و`icv` جديدين، ورقم المستند نفسه. الرفض لخطأ في بيانات المشتري يُحل بـ`reissue_invoice`.
- **من:** `service_role` · **الميزة:** `einvoicing` · **الثوابت:** 4، 5
```ts
in:  { document_id: uuid, reason: string }
out: { attempt: int, icv: int, uuid: uuid }
```
- **الأخطاء:** `state_conflict` (آخر محاولة ليست `rejected`).
- **الآثار:** `zatca_documents` (محاولة `queued`)، و`issuing_units.next_icv`. المستند نفسه لا يتغير (الثابت 4).

#### `api.messages_claim_outbox` · خدمة
يحجز رسائل جاهزة للإرسال. يتخطى الترويجية في الساعات الهادئة، ويعيد فحص الموافقة.
- **من:** `service_role` · **الميزة:** `messages`
```ts
in:  { channel: 'whatsapp'|'sms', limit?: int /* <= 100 */, lease_seconds?: int }
out: { messages: { message_id: uuid, to: string, template: string, params: object, kind: 'utility'|'marketing' }[] }
```
- **الآثار:** `messages` (محجوزة). من سحب موافقته: `skipped`، ورد رصيده في `message_credit_ledger`.

#### `api.messages_record_delivery` · خدمة
حالة التسليم من مزود الرسائل. التكرار بـ`(message_id, status)`.
- **من:** `service_role` · **الميزة:** `messages`
```ts
in:  { message_id: uuid, status: 'sent'|'delivered'|'read'|'failed', provider_ref?: string, error?: string,
       opt_out?: boolean, occurred_at: ts }
out: { status: string, credits_refunded: int }
```
- **الآثار:** `messages`. الفشل يرد الرصيد في `message_credit_ledger`. وطلب الإيقاف يكتب `customer_consents` (`granted = false`، الدليل `message_reply`).

### الديمو

**المبادئ:**
- قاعدة الديمو PGlite في المتصفح، تُبنى من الهجرات ثم ملف الديمو `pixa/db/pglite/demo.sql` (D21). الملف ليس هجرة ولا يصل إلى الخادم، فلا أدوات ديمو في الإنتاج، ولا حالة ديمو، ولا طريقة ليعمل أحد باسم غير صاحب التوكن. واختبار الكتالوج يتحقق من غيابها على المحركين.
- **الشخصيات مستخدمون:** خمسة مستخدمين بمعرّفات ثابتة `de000000-0000-4000-8000-00000000000N` (`private.demo_personas()`، وتُصدَّر وقت البناء إلى `DEMO_PERSONAS` في المحوّل)، كل منهم عضو في محل الديمو بالدور النظامي الذي باسمه: المالك «عبدالله» (1، رمزه 1357)، والمدير «نورة» (2، كل الفروع، رمزها 2580)، والكاشير «فهد» (3)، والفني «ماجد» (4)، والمحاسب «ريم» (5، كل الفروع). الكاشير والفني في الفرع الأول. الأسماء والرموز عامة لأنه ديمو.
- **تبديل الشخصية في المنفذ لا في القاعدة:** لا دخول في الديمو. محوّل PGlite يرسل معرّف الشخصية النشطة في `sub` كما يرسل PostgREST صاحب التوكن، ويحفظها في المتصفح ويبلّغ بها التبويبات. فكل ما في القاعدة (العضوية، والصلاحيات، والموافقة، والتدقيق، ومفتاح التكرار) يعمل كما على الخادم.
- **المحل:** ملف الديمو يضيف بمشغّل (trigger) الشخصيات الأربع إلى كل محل تنشئه شخصية المالك، وأول محل لها هو محل الديمو (`private.demo_state.shop_id`). ووحدات إصدار الديمو `simulated` بمشغّل آخر.
- **بذرة `standard` و`busy`:**
  - **فرعان:** الثاني «فرع الملز» (B02) بإضافة فرع مدفوعة في التجربة. يُدرج مباشرة حتى يصل `create_branch` (M6)، بعد دفع إضافته كما سيفعل ذلك الأمر، لأن الفرع بعد الدفع.
  - **أثره على فوترة البذرة:** في `standard` فاتورة إضافة مدفوعة وإضافة فعّالة واحدة (`extra_branch`)، وكانتا صفرًا. وفي `busy` ثلاث فواتير (فاتورة الفرع وفاتورتا اشتراك) وثلاث إضافات فعّالة (`repairs` و`accounting` و`extra_branch`)، وكانت فاتورتين وإضافتين. وتجديده الشهري يشمل `extra_branch`.
  - **المخزون (M1):** آيفون وجالاكسي، وإكسسوارات، وقطع غيار، في الفرعين. والرصيد الافتتاحي والاستلامات والتسويات والجرد كلها عبر أوامر M1 بشخصياتها.
  - **المبيعات (M2):** عبر أوامر M2 بشخصياتها، على تقويم المحل: ساعة البذر تُضبط على ساعة محلية في اليوم المقصود (`private.demo_at`)، فلا تقع وردية في الليل أيًا كانت ساعة البناء.
    - **اليوم الثاني:** درج ثانٍ في الفرع الأول، ووردية «فهد» فيه بعهدة 500 ر.س. باقة آيفون بخصم على المستند ودفع مقسّم بين البطاقة والنقد، وجالاكسي بخصم سطر فوق حد الكاشير بموافقة «نورة» برمزها، وصرف من الدرج، وبيع لـ«نورة» بفيزا ونقد، ثم عدّ مطابق وإقفال.
    - **اليوم الثالث:** وردية في كل فرع. مستعمل يُباع بالـIMEI، وخصومات على المستند، وصرف أجرة توصيل. وفي الفرع الأول عدّ ناقص 10 ر.س، فتطلب «نورة» إعادة العدّ، ثم تقفل الوردية بالفرق. وجرد الإكسسوارات بعدها يعدّ ما تركته المبيعات.
    - **اليوم:** ورديتان مفتوحتان في الفرعين، ومبيعات في الساعتين ونصف التي سبقت البذر من يوم المحل (في اللقطة من 13:30 إلى 16:00)، وسلة معلّقة. فيفتح الزائر يومًا فيه مبيعات وورديات مفتوحة.
    - **`busy`:** فوق ذلك وردية في كل فرع لكل يوم من الأيام الخمسة الماضية، تُعدّ وتُقفل.
    - **العدد:** في `standard` خمس ورديات، منها اثنتان مفتوحتان، وثلاث عشرة فاتورة. وفي `busy` خمس عشرة وردية وإحدى وثلاثون فاتورة.
    - **التكلفة:** أسعار شراء الجوالات في الاستلامات تحت أسعار بيعها بلا ضريبة، فلا يبيع المحل بخسارة.
  - **`demo_cmd` يتوقف على أول خطأ:** الأمر الذي يعيد خطأً محفوظًا (1.6) يوقف البذر برسالة فيها الخطأ، فلا تُبنى لقطة ناقصة.
- **أدوات الديمو** لأي شخصية، وغيرها يُرفض بـ`shop_not_member`. لا تحتاج ميزة ولا صلاحية، ولا تمر بفحص وضع القراءة. نطاق مفتاحها المعرّف الصفري (1.4)، وتُسجَّل في محل الديمو باسم عضوية الشخصية فيه. والمنفذ لا يرسلها إلا عبر محوّل الديمو.
- **ملفات الديمو:** المحرك وحزمة ملفاته واللقطة تحت `/v2/demo/` بأسماء فيها بصمة المحتوى، فالبناء الجديد اسم جديد لا ملف قديم. ويخدمها عامل الخدمة في الإطار من ذاكرته أولًا، ولا يحمّلها مسبقًا: فحص الحزمة (`pixa/scripts/check-bundle.mjs`) يرفض قائمة تحميل مسبق فيها شيء منها.

#### `api.demo_reset` · ديمو
يعيد القاعدة إلى بذرة السيناريو.
- **من:** أي شخصية
```ts
in:  { scenario?: 'standard'|'empty'|'busy' /* default standard */ }
out: { reset_at: ts, shop_id: uuid | null /* null in 'empty' */, persona: 'owner' }
```
- **الآثار:** تُمحى المحلات كلها ومفاتيح التكرار وسلسلة فواتير المنصة، وتُصفَّر `private.clock` (`offset_by` و`base_offset` معًا)، ثم يُبذر السيناريو من جديد عبر الأوامر نفسها على الساعة الحقيقية. و`private.demo_state` بالمحل الجديد.
- `persona: 'owner'`: الديمو يبدأ من جديد بشخصية المالك، والمنفذ يبدّل إليها.
- يُسجَّل الأمر في محل الديمو الجديد باسم عضوية الشخصية فيه، لأن المحل القديم وعضويته مُحيا.

#### `api.demo_toggle_addon` · ديمو
يضبط حالة إضافة أو الباقة مباشرة، ليرى الزائر أثرها: فتح الشاشات وإغلاقها، والمهلة، ووضع القراءة.
- **من:** أي شخصية
```ts
in:  { addon_key: 'base'|'extra_branch'|'repairs'|'online_store'|'loyalty_marketing'|'accounting',
       state: 'trialing'|'active'|'past_due'|'lapsed'|'canceled', quantity?: int }
out: { features: { key: string, entitled: boolean }[], shop_mode: 'full'|'read_only' }
```
- **الآثار:** `shop_subscription` أو `shop_addons`، بأوقات تحقق الحالة المطلوبة على الساعة الحالية.

#### `api.demo_set_clock` · ديمو
يقدّم الساعة أو يجمّدها أو يعيدها، لعرض نهاية التجربة والمهلة وانتهاء الحجز والساعات الهادئة.
- **من:** أي شخصية
```ts
in:  { action: 'advance'|'freeze'|'reset', seconds?: int /* advance: 1..31622400 */, at?: ts /* freeze; default now */ }
out: { now: ts }
```
- **الآثار:** `private.clock`. `advance` يقدّم الساعة المجمّدة أيضًا، و`reset` يعيد `offset_by` إلى `base_offset` (1.8، D25) ويفك التجميد.

#### `api.demo_simulate_payment` · ديمو
يحاكي نتيجة بوابة الدفع لفاتورة اشتراك أو طلب متجر.
- **من:** أي شخصية
```ts
in:  { checkout_id?: uuid, invoice_id?: uuid, order_id?: uuid /* exactly one */, outcome: 'paid'|'failed' }
out: { applied: true, result: object /* billing_apply or store_payment_apply output */ }
```
- **الأخطاء:** `validation_failed` (القاعدة `exactly_one`)، و`not_found` (فاتورة ليست من محل الديمو، وكل `order_id` حتى يصل المتجر في M9)، و`state_conflict` (فاتورة غير `pending`، إلا `failed` تُدفع).
- `checkout_id` هو معرّف فاتورة الاشتراك المعلقة التي يعيدها `start_checkout` (M8)، فيعامَل كـ`invoice_id`.
- **الآثار:** يستدعي `billing_apply` أو `store_payment_apply` داخليًا بالمزود `demo` ورقم حدث مولّد.

---

## 5. قرارات الأسئلة المفتوحة

حُسمت في 2026-12-06 بتفويض صاحب المشروع (U16)، وسجلها في [`decisions.md`](decisions.md): D17 وD18 وD19. والعقد أعلاه مكتوب بها.

| # | السؤال | القرار | متى يُراجع |
|---|---|---|---|
| 1 | وحدة رصيد الرسائل | رسالة الخدمة (الإيصال، وتحديث الصيانة، وحالة الطلب) برصيد واحد، والترويجية بخمسة. الباقات مفاتيح في كتالوج `addons`، فيتغير سعرها دون تغيير العقد. التجربة 50 رصيدًا | عند ربط واتساب في المرحلة 6 |
| 2 | ضريبة السطر | كما في 1.7: `vat_i = amount_i - net_i` من السعر الشامل (BR-KSA-51)، وضريبة الفئة بالتقريب (BR-CO-17)، والفرق في `vat_adjustment` | إن رفضتها أداة ZATCA الرسمية (لا مجرد تحذير)، نتحول إلى `vat_i = round_half_up(net_i * rate / 10000)`. والتغيير في `private.price_lines()` ومتجهاتها وحدها |
| 3 | المستند الذي ترفضه ZATCA | **الخلل التقني:** محاولة جديدة بـ`uuid` و`icv` جديدين ورقم المستند نفسه، والمرفوضة تبقى في السلسلة.<br>**خطأ بيانات المشتري في القياسية:** `reissue_invoice`، أي 381 ثم 388 جديدة | في بيئة المحاكاة قبل أول تاجر |
| 4 | التزامات العميل في وضع القراءة | تُسمح أوامرها (1.9، وD17): تسليم الصيانة وإقفالها، وإلغاء الطلب، والمرتجع، واستلام التحويل. ولا بيع جديد ولا عربون جديد | — |
| 5 | المهلة بعد التجربة | لا مهلة: وضع القراءة عند نهايتها، بتذكير قبلها بثلاثة أيام وبيوم. المهلة لمن دفع وتعثر | بعد أول 30 محلًا |
| 6 | الشحن والتخليص على الشراء | تُضاف إلى تكلفة المخزون، موزعة على الاستلامات بنسبة قيمتها (مبادئ M5، وD18) | مع تأكيد المحاسب (D9) |
| 7 | الساعات الهادئة | لا ترويج من 22:00 إلى 09:00، ولا من 01:00 إلى 12:00 في رمضان، كما في لائحة الرسائل ([`research/notes/saudi_compliance.md`](research/notes/saudi_compliance.md)). تواريخ رمضان في جدول تحدّثه المنصة سنويًا | عند تغيّر اللائحة |
| 8 | الموافقة الهاتفية على تقدير الصيانة | لا تُقبل. الموافقة توقيع، أو حضور، أو رابط يُرسل للعميل في المكالمة نفسها | — |
| 9 | الافتراضات الأخرى (المعلّمة بـ«افتراض» في مواضعها) | تُعتمد كما كُتبت (D19)، إلا التخفيض اللاحق من المورد بلا مرتجع: يُنقص التكلفة، لا إيرادًا آخر (D18) | «لا بيع بالآجل» بعد أول 30 محلًا |

**الافتراضات المعتمدة في البند 9:**
- الجداول في مخطط `app` غير المكشوف (1.1).
- العميل يدفع مجموع أسعار الرف، والمحل يتحمل فرق الهللة (1.7).
- المتوسط المرجّح للمحل كله لا لكل فرع، وأجرة الفني لا تُرسمل (1.11).
- لا بيع بالآجل، ولا حجز بعربون في البيع (1.12).
- منع شروط وسيلة الدفع بقراءة واسعة (1.12).
- الأدوار النظامية لا تُعدَّل، ومالك واحد لكل محل (2.3).
- `extra_branch` خارج التجربة (2.2).
- القيود تُكتب دائمًا، والإضافة تفتح رؤيتها (2.1).
- المرتجع يشير إلى فاتورة دائمًا (M3).
- المحل غير المسجل في الضريبة يحمّل ضريبة المورد على التكلفة (M5).

---

## 6. الفهرس

كل نقطة في مخطط `api` صف هنا، بترتيب القسم 4. فحص CI (`pixa/tests/db/catalog.test.ts`) يطابق هذا الجدول مع دوال `api` في القاعدة: دالة بلا صف يُفشل البناء دائمًا، وصف بلا دالة يُفشله من حين تُبنى وحدته. الوحدات المبنية مذكورة في الفحص نفسه، ويضيف كل طلب دمج وحدته إليها. وكذلك نوع الدالة وصلاحياتها، وعمود «قراءة» يطابق قائمة وضع القراءة في القاعدة.

**قراءة الأعمدة:**
- **النوع:** `أمر`، أو `استعلام`، أو `قراءة مدققة`، أو `عام` (زائر بلا هوية: أمر أو استعلام)، أو `خدمة` (`service_role` وحده)، أو `ديمو` (ملف الديمو، في قاعدة الديمو وحدها). «تصفية» يعمل بعد انتهاء الإضافة. «قراءة» أمر مسموح في وضع القراءة، والاستعلامات والقراءات المدققة تعمل فيه دائمًا. وأدوات الديمو لا تمر بفحص الوضع أصلًا.
- **الميزة:** «الباقة» يكفيها وضع المحل. و«—» لا تحتاج ميزة.
- **الصلاحية:** المالك يملكها كلها. التفصيل في مواصفة النقطة.

**العدد:** 232 نقطة: 126 أمرًا، و79 استعلامًا، و4 قراءات مدققة، و10 نقاط عامة (4 أوامر و6 استعلامات)، و9 خدمات، و4 أدوات ديمو.

| النقطة | النوع | الوحدة | الميزة | الصلاحية |
|---|---|---|---|---|
| `create_shop` | أمر | M0 | — | مستخدم مسجّل |
| `update_shop_profile` | أمر | M0 | الباقة | `shop.settings` |
| `update_settings` | أمر | M0 | الباقة، و`repairs` لقسمها | `shop.settings` |
| `create_role` | أمر | M0 | `team` | `roles.manage` |
| `update_role` | أمر | M0 | `team` | `roles.manage` |
| `delete_role` | أمر | M0 | `team` | `roles.manage` |
| `create_attachment` | أمر، قراءة | M0 | ميزة الكيان | صلاحية الكيان المرتبط |
| `get_session` | استعلام | M0 | — | مستخدم مسجّل |
| `get_clock` | استعلام | M0 | — | مستخدم مسجّل |
| `get_shop` | استعلام | M0 | الباقة | أي عضو |
| `list_roles` | استعلام | M0 | `team` | `roles.manage` أو `team.manage` |
| `get_permission_catalog` | استعلام | M0 | `team` | `roles.manage` |
| `list_addons` | استعلام | M0 | — | أي عضو، والأسعار `billing.manage` |
| `get_monthly_bill` | استعلام | M0 | — | `billing.manage` |
| `search_global` | استعلام | M0 | الباقة | أي عضو |
| `save_category` | أمر | M1 | `inventory` | `catalog.manage` |
| `create_product` | أمر | M1 | `inventory` | `catalog.manage` |
| `update_product` | أمر | M1 | `inventory` | `catalog.manage` |
| `save_variant` | أمر | M1 | `inventory` | `catalog.manage` |
| `archive_catalog_item` | أمر | M1 | `inventory` | `catalog.manage` |
| `receive_goods` | أمر | M1 | `inventory`، `purchasing` | `inventory.receive` |
| `update_unit` | أمر | M1 | `inventory` | `catalog.manage` |
| `correct_unit_imei` | أمر | M1 | `inventory` | `inventory.adjust` |
| `adjust_stock` | أمر | M1 | `inventory` | `inventory.adjust` |
| `start_stocktake` | أمر | M1 | `inventory` | `stocktake.count` |
| `record_stocktake_counts` | أمر | M1 | `inventory` | `stocktake.count` |
| `submit_stocktake` | أمر | M1 | `inventory` | `stocktake.count` |
| `reopen_stocktake` | أمر | M1 | `inventory` | `stocktake.apply` |
| `apply_stocktake` | أمر | M1 | `inventory` | `stocktake.apply` |
| `cancel_stocktake` | أمر | M1 | `inventory` | `stocktake.count` |
| `import_batch` | أمر | M1 | `inventory`، أو `customers`، أو `purchasing` بحسب النوع | `import.run`، ومعها `customers.manage` أو `suppliers.manage` لنوعيهما |
| `list_products` | استعلام | M1 | `inventory` | `catalog.view` |
| `get_product` | استعلام | M1 | `inventory` | `catalog.view` |
| `list_units` | استعلام | M1 | `inventory` | `inventory.view` |
| `get_unit` | استعلام | M1 | `inventory` | `inventory.view` |
| `check_imei` | استعلام | M1 | `inventory` | `inventory.view` أو `trade_in.create` |
| `get_stock_levels` | استعلام | M1 | `inventory` | `inventory.view` |
| `list_stock_movements` | استعلام | M1 | `inventory` | `inventory.view` |
| `list_stocktakes` | استعلام | M1 | `inventory` | `stocktake.count` |
| `get_stocktake` | استعلام | M1 | `inventory` | `stocktake.count` |
| `list_goods_receipts` | استعلام | M1 | `inventory` | `inventory.view` |
| `get_goods_receipt` | استعلام | M1 | `inventory` | `inventory.view` |
| `get_label_data` | استعلام | M1 | `inventory` | `catalog.view` |
| `list_categories` | استعلام | M1 | `inventory` | `catalog.view` |
| `save_register` | أمر | M2 | `pos` | `shop.settings` |
| `open_shift` | أمر | M2 | `pos` | `shift.open` |
| `record_cash_movement` | أمر | M2 | `pos` | `shift.cash_move` |
| `park_cart` | أمر | M2 | `pos` | `pos.sell` |
| `discard_parked_cart` | أمر | M2 | `pos` | `pos.sell` |
| `complete_sale` | أمر | M2 | `pos`، `promotions`، `loyalty`، `trade_in`، `messages` | `pos.sell`، والخصم والسعر والاستبدال بصلاحياتها |
| `send_receipt` | أمر | M2 | `messages` | `messages.send` |
| `submit_shift_count` | أمر، قراءة | M2 | `pos` | `shift.close` لورديته، أو `shift.review` |
| `request_shift_recount` | أمر، قراءة | M2 | `pos` | `shift.review` |
| `close_shift` | أمر، قراءة | M2 | `pos` | `shift.close`، أو `shift.review` بفرق |
| `price_cart` | استعلام | M2 | `pos` | `pos.sell` |
| `search_sellables` | استعلام | M2 | `pos` | `pos.sell` |
| `list_sellables` | استعلام | M2 | `pos` | `pos.sell` |
| `get_pos_context` | استعلام | M2 | `pos` | `pos.sell` |
| `list_approvers` | استعلام | M2 | الباقة | أي عضو |
| `list_parked_carts` | استعلام | M2 | `pos` | `pos.sell` |
| `get_shift` | استعلام | M2 | `pos` | `shift.open` لورديته، أو `shift.review` |
| `list_shifts` | استعلام | M2 | `pos` | `shift.review` أو `reports.view` |
| `list_sales_documents` | استعلام | M2 | `pos` | `sales.view_all`، أو `pos.sell` لورديته |
| `get_document` | استعلام | M2 | `pos` | `sales.view_all`، أو `pos.sell` لورديته |
| `get_today` | استعلام | M2 | الباقة | أي عضو |
| `create_return` | أمر، قراءة | M3 | `returns` | `returns.create` |
| `issue_credit_note` | أمر | M3 | `returns` | `invoices.adjust` |
| `issue_debit_note` | أمر | M3 | `returns` | `invoices.adjust` |
| `reissue_invoice` | أمر | M3 | `returns` | `invoices.adjust` |
| `create_customer` | أمر | M3 | `customers` | `customers.manage` |
| `update_customer` | أمر | M3 | `customers` | `customers.manage` |
| `record_consent` | أمر | M3 | `customers` | `customers.manage` |
| `export_customer_data` | قراءة مدققة، قراءة | M3 | `customers` | `customers.privacy` |
| `anonymize_customer` | أمر، قراءة | M3 | `customers` | `customers.privacy` |
| `set_trade_in_prices` | أمر | M3 | `trade_in` | `trade_in.prices` |
| `start_trade_in` | أمر | M3 | `trade_in` | `trade_in.create` |
| `assess_trade_in` | أمر | M3 | `trade_in` | `trade_in.create` |
| `accept_trade_in` | أمر | M3 | `trade_in` | `trade_in.accept` |
| `cancel_trade_in` | أمر | M3 | `trade_in` | `trade_in.create` |
| `start_refurbishment` | أمر | M3 | `trade_in` | `inventory.adjust` |
| `finish_refurbishment` | أمر | M3 | `trade_in` | `inventory.adjust` |
| `list_customers` | استعلام | M3 | `customers` | `customers.view` |
| `get_customer` | استعلام | M3 | `customers` | `customers.view` |
| `check_warranty` | استعلام | M3 | `customers` | `customers.view` أو `repairs.intake` |
| `get_returnable_lines` | استعلام | M3 | `returns` | `returns.create` |
| `list_trade_ins` | استعلام | M3 | `trade_in` | `trade_in.create` |
| `get_trade_in` | استعلام | M3 | `trade_in` | `trade_in.create` |
| `get_trade_in_quote` | استعلام | M3 | `trade_in` | `trade_in.create` |
| `create_repair_ticket` | أمر | M4 | `repairs`، `customers` | `repairs.intake` |
| `update_repair_ticket` | أمر | M4 | `repairs` | `repairs.intake` |
| `assign_repair` | أمر | M4 | `repairs` | `repairs.manage` |
| `set_repair_estimate` | أمر | M4 | `repairs`، `messages` | `repairs.diagnose` |
| `record_repair_decision` | أمر | M4 | `repairs` | `repairs.intake` |
| `take_repair_deposit` | أمر | M4 | `repairs` | `repairs.deliver` |
| `add_repair_part` | أمر | M4 | `repairs` | `repairs.work` مسندًا إليه، أو `repairs.manage` |
| `remove_repair_part` | أمر | M4 | `repairs` | `repairs.work` مسندًا إليه، أو `repairs.manage` |
| `start_repair` | أمر | M4 | `repairs` | `repairs.work` |
| `move_repair` | أمر | M4 | `repairs` | `repairs.diagnose` أو `repairs.work` بحسب الحالة |
| `record_repair_qc` | أمر | M4 | `repairs`، `messages` | `repairs.qc` |
| `deliver_repair` | أمر، تصفية، قراءة | M4 | `repairs`، `loyalty` | `repairs.deliver`، والخصم `pos.discount` |
| `close_repair_unrepaired` | أمر، تصفية، قراءة | M4 | `repairs` | `repairs.deliver` |
| `add_repair_note` | أمر | M4 | `repairs` | `repairs.intake` أو `repairs.work` |
| `send_repair_update` | أمر | M4 | `messages`، `repairs` | `messages.send` |
| `reveal_repair_passcode` | قراءة مدققة | M4 | `repairs` | `repairs.work` مسندًا إليه، أو `repairs.manage` |
| `public_get_repair_status` | عام، استعلام | M4 | `repairs` | زائر |
| `public_respond_repair_estimate` | عام، أمر | M4 | `repairs` | زائر |
| `list_repair_tickets` | استعلام | M4 | `repairs` | `repairs.view` |
| `get_repair_ticket` | استعلام | M4 | `repairs` | `repairs.view` |
| `get_repair_message_preview` | استعلام | M4 | `repairs` | `repairs.view` |
| `create_supplier` | أمر | M5 | `purchasing` | `suppliers.manage` |
| `update_supplier` | أمر | M5 | `purchasing` | `suppliers.manage` |
| `create_purchase_order` | أمر | M5 | `purchasing` | `purchasing.order` |
| `update_purchase_order` | أمر | M5 | `purchasing` | `purchasing.order` |
| `send_purchase_order` | أمر | M5 | `purchasing` | `purchasing.order` |
| `cancel_purchase_order` | أمر | M5 | `purchasing` | `purchasing.order` |
| `close_purchase_order` | أمر | M5 | `purchasing` | `purchasing.order` |
| `record_supplier_bill` | أمر | M5 | `purchasing` | `purchasing.bill` |
| `record_supplier_payment` | أمر | M5 | `purchasing` | `purchasing.pay` |
| `create_supplier_return` | أمر | M5 | `purchasing` | `purchasing.return` |
| `record_supplier_credit` | أمر | M5 | `purchasing` | `purchasing.bill` |
| `list_suppliers` | استعلام | M5 | `purchasing` | `suppliers.view` |
| `get_supplier` | استعلام | M5 | `purchasing` | `suppliers.view` |
| `list_purchase_orders` | استعلام | M5 | `purchasing` | `purchasing.order` أو `suppliers.view` |
| `get_purchase_order` | استعلام | M5 | `purchasing` | `purchasing.order` أو `suppliers.view` |
| `list_supplier_bills` | استعلام | M5 | `purchasing` | `purchasing.bill` أو `suppliers.view` |
| `get_supplier_bill` | استعلام | M5 | `purchasing` | `purchasing.bill` أو `suppliers.view` |
| `create_branch` | أمر | M6 | `branches_extra` | `branches.manage` |
| `update_branch` | أمر | M6 | الباقة | `branches.manage` |
| `deactivate_branch` | أمر | M6 | الباقة | `branches.manage` |
| `reactivate_branch` | أمر | M6 | `branches_extra` | `branches.manage` |
| `create_transfer` | أمر | M6 | `transfers` | `transfers.create` |
| `update_transfer` | أمر | M6 | `transfers` | `transfers.create` |
| `ship_transfer` | أمر | M6 | `transfers` | `transfers.ship` |
| `receive_transfer` | أمر، تصفية، قراءة | M6 | `transfers` | `transfers.receive` |
| `resolve_transfer_discrepancy` | أمر، تصفية | M6 | `transfers` | `inventory.adjust` |
| `cancel_transfer` | أمر | M6 | `transfers` | `transfers.create` |
| `list_branches` | استعلام | M6 | الباقة | أي عضو |
| `list_transfers` | استعلام | M6 | `transfers` | `transfers.create` أو `transfers.ship` أو `transfers.receive` |
| `get_transfer` | استعلام | M6 | `transfers` | `transfers.create` أو `transfers.ship` أو `transfers.receive` |
| `report_sales` | استعلام | M7 | `reports` | `reports.view`، والربح `cost.view` |
| `report_vat` | استعلام | M7 | `reports` | `reports.vat` |
| `report_inventory_valuation` | استعلام | M7 | `reports` | `reports.view` و`cost.view` |
| `report_shifts` | استعلام | M7 | `reports` | `reports.view` أو `shift.review` |
| `export_dataset` | قراءة مدققة، قراءة | M7 | — | `data.export`، وصلاحية رؤية المجموعة |
| `record_expense` | أمر | M7 | `accounting` | `expenses.manage` |
| `reverse_expense` | أمر | M7 | `accounting` | `expenses.manage` |
| `save_account` | أمر | M7 | `accounting` | `accounting.manage` |
| `save_account_mapping` | أمر | M7 | `accounting` | `accounting.manage` |
| `set_lock_date` | أمر | M7 | `accounting` | `accounting.manage` |
| `post_journal_entry` | أمر | M7 | `accounting` | `accounting.manage` |
| `reverse_journal_entry` | أمر | M7 | `accounting` | `accounting.manage` |
| `list_accounts` | استعلام | M7 | `accounting` | `accounting.view` |
| `list_journal_entries` | استعلام | M7 | `accounting` | `accounting.view` |
| `get_journal_entry` | استعلام | M7 | `accounting` | `accounting.view` |
| `get_trial_balance` | استعلام | M7 | `accounting` | `accounting.view` |
| `report_profit_loss` | استعلام | M7 | `accounting` | `accounting.view` و`cost.view` |
| `list_expenses` | استعلام | M7 | `accounting` | `expenses.manage` أو `accounting.view` |
| `export_accounting` | قراءة مدققة، قراءة | M7 | `accounting` | `accounting.manage` |
| `invite_member` | أمر | M8 | `team` | `team.manage` |
| `revoke_invite` | أمر | M8 | `team` | `team.manage` |
| `accept_invite` | أمر | M8 | — | مستخدم مسجّل |
| `update_member` | أمر | M8 | `team` | `team.manage` |
| `deactivate_member` | أمر | M8 | `team` | `team.manage` |
| `reactivate_member` | أمر | M8 | `team` | `team.manage` |
| `set_my_pin` | أمر | M8 | الباقة | أي عضو |
| `start_checkout` | أمر، قراءة | M8 | — | `billing.manage` |
| `add_addon` | أمر | M8 | — | `billing.manage` |
| `cancel_addon` | أمر، قراءة | M8 | — | `billing.manage` |
| `resume_addon` | أمر | M8 | — | `billing.manage` |
| `change_addon_quantity` | أمر | M8 | — | `billing.manage` |
| `cancel_subscription` | أمر، قراءة | M8 | — | `billing.manage` |
| `resume_subscription` | أمر، قراءة | M8 | — | `billing.manage` |
| `buy_message_credits` | أمر | M8 | — | `billing.manage` |
| `billing_apply` | خدمة | M8 | — | `service_role` |
| `list_members` | استعلام | M8 | الباقة | أي عضو |
| `get_subscription` | استعلام | M8 | — | `billing.manage` |
| `list_subscription_invoices` | استعلام | M8 | — | `billing.manage` |
| `get_subscription_invoice` | استعلام | M8 | — | `billing.manage` |
| `list_audit_events` | استعلام | M8 | `team` | `audit.view` |
| `get_message_balance` | استعلام | M8 | — | `messages.send` أو `billing.manage` |
| `list_messages` | استعلام | M8 | `messages` | `messages.send` أو `campaigns.manage` |
| `update_store_settings` | أمر | M9 | `online_store` | `store.manage` |
| `publish_store` | أمر | M9 | `online_store` | `store.manage` |
| `set_store_listing` | أمر | M9 | `online_store` | `store.manage` |
| `save_shipping_carrier` | أمر | M9 | `shipping` | `store.manage` |
| `prepare_order` | أمر | M9 | `online_store` | `orders.manage` |
| `ship_order` | أمر | M9 | `shipping` | `orders.manage` |
| `mark_order_ready` | أمر | M9 | `online_store` | `orders.manage` |
| `complete_order` | أمر | M9 | `online_store`، `loyalty` | `orders.manage`، أو `service_role` للناقل |
| `cancel_order` | أمر، تصفية، قراءة | M9 | `online_store` | `orders.manage` |
| `public_get_store` | عام، استعلام | M9 | `online_store` | زائر |
| `public_list_store_items` | عام، استعلام | M9 | `online_store` | زائر |
| `public_get_store_item` | عام، استعلام | M9 | `online_store` | زائر |
| `public_price_cart` | عام، استعلام | M9 | `online_store` | زائر |
| `public_place_order` | عام، أمر | M9 | `online_store` | زائر |
| `public_track_order` | عام، استعلام | M9 | `online_store` | زائر |
| `public_retry_payment` | عام، أمر | M9 | `online_store` | زائر |
| `public_cancel_order` | عام، أمر | M9 | `online_store` | زائر |
| `store_payment_apply` | خدمة | M9 | `online_store` | `service_role` |
| `get_store_settings` | استعلام | M9 | `online_store` | `store.manage` |
| `list_store_listings` | استعلام | M9 | `online_store` | `store.manage` |
| `list_orders` | استعلام | M9 | `online_store` | `orders.view` |
| `get_order` | استعلام | M9 | `online_store` | `orders.view` |
| `update_loyalty_program` | أمر | M10 | `loyalty` | `loyalty.manage` |
| `adjust_points` | أمر | M10 | `loyalty` | `loyalty.manage` |
| `create_coupon` | أمر | M10 | `promotions` | `promotions.manage` |
| `update_coupon` | أمر | M10 | `promotions` | `promotions.manage` |
| `create_promotion` | أمر | M10 | `promotions` | `promotions.manage` |
| `update_promotion` | أمر | M10 | `promotions` | `promotions.manage` |
| `end_promotion` | أمر | M10 | `promotions` | `promotions.manage` |
| `create_campaign` | أمر | M10 | `campaigns` | `campaigns.manage` |
| `send_campaign` | أمر | M10 | `campaigns`، `messages` | `campaigns.manage` |
| `cancel_campaign` | أمر | M10 | `campaigns` | `campaigns.manage` |
| `get_loyalty_program` | استعلام | M10 | `loyalty` | `customers.view` |
| `list_coupons` | استعلام | M10 | `promotions` | `promotions.manage` |
| `list_promotions` | استعلام | M10 | `promotions` | `promotions.manage` |
| `list_campaigns` | استعلام | M10 | `campaigns` | `campaigns.manage` |
| `get_campaign` | استعلام | M10 | `campaigns` | `campaigns.manage` |
| `preview_campaign_audience` | استعلام | M10 | `campaigns` | `campaigns.manage` |
| `start_einvoicing_onboarding` | أمر | المرحلة 6 | `einvoicing` | `shop.settings` |
| `get_einvoicing_status` | استعلام | المرحلة 6 | `einvoicing` | `shop.settings` أو `reports.vat` |
| `zatca_record_onboarding` | خدمة | المرحلة 6 | `einvoicing` | `service_role` |
| `zatca_claim_documents` | خدمة | المرحلة 6 | `einvoicing` | `service_role` |
| `zatca_record_signature` | خدمة | المرحلة 6 | `einvoicing` | `service_role` |
| `zatca_record_result` | خدمة | المرحلة 6 | `einvoicing` | `service_role` |
| `zatca_retry_document` | خدمة | المرحلة 6 | `einvoicing` | `service_role` |
| `messages_claim_outbox` | خدمة | المرحلة 6 | `messages` | `service_role` |
| `messages_record_delivery` | خدمة | المرحلة 6 | `messages` | `service_role` |
| `demo_reset` | ديمو | الديمو | — | أي شخصية |
| `demo_toggle_addon` | ديمو | الديمو | — | أي شخصية |
| `demo_set_clock` | ديمو | الديمو | — | أي شخصية |
| `demo_simulate_payment` | ديمو | الديمو | — | أي شخصية |
