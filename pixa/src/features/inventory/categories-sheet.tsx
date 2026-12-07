import { Archive, Pencil, Plus, RotateCcw } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PixaError, useRpcMutation } from '@/backend';
import {
  Button,
  buttonClasses,
  Field,
  IconButton,
  Input,
  Select,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@/design';
import { errorText, useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { descendantsOf, PATH_SEPARATOR, type CategoryNode } from './catalog';
import { detailsInWords, useInventoryErrorText } from './errors';
import type { Category } from './types';
import { useCategories, type Categories } from './use-categories';

export interface CategoriesSheetProps {
  /** A new number each time the sheet opens: its forms start empty. */
  session: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** How far a category sits in, by its depth: three steps, then no further. */
const indents = ['ps-0', 'ps-4', 'ps-8', 'ps-12'] as const;

/**
 * The categories' sheet: the tree, a new category under any other, a
 * category renamed or moved (save_category refuses a loop), archived and
 * brought back (archive_catalog_item refuses one with products or
 * categories under it).
 */
export function CategoriesSheet({ session, open, onOpenChange }: CategoriesSheetProps) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t('inventory.categories.title')}</SheetTitle>
          <SheetDescription>{t('inventory.categories.description')}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <CategoriesManager key={session} />
        </SheetBody>
        <SheetFooter>
          <SheetClose className={buttonClasses()}>{t('actions.close.label')}</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function CategoriesManager() {
  const { t, language } = useI18n();
  const toast = useToast();
  const categories = useCategories();
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const archive = useRpcMutation('archive_catalog_item');

  const setArchived = (category: Category, archived: boolean) => {
    setPending(category.id);
    archive.mutate(
      { entity: 'category', id: category.id, archived },
      {
        onSuccess: () => {
          const done = archived ? 'inventory.categories.archive.done' : 'inventory.categories.restore.done';
          toast.success(t(done, { name: category.name }));
        },
        onError: (error) => {
          const pixa = PixaError.from(error);
          const text = errorText(pixa.key, detailsInWords(pixa.details, t), language);
          toast.error(text.message, text.hint ?? '');
        },
        onSettled: () => setPending(null),
      },
    );
  };

  return (
    <Tabs defaultValue="current">
      <TabsList aria-label={t('inventory.categories.show')}>
        <TabsTrigger value="current">{t('inventory.categories.current')}</TabsTrigger>
        <TabsTrigger value="archived">{t('inventory.categories.archived')}</TabsTrigger>
      </TabsList>
      <TabsContent value="current" className="flex flex-col gap-4">
        {editing === null ? <CategoryForm categories={categories} /> : null}
        {categories.tree.length === 0 ? (
          <p className="text-15 text-ink-2">{t('inventory.categories.empty')}</p>
        ) : (
          <ul className="flex flex-col">
            {categories.tree.map((node) =>
              editing === node.id ? (
                <li key={node.id} className="py-2">
                  <CategoryForm categories={categories} category={node} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <li
                  key={node.id}
                  className={cn('flex min-h-11 items-center gap-1 border-b border-line', indents[Math.min(node.depth, indents.length - 1)])}
                >
                  <span dir="auto" className="min-w-0 flex-1 truncate text-15 text-ink">
                    {node.name}
                  </span>
                  <IconButton
                    variant="quiet"
                    label={t('inventory.categories.edit', { name: node.name })}
                    icon={<Pencil />}
                    onClick={() => setEditing(node.id)}
                  />
                  <IconButton
                    variant="quiet"
                    label={t('inventory.categories.archive.label', { name: node.name })}
                    icon={<Archive />}
                    loading={pending === node.id}
                    onClick={() => setArchived(node, true)}
                  />
                </li>
              ),
            )}
          </ul>
        )}
      </TabsContent>
      <TabsContent value="archived">
        {categories.archived.length === 0 ? (
          <p className="text-15 text-ink-2">{t('inventory.categories.emptyArchived')}</p>
        ) : (
          <ul className="flex flex-col">
            {categories.archived.map((category) => (
              <li key={category.id} className="flex min-h-11 items-center gap-1 border-b border-line">
                <span dir="auto" className="min-w-0 flex-1 truncate text-15 text-ink-2">
                  {categories.path(category.id) ?? category.name}
                </span>
                <IconButton
                  variant="quiet"
                  label={t('inventory.categories.restore.label', { name: category.name })}
                  icon={<RotateCcw />}
                  loading={pending === category.id}
                  onClick={() => setArchived(category, false)}
                />
              </li>
            ))}
          </ul>
        )}
      </TabsContent>
    </Tabs>
  );
}

/** A new category, or one renamed or moved. A category is never moved under itself or what is under it. */
function CategoryForm({ categories, category, onDone }: { categories: Categories; category?: CategoryNode; onDone?: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState(category?.name ?? '');
  const [parent, setParent] = useState(category?.parent_id ?? '');
  const [sent, setSent] = useState(false);
  const save = useRpcMutation<{ category_id: string }>('save_category');
  const nameField = (field: string) =>
    field === 'name' ? t('inventory.categories.name') : field === 'parent_id' ? t('inventory.categories.parent') : undefined;
  const serverError = useInventoryErrorText(save.error, nameField);
  const excluded = category ? descendantsOf(category.id, categories.tree) : new Set<string>();
  const missing = name.trim() === '';

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSent(true);
    if (missing) return;
    const saved = name.trim();
    save.mutate(
      { ...(category ? { category_id: category.id } : {}), name: saved, parent_id: parent || null },
      {
        onSuccess: () => {
          if (category) {
            toast.success(t('inventory.categories.save.done'));
            onDone?.();
          } else {
            toast.success(t('inventory.categories.add.done', { name: saved }));
            setName('');
            setSent(false);
            save.reset();
          }
        },
      },
    );
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3 rounded-18 border border-line p-4">
      <Field
        label={category ? t('inventory.categories.name') : t('inventory.categories.new')}
        required
        error={(sent && missing ? t('inventory.categories.nameRequired') : null) ?? serverError?.message}
      >
        <Input value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" dir="auto" maxLength={100} />
      </Field>
      <Field label={t('inventory.categories.parent')}>
        <Select value={parent} onChange={(event) => setParent(event.target.value)}>
          <option value="">{t('inventory.categories.topLevel')}</option>
          {categories.tree
            .filter((node) => !excluded.has(node.id))
            .map((node) => (
              <option key={node.id} value={node.id}>
                {node.path.join(PATH_SEPARATOR)}
              </option>
            ))}
        </Select>
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon={category ? undefined : <Plus />} loading={save.isPending}>
          {category ? t('inventory.categories.save.label') : t('inventory.categories.add.label')}
        </Button>
        {category ? <Button onClick={onDone}>{t('actions.cancel.label')}</Button> : null}
      </div>
    </form>
  );
}
