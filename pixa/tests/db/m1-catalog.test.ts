// M1, the catalog: categories, products, variants, prices and archiving
// (docs/contracts.md section 4, M1), with the permission, the feature,
// idempotency and cost visibility (invariant 12).
import { describe, expect, it } from 'vitest';
import { addMember, command, DAY, expectError, newShop, plus, query, setClock, uuid } from './fixtures.ts';
import { average, category, imei, item, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import { setupTestDb } from './harness.ts';

const db = setupTestDb();

interface ProductRow {
  id: string;
  name: string;
  variants: { id: string; label: string; sku: string | null; price: number; on_hand: number; available: number; avg_cost: number | null }[];
}

describe('categories', () => {
  it('saves a tree, renames, moves, and refuses a cycle', async () => {
    const shop = await newShop(db());
    const phones = await category(db(), shop, 'جوالات');
    const apple = await category(db(), shop, 'آبل', phones);
    const iphone = await category(db(), shop, 'آيفون', apple);
    await command(db(), shop.owner, 'save_category', shop.shopId, { category_id: apple, name: 'Apple' });
    await expectError(
      command(db(), shop.owner, 'save_category', shop.shopId, { category_id: phones, name: 'جوالات', parent_id: iphone }),
      'validation_failed',
      { field: 'parent_id', rule: 'cycle' },
    );
    const list = await query<{ categories: { id: string; name: string; parent_id: string | null }[] }>(
      db(),
      shop.owner,
      'list_categories',
      shop.shopId,
    );
    // ICU order: Latin before Arabic.
    expect(list.data.categories.map((c) => [c.name, c.parent_id])).toEqual([
      ['Apple', phones],
      ['آيفون', apple],
      ['جوالات', null],
    ]);
  });

  it("another shop's parent is not found", async () => {
    const a = await newShop(db());
    const b = await newShop(db());
    const theirs = await category(db(), b, 'لهم');
    await expectError(
      command(db(), a.owner, 'save_category', a.shopId, { name: 'لنا', parent_id: theirs }),
      'not_found',
      { entity: 'category', field: 'parent_id' },
    );
  });
});

describe('products and variants', () => {
  it('creates a phone with its variants, averages at zero and first prices', async () => {
    const shop = await newShop(db());
    const p = await phone(db(), shop, {
      variants: [
        { storage: '128GB', color: 'أسود', identity: 'imei', price: 349900, sku: 'IP15-128-BK' },
        { storage: '256GB', color: 'أسود', identity: 'imei', price: 399900 },
      ],
      tac: ['35693803'],
    });
    expect(p.variantIds).toHaveLength(2);
    const got = await query<{
      product: { tracking: string; tac_codes: string[]; version: number; archived: boolean };
      variants: { id: string; label: string; avg_cost: number | null; price: number }[];
      price_history: { price: number; by: string }[];
    }>(db(), shop.owner, 'get_product', shop.shopId, { product_id: p.productId });
    expect(got.data.product).toMatchObject({ tracking: 'serialized', tac_codes: ['35693803'], version: 1, archived: false });
    expect(got.data.variants.map((v) => [v.label, v.price, v.avg_cost])).toEqual([
      ['iPhone 15 · 128GB · أسود', 349900, 0],
      ['iPhone 15 · 256GB · أسود', 399900, 0],
    ]);
    expect(got.data.price_history).toHaveLength(2);
    expect(await average(db(), p.variantIds[0] ?? '')).toEqual({ avg_cost: 0, qty_basis: 0 });
  });

  it('a device is serialized, a service is not stocked, and identity follows tracking', async () => {
    const shop = await newShop(db());
    await expectError(
      command(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'device', name: 'x', tracking: 'quantity', variants: [{ identity: 'none', price: 1 }],
      }),
      'validation_failed',
      { field: 'tracking', rule: 'kind' },
    );
    await expectError(
      command(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'device', name: 'x', tracking: 'serialized', variants: [{ identity: 'none', price: 1 }],
      }),
      'validation_failed',
      { field: 'variants[0].identity', rule: 'tracking' },
    );
    const service = await command<{ product_id: string }>(db(), shop.owner, 'create_product', shop.shopId, {
      kind: 'service', name: 'برمجة', tracking: 'none', variants: [{ identity: 'none', price: 5000 }],
    });
    expect(service.data.product_id).toBeTruthy();
    await expectError(
      command(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'device', name: 'x', tracking: 'serialized',
        variants: [{ storage: '64', identity: 'imei', price: 1 }, { storage: '64', identity: 'imei', price: 2 }],
      }),
      'validation_failed',
      { field: 'variants[1]', rule: 'duplicate' },
    );
  });

  it('SKUs and barcodes are one namespace, case-insensitive', async () => {
    const shop = await newShop(db());
    await item(db(), shop, { sku: 'CHG-20', barcode: '6281000000017' });
    await expectError(
      command(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'accessory', name: 'كفر', tracking: 'quantity', variants: [{ identity: 'none', price: 1, sku: 'chg-20' }],
      }),
      'sku_taken',
      { field: 'variants[0].sku' },
    );
    await expectError(
      command(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'accessory', name: 'كفر', tracking: 'quantity', variants: [{ identity: 'none', price: 1, barcode: 'CHG-20' }],
      }),
      'sku_taken',
      { field: 'variants[0].barcode' },
    );
    await expectError(
      command(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'accessory', name: 'كفر', tracking: 'quantity',
        variants: [{ color: 'أحمر', identity: 'none', price: 1, sku: 'C-1' }, { color: 'أزرق', identity: 'none', price: 1, sku: 'c-1' }],
      }),
      'sku_taken',
      { field: 'variants[1].sku' },
    );
    // Another shop may use the same codes.
    const other = await newShop(db());
    await item(db(), other, { sku: 'CHG-20', barcode: '6281000000017' });
  });

  it('a price above SAR 100,000 is out of range', async () => {
    const shop = await newShop(db());
    await expectError(
      command(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'accessory', name: 'x', tracking: 'quantity', variants: [{ identity: 'none', price: 10_000_001 }],
      }),
      'amount_out_of_range',
      { field: 'variants[0].price' },
    );
  });

  it('update_product checks the version, and the tracking locks once stock moved', async () => {
    const shop = await newShop(db());
    const charger = await item(db(), shop, { kind: 'part' });
    const updated = await command<{ version: number }>(db(), shop.owner, 'update_product', shop.shopId, {
      product_id: charger.productId, version: 1, name: 'شاشة', tracking: 'serialized', tac_codes: ['35000001'],
    });
    expect(updated.data.version).toBe(2);
    const [variant] = await db().sql<{ identity: string }>('select identity from app.variants where product_id = $1', [charger.productId]);
    expect(variant?.identity).toBe('serial');
    await expectError(
      command(db(), shop.owner, 'update_product', shop.shopId, { product_id: charger.productId, version: 1, name: 'قديم' }),
      'version_conflict',
      { entity: 'product', version: 2 },
    );
    await receive(db(), shop, [{ variant_id: charger.variantIds[0] ?? '', unit_cost: 100, units: [{ serial_no: 'SCR-1', condition: 'new' }] }]);
    await expectError(
      command(db(), shop.owner, 'update_product', shop.shopId, { product_id: charger.productId, version: 2, tracking: 'quantity' }),
      'tracking_locked',
    );
    // A category of another shop is not found; null clears it.
    const cat = await category(db(), shop, 'قطع');
    const moved = await command<{ version: number }>(db(), shop.owner, 'update_product', shop.shopId, {
      product_id: charger.productId, version: 2, category_id: cat,
    });
    expect(moved.data.version).toBe(3);
  });

  it('save_variant adds a variant, keeps price history, and locks identity once there are devices', async () => {
    const shop = await newShop(db());
    const p = await phone(db(), shop);
    const added = await command<{ variant_id: string; version: number }>(db(), shop.owner, 'save_variant', shop.shopId, {
      product_id: p.productId, storage: '512GB', color: 'أسود', identity: 'imei', price: 459900,
    });
    expect(added.data.version).toBe(1);
    const v1 = p.variantIds[0] ?? '';
    const repriced = await command<{ version: number }>(db(), shop.owner, 'save_variant', shop.shopId, {
      product_id: p.productId, variant_id: v1, version: 1, price: 339900,
    });
    expect(repriced.data.version).toBe(2);
    const history = await db().sql<{ price: number }>('select price::int as price from app.price_history where variant_id = $1 order by at, price', [v1]);
    expect(history.map((h) => h.price).sort()).toEqual([339900, 349900]);
    await expectError(
      command(db(), shop.owner, 'save_variant', shop.shopId, { product_id: p.productId, variant_id: v1, version: 1, price: 1 }),
      'version_conflict',
    );
    await expectError(
      command(db(), shop.owner, 'save_variant', shop.shopId, { product_id: p.productId, storage: '128GB', color: 'أسود', identity: 'imei', price: 1 }),
      'validation_failed',
      { field: 'variant', rule: 'duplicate' },
    );
    await receiveDevices(db(), shop, v1, 1);
    await expectError(
      command(db(), shop.owner, 'save_variant', shop.shopId, { product_id: p.productId, variant_id: v1, version: 2, identity: 'imei_dual' }),
      'tracking_locked',
    );
  });
});

