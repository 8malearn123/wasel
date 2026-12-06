import type { DesignStrings } from '@/design';
import type { Format, Translate } from '@/i18n';

/**
 * The design system's words, from the catalog in the app's language
 * (`design.*`, and «أغلق» and «أعد المحاولة» from `actions`), and its
 * formatters, from useFormat().
 */
export function designStrings(t: Translate, format: Format): DesignStrings {
  const day = (value: string) => format.date(value);
  return {
    currency: t('design.currency'),
    copy: t('design.copy'),
    copied: t('design.copied'),
    copyFailed: t('design.copyFailed'),
    loading: t('design.loading'),
    close: t('actions.close.label'),
    cancel: t('design.goBack'),
    notifications: t('design.notifications'),
    format: {
      day,
      number: (value) => format.number(value),
    },
    table: {
      selectAll: t('design.table.selectAll'),
      selectRow: (row) => t('design.table.selectRow', { row }),
      selected: (count) => t('design.table.selected', { count }),
      clearSelection: t('design.table.clearSelection'),
      rowCount: (shown, total) =>
        shown === total ? t('design.table.results', { count: total }) : t('design.table.shownOfTotal', { shown, total }),
      sort: t('design.table.sort'),
      sortOption: (column, order) => t('design.table.sortOption', { column, order }),
      sortOrder: {
        text: { ascending: t('design.table.sortOrder.text.ascending'), descending: t('design.table.sortOrder.text.descending') },
        number: {
          ascending: t('design.table.sortOrder.number.ascending'),
          descending: t('design.table.sortOrder.number.descending'),
        },
        date: { ascending: t('design.table.sortOrder.date.ascending'), descending: t('design.table.sortOrder.date.descending') },
      },
      noResults: t('design.table.noResults'),
      noResultsFix: t('design.table.noResultsFix'),
      loadingMore: t('design.table.loadingMore'),
      loadMoreFailed: t('design.table.loadMoreFailed'),
      retry: t('actions.retry.label'),
    },
    filters: {
      filters: t('design.filters.title'),
      button: (count) => t('design.filters.button', { count }),
      clearAll: t('design.filters.clearAll'),
      remove: (chip) => t('design.filters.remove', { filter: chip }),
      searchChip: (query) => t('design.filters.search', { query }),
      chip: (filter, values) => t('design.filters.chip', { filter, values: values.join(`${t('design.filters.separator')} `) }),
      showResults: t('design.filters.showResults'),
      active: t('design.filters.active'),
      period: {
        all: t('design.filters.period.all'),
        today: t('design.filters.period.today'),
        yesterday: t('design.filters.period.yesterday'),
        this_week: t('design.filters.period.thisWeek'),
        this_month: t('design.filters.period.thisMonth'),
        custom: t('design.filters.period.custom'),
        from: t('design.filters.period.from'),
        to: t('design.filters.period.to'),
      },
      range: (from, to) => {
        if (from && to) return t('design.filters.period.range', { from: day(from), to: day(to) });
        if (from) return t('design.filters.period.since', { day: day(from) });
        if (to) return t('design.filters.period.until', { day: day(to) });
        return t('design.filters.period.custom');
      },
    },
    stepper: {
      stepOf: (step, total) => t('design.stepper.stepOf', { step, total }),
      done: t('design.stepper.done'),
      current: t('design.stepper.current'),
      upcoming: t('design.stepper.upcoming'),
    },
  };
}