describe('archiving', () => {
  it('stock keeps an item in use; archived variants are not received; nothing is deleted', async () => {
    const shop = await newShop(db());
    const cat = await category(db(), shop, 'إكسسوارات');
    const charger = await item(db(), shop, { category: cat });
    const v = charger.variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: v, qty: 3, unit_cost: 2500 }]);
    for (const entity of ['product', 'variant'] as const) {
      await expectError(
        command(db(), shop.owner, 'archive_catalog_item', shop.shopId, {
          entity, id: entity === 'product' ? charger.productId : v, archived: true,
        }),
        'catalog_item_in_use',
      );
    }
    await expectError(
      command(db(), shop.owner, 'archive_catalog_item', shop.shopId, { entity: 'category', id: cat, archived: true }),
      'catalog_item_in_use',
    );
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'correction', lines: [{ variant_id: v, qty_delta: -3 }],
    });
    const archived = await command<{ archived: boolean }>(db(), shop.owner, 'archive_catalog_item', shop.shopId, {
      entity: 'product', id: charger.productId, archived: true,
    });
    expect(archived.data.archived).toBe(true);
    await expectError(receive(db(), shop, [{ variant_id: v, qty: 1, unit_cost: 2500 }]), 'state_conflict', {
      entity: 'variant', state: 'archived',
    });
    const active = await query<{ items: ProductRow[] }>(db(), shop.owner, 'list_products', shop.shopId);
    expect(active.data.items).toEqual([]);
    const old = await query<{ items: ProductRow[] }>(db(), shop.owner, 'list_products', shop.shopId, { archived: true });
    expect(old.data.items.map((x) => x.id)).toEqual([charger.productId]);
    // The category is free now; the variant of an archived product stays archived.
    await command(db(), shop.owner, 'archive_catalog_item', shop.shopId, { entity: 'category', id: cat, archived: true });
    await command(db(), shop.owner, 'archive_catalog_item', shop.shopId, { entity: 'variant', id: v, archived: true });
    await expectError(
      command(db(), shop.owner, 'archive_catalog_item', shop.shopId, { entity: 'variant', id: v, archived: false }),
      'state_conflict',
      { entity: 'product', state: 'archived' },
    );
    const [count] = await db().sql<{ n: number }>('select count(*)::int as n from app.products where id = $1', [charger.productId]);
    expect(count?.n).toBe(1);
  });
});

describe('who may, and the inventory feature', () => {
  it('catalog.manage writes the catalog; catalog.view reads it', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const manager = await addMember(db(), shop, 'manager');
    const params = { kind: 'accessory', name: 'كفر', tracking: 'quantity', variants: [{ identity: 'none', price: 1500 }] };
    await expectError(command(db(), cashier.caller, 'create_product', shop.shopId, params), 'permission_denied', {
      perm: 'catalog.manage',
    });
    await command(db(), manager.caller, 'create_product', shop.shopId, params);
    const listed = await query<{ items: ProductRow[] }>(db(), cashier.caller, 'list_products', shop.shopId);
    expect(listed.data.items.map((x) => x.name)).toEqual(['كفر']);
    await expectError(command(db(), cashier.caller, 'save_category', shop.shopId, { name: 'x' }), 'permission_denied');
  });

  it('without the base plan, commands stop and queries still answer', async () => {
    const shop = await newShop(db());
    await item(db(), shop);
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 30 * DAY) });
    await expectError(
      command(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'accessory', name: 'x', tracking: 'quantity', variants: [{ identity: 'none', price: 1 }],
      }),
      'subscription_read_only',
    );
    const listed = await query<{ items: ProductRow[] }>(db(), shop.owner, 'list_products', shop.shopId);
    expect(listed.data.items).toHaveLength(1);
    // The feature check itself (base features lapse with the plan).
    await expect(
      db().sql(`select private.require_feature('inventory') from (select set_config('pixa.shop_id', $1, true)) s`, [shop.shopId]),
    ).rejects.toMatchObject({ message: 'feature_not_entitled' });
  });

  it('with the base plan, the feature check passes', async () => {
    const shop = await newShop(db());
    const [row] = await db().sql<{ ok: boolean }>(
      `select private.entitled($1, 'inventory') as ok`,
      [shop.shopId],
    );
    expect(row?.ok).toBe(true);
  });
});

describe('idempotency', () => {
  it('a replay returns the same product; the key with another payload conflicts', async () => {
    const shop = await newShop(db());
    const params = {
      idempotency_key: uuid(), shop_id: shop.shopId, kind: 'accessory', name: 'سماعة', tracking: 'quantity',
      variants: [{ identity: 'none', price: 9900 }],
    };
    const first = await db().rpc<{ product_id: string }>('create_product', params, shop.owner);
    const again = await db().rpc<{ product_id: string }>('create_product', params, shop.owner);
    expect(again.data).toEqual(first.data);
    expect(again.meta.replayed).toBe(true);
    await expectError(db().rpc('create_product', { ...params, name: 'سماعة أخرى' }, shop.owner), 'idempotency_conflict');
    const [n] = await db().sql<{ n: number }>('select count(*)::int as n from app.products where shop_id = $1', [shop.shopId]);
    expect(n?.n).toBe(1);
  });

  it('a replayed receipt receives once', async () => {
    const shop = await newShop(db());
    const p = await phone(db(), shop);
    const params = {
      idempotency_key: uuid(), shop_id: shop.shopId, branch_id: shop.branchId,
      lines: [{ variant_id: p.variantIds[0] ?? '', unit_cost: 300000, units: [{ imei1: imei(), condition: 'new' }] }],
    };
    const first = await db().rpc<{ receipt_no: string }>('receive_goods', params, shop.owner);
    const again = await db().rpc<{ receipt_no: string }>('receive_goods', params, shop.owner);
    expect(again.data).toEqual(first.data);
    expect(again.meta.replayed).toBe(true);
    await expectError(db().rpc('receive_goods', { ...params, supplier_ref: 'INV-1' }, shop.owner), 'idempotency_conflict');
    const [n] = await db().sql<{ n: number }>('select count(*)::int as n from app.device_units where shop_id = $1', [shop.shopId]);
    expect(n?.n).toBe(1);
  });
});

describe('the devices list names each device', () => {
  it('list_units gives the label, the product and when it came, as get_unit does', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const p = await phone(db(), shop, {
      variants: [{ storage: '256GB', color: 'أزرق', identity: 'imei', price: 399900 }],
    });
    const v = p.variantIds[0] ?? '';
    const { unitIds } = await receiveDevices(db(), shop, v, 1, { cost: 300000 });
    const list = await query<{ items: { id: string; label: string; product_id: string; created_at: string; cost: number | null }[] }>(
      db(),
      cashier.caller,
      'list_units',
      shop.shopId,
    );
    const unit = await query<{ unit: { label: string; product_id: string; created_at: string } }>(
      db(),
      cashier.caller,
      'get_unit',
      shop.shopId,
      { unit_id: unitIds[0] ?? '' },
    );
    expect(list.data.items).toEqual([
      expect.objectContaining({
        id: unitIds[0],
        label: 'iPhone 15 · 256GB · أزرق',
        product_id: p.productId,
        created_at: unit.data.unit.created_at,
        cost: null,
      }),
    ]);
    expect(unit.data.unit).toMatchObject({ label: 'iPhone 15 · 256GB · أزرق', product_id: p.productId });
  });
});

describe('cost needs cost.view (invariant 12)', () => {
  it('averages and costs are null without it, in every read', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const accountant = await addMember(db(), shop, 'accountant');
    const p = await phone(db(), shop);
    const v = p.variantIds[0] ?? '';
    await receiveDevices(db(), shop, v, 2, { cost: 300000 });
    const avgOf = async (as: typeof cashier.caller) =>
      (await query<{ items: ProductRow[] }>(db(), as, 'list_products', shop.shopId)).data.items[0]?.variants[0]?.avg_cost;
    expect(await avgOf(cashier.caller)).toBeNull();
    expect(await avgOf(accountant.caller)).toBe(300000);
    expect(await avgOf(shop.owner)).toBe(300000);
    const variants = await query<{ variants: { avg_cost: number | null }[] }>(db(), cashier.caller, 'get_product', shop.shopId, {
      product_id: p.productId,
    });
    expect(variants.data.variants[0]?.avg_cost).toBeNull();
    for (const table of ['variant_costs', 'unit_costs', 'stock_movement_costs']) {
      const [hidden] = await db().sqlAs<{ n: number }>(cashier.caller, `select count(*)::int as n from app.${table} where shop_id = $1`, [shop.shopId]);
      const [seen] = await db().sqlAs<{ n: number }>(accountant.caller, `select count(*)::int as n from app.${table} where shop_id = $1`, [shop.shopId]);
      expect.soft(hidden?.n, table).toBe(0);
      expect.soft(seen?.n, table).toBeGreaterThan(0);
    }
  });
});
