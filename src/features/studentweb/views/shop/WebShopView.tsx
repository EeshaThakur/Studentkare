import React, { useEffect, useMemo, useState } from 'react';
import { QUIET, useSlow } from '@/design-system/feedback/useSlow';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { Icon } from '@/design-system/icons';
import { Rise, useOnline } from '@/design-system';
import { M2ProductCard, M2Responsive, ServiceRail } from '@/design-system/m2';
import type { ServiceTile } from '@/design-system/m2';
import { useSearchParams } from '@/core/navigation';
import { useApiResource } from '@/hooks/api/useApiResource';
import { discountPercent, money } from '@/data/types/workflowTypes';
import type { LiveCatalogItem } from '@/data/types/workflowTypes';
import { LabBookingOverlay } from '@/features/labBooking/views/LabBookingOverlay';
import { rememberListing } from '@/features/phoneKit/listingCache';
import type { ShopFilter } from '@/features/m2store/data/storeArt';
import { navigate } from '@/lib/utils/workflowRouting';
import { maxQuantity, sortItems } from '../../data/studentWebData';
import type { SortOrder } from '../../data/studentWebData';
import { EmptyPanel, ErrorPanel, LoadingRows, OfflinePanel } from '../parts';
import { ShopSearch, cannotAdd, itemArt, kindLabel, useAddToCart } from './shopShared';
import { CartBar, CartRail, showCartRail } from './ShopCartRail';
import { GenericsTable, WebShopFront } from './WebShopFront';
import { QUERY_CATEGORY_MAP, SHOP_KINDS, ShopFilterPanel, ShopHelpRail, asShopKind, getCategoryLabel } from './WebSearchResultsView';
import type { ShopKind } from './WebSearchResultsView';
import { WebProductView } from './WebProductView';

/** Listings per page: fills three and four columns. */
const PAGE_SIZE = 12;
/** Cards rise in one after another up to this many steps, then together. */
const RISE_STEPS = 6;
/** A grid cell's card grows to the row's height, so the cards in a row line up. */
const CELL = { flexGrow: 1 } as const;

/**
 * One catalogue listing: the shared Mobile 2.0 product card (M2Medicines'
 * "Below MRP"), with the web's extra lines: the maker, availability, a note
 * that the art is a drawing, and what kind of listing it is. Its one action is
 * Add (products) or Book a slot (labs, consults, vaccines).
 */
function ShopCard({
  item,
  quantity,
  onOpen,
  onAdd,
  onSetQuantity,
}: {
  item: LiveCatalogItem;
  quantity: number;
  onOpen: () => void;
  onAdd: () => void;
  onSetQuantity: (qty: number) => void;
}) {
  const t = useT();
  const off = discountPercent(item.mrpPaise, item.pricePaise);
  const availability = item.kind === 'product'
    ? (item.stock > 0 ? t('shopweb.card.available', { count: item.stock }) : t('shop.outOfStock'))
    : item.kind === 'vaccine' ? t('shopweb.card.eligibility') : t('shopweb.card.providerBooking');

  const inCart = quantity > 0;
  const max = maxQuantity(item);

  let action: React.ComponentProps<typeof M2ProductCard>['action'];
  let stepper: React.ComponentProps<typeof M2ProductCard>['stepper'];

  if (item.kind === 'product') {
    if (inCart) {
      stepper = {
        quantity,
        onIncrease: onAdd,
        onDecrease: () => onSetQuantity(quantity - 1),
        decreaseLabel: t('cart.decrease', { name: item.name }),
        increaseLabel: t('cart.increase', { name: item.name }),
        countLabel: t('cart.inCart', { count: quantity }),
        max,
        disabled: quantity >= max,
      };
    } else {
      action = {
        label: t('shopweb.card.add'),
        spoken: `${t('shopweb.card.add')}, ${item.name}`,
        onPress: onAdd,
        disabled: cannotAdd(item),
        tone: 'outline',
      };
    }
  } else if (item.kind === 'lab') {
    action = {
      label: t('shopweb.card.bookSlot'),
      spoken: `${t('shopweb.card.bookSlot')}, ${item.name}`,
      onPress: onAdd,
      tone: 'positive',
    };
  } else {
    // consultation or vaccine
    if (inCart) {
      stepper = {
        quantity,
        onIncrease: () => {},
        onDecrease: () => onSetQuantity(0),
        decreaseLabel: t('cart.decrease', { name: item.name }),
        increaseLabel: t('cart.increase', { name: item.name }),
        countLabel: t('cart.inCart', { count: quantity }),
        max: 1,
        disabled: true,
      };
    } else {
      action = {
        label: t('shopweb.card.bookSlot'),
        spoken: `${t('shopweb.card.bookSlot')}, ${item.name}`,
        onPress: onAdd,
        tone: 'positive',
      };
    }
  }

  return (
    <M2ProductCard
      testID={`m2w-card-${item.id}`}
      art={itemArt(item)}
      artNote={t('shopweb.card.illustration')}
      off={off > 0 ? t('m2.med.off', { percent: off }) : undefined}
      eyebrow={item.brand}
      name={item.name}
      pack={item.pack}
      notes={[
        ...(item.requiresPrescription ? [{ text: t('shopweb.card.rxRequired'), tone: 'attention' as const }] : []),
        { text: availability, tone: item.kind === 'product' ? 'meta' as const : 'positive' as const },
      ]}
      price={money(item.pricePaise)}
      mrp={off > 0 ? money(item.mrpPaise) : undefined}
      footnote={item.requiresPrescription ? t('m2.med.rxNeeded') : t(kindLabel(item.kind))}
      onOpen={onOpen}
      label={`${item.name}, ${item.pack}, ${money(item.pricePaise)}`}
      action={action}
      stepper={stepper}
    />
  );
}

interface Filters {
  q: string;
  kind: ShopKind;
  kinds: ShopKind[];
  category: string;
  categories: string[];
}
type FilterPatch = Partial<{
  q: string;
  kind: ShopKind | string;
  kinds: ShopKind[];
  category: string;
  categories: string[];
  product?: string | null;
}>;

/**
 * /shop above phone width, in the Mobile 2.0 language (canvas 3b WebShop,
 * WebSearchResults and WebProduct, merged with M2Medicines and M2Product;
 * plan docs/plans/m2-web-shop-2026-10-21.md). One page for the signed-in
 * student (inside the student web shell) and for a visitor (inside the public
 * site's header and footer): the catalogue, its search (`?q=`), filters
 * (`?kind=`, `?category=`) and a listing (`?product=`), with the cart beside it.
 *
 * Everything is the published catalogue (`GET /catalog`, commerce plane):
 * nothing is ordered or chosen using health records, and no placement is for
 * sale (Rule L). Prices are the catalogue's.
 */
export function WebShopView({ signedIn = true }: { signedIn?: boolean }) {
  const [params, setParams] = useSearchParams();
  const rawQ = params.get('q') ?? '';
  const rawKind = params.get('kind') ?? '';
  const rawCategory = params.get('category') ?? '';

  const kinds: ShopKind[] = rawKind
    ? (rawKind.split(',').map((k) => k.trim()).filter((k) => (SHOP_KINDS as readonly string[]).includes(k) && k !== 'all') as ShopKind[])
    : [];
  const singleKind: ShopKind = kinds.length === 1 ? kinds[0] : (kinds.length === 0 ? asShopKind(params.get('kind')) : 'all');

  let categories: string[] = rawCategory
    ? rawCategory.split(',').map((c) => c.trim()).filter((c) => c && c !== 'all')
    : [];

  const qLower = rawQ.trim().toLowerCase();
  const mappedCategory = QUERY_CATEGORY_MAP[qLower];
  if (mappedCategory && !categories.includes(mappedCategory)) {
    categories = [mappedCategory, ...categories];
  }

  const category = categories.length > 0 ? categories.join(',') : 'all';

  const filters: Filters = {
    q: rawQ,
    kind: singleKind,
    kinds,
    category,
    categories,
  };
  const productId = params.get('product');
  const [labItem, setLabItem] = useState<LiveCatalogItem | null>(null);
  // A lab test is booked as a lab order (slot, address, pay), never a cart line; signing in comes first.
  const bookLab = (item: LiveCatalogItem) => { if (signedIn) setLabItem(item); else navigate('login', 'shop'); };

  const update = (patch: FilterPatch) => {
    const next = new URLSearchParams(params);
    const set = (key: string, value: string | null | undefined, empty: string) => {
      if (value === undefined) return;
      if (value === null || value === empty) next.delete(key); else next.set(key, value);
    };

    if (patch.kinds !== undefined) {
      if (patch.kinds.length === 0) {
        next.delete('kind');
      } else {
        next.set('kind', patch.kinds.join(','));
      }
    } else if (patch.kind !== undefined) {
      set('kind', patch.kind, 'all');
    }

    if (patch.categories !== undefined) {
      if (patch.categories.length === 0) {
        next.delete('category');
      } else {
        next.set('category', patch.categories.join(','));
      }
    } else if (patch.category !== undefined) {
      set('category', patch.category, 'all');
    }

    set('q', patch.q, '');
    set('product', patch.product, '');
    if (patch.product === undefined) next.delete('product');
    setParams(next);
  };
  const open = (item: LiveCatalogItem) => { rememberListing(item); update({ product: item.id }); };

  return (
    <>
      {productId ? (
        <WebProductView key={productId} itemId={productId} signedIn={signedIn} onBack={() => update({ product: null })} onOpen={(id) => update({ product: id })} onBookLab={bookLab} />
      ) : (
        <ShopBrowse signedIn={signedIn} filters={filters} onFilter={update} onOpen={open} onBookLab={bookLab} />
      )}
      {labItem ? <LabBookingOverlay itemId={labItem.id} onClose={() => setLabItem(null)} /> : null}
    </>
  );
}

const countPath = (filters: Filters, kind: ShopKind) => `/catalog?limit=1&offset=0${query(filters, kind)}`;
function query(filters: Filters, targetKind?: ShopKind): string {
  const parts: string[] = [];
  const isMappedCategoryQuery = filters.q && Boolean(QUERY_CATEGORY_MAP[filters.q.trim().toLowerCase()]);

  if (filters.q && (!isMappedCategoryQuery || filters.categories.length <= 1)) {
    parts.push(`query=${encodeURIComponent(filters.q)}`);
  }

  if (targetKind && targetKind !== 'all') {
    parts.push(`kind=${targetKind}`);
  } else if (!targetKind) {
    if (filters.kinds && filters.kinds.length > 0) {
      parts.push(`kind=${encodeURIComponent(filters.kinds.join(','))}`);
    } else if (filters.kind && filters.kind !== 'all') {
      parts.push(`kind=${encodeURIComponent(filters.kind)}`);
    }
  }

  if (filters.categories && filters.categories.length > 0) {
    if (!filters.q || filters.categories.length > 1 || !isMappedCategoryQuery) {
      parts.push(`category=${encodeURIComponent(filters.categories.join(','))}`);
    }
  } else if (filters.category && filters.category !== 'all') {
    parts.push(`category=${encodeURIComponent(filters.category)}`);
  }

  return parts.length > 0 ? `&${parts.join('&')}` : '';
}

function ShopBrowse({ signedIn, filters, onFilter, onOpen, onBookLab }: {
  signedIn: boolean; filters: Filters; onFilter: (patch: FilterPatch) => void; onOpen: (item: LiveCatalogItem) => void; onBookLab: (item: LiveCatalogItem) => void;
}) {
  const t = useT();
  const online = useOnline();
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<SortOrder>('name');
  const filterKey = `${filters.q}|${filters.kinds.join(',')}|${filters.kind}|${filters.categories.join(',')}|${filters.category}`;
  useEffect(() => { setPage(0); }, [filterKey]);
  const results = useApiResource<{ items: LiveCatalogItem[]; total: number }>(`/catalog?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}${query(filters)}`);
  const all = useApiResource<{ total: number }>(countPath(filters, 'all'));
  const products = useApiResource<{ total: number }>(countPath(filters, 'product'));
  const labs = useApiResource<{ total: number }>(countPath(filters, 'lab'));
  const consults = useApiResource<{ total: number }>(countPath(filters, 'consultation'));
  const vaccines = useApiResource<{ total: number }>(countPath(filters, 'vaccine'));
  const counts = { all: all.data?.total, product: products.data?.total, lab: labs.data?.total, consultation: consults.data?.total, vaccine: vaccines.data?.total };
  const items = useMemo(() => sortItems(results.data?.items ?? [], sort), [results.data, sort]);
  const total = results.data?.total ?? 0;
  const { add, getQuantity, setQuantity, toast } = useAddToCart(onBookLab, signedIn ? undefined : showCartRail);
  const filtered = filters.kinds.length > 0 || filters.kind !== 'all' || filters.categories.length > 0 || filters.category !== 'all';
  const front = !filters.q && !filtered && page === 0;

  const handleToggleKind = (k: ShopKind) => {
    if (k === 'all') {
      onFilter({ kinds: [], kind: 'all' });
      return;
    }
    const currentKinds = filters.kinds.length > 0 ? filters.kinds : (filters.kind !== 'all' ? [filters.kind] : []);
    const exists = currentKinds.includes(k);
    const nextKinds = exists ? currentKinds.filter((item) => item !== k) : [...currentKinds, k];
    onFilter({
      kinds: nextKinds,
      kind: nextKinds.length === 1 ? nextKinds[0] : (nextKinds.length === 0 ? 'all' : undefined),
    });
  };

  const handleToggleCategory = (cat: string) => {
    if (cat === 'all') {
      const patch: FilterPatch = { categories: [], category: 'all' };
      if (filters.q && QUERY_CATEGORY_MAP[filters.q.trim().toLowerCase()]) {
        patch.q = '';
      }
      onFilter(patch);
      return;
    }

    const currentCats = filters.categories;
    const exists = currentCats.includes(cat);
    let nextCats: string[];
    let nextQ: string | undefined = undefined;

    if (exists) {
      nextCats = currentCats.filter((item) => item !== cat);
      if (filters.q && QUERY_CATEGORY_MAP[filters.q.trim().toLowerCase()] === cat) {
        nextQ = '';
      }
    } else {
      nextCats = [...currentCats, cat];
      if (filters.q && QUERY_CATEGORY_MAP[filters.q.trim().toLowerCase()]) {
        nextQ = '';
      }
    }

    onFilter({
      categories: nextCats,
      category: nextCats.length > 0 ? nextCats.join(',') : 'all',
      ...(nextQ !== undefined ? { q: nextQ } : {}),
    });
  };

  const handleClearAll = () => {
    onFilter({
      q: '',
      kind: 'all',
      kinds: [],
      category: 'all',
      categories: [],
    });
  };

  const handleRemoveQuery = () => {
    const patch: FilterPatch = { q: '' };
    const mapped = QUERY_CATEGORY_MAP[filters.q.trim().toLowerCase()];
    if (mapped) {
      const nextCats = filters.categories.filter((c) => c !== mapped);
      patch.categories = nextCats;
      patch.category = nextCats.length > 0 ? nextCats.join(',') : 'all';
    }
    onFilter(patch);
  };

  const applyFilter = (filter: ShopFilter | { kind: 'product' | 'lab' }) => {
    if ('kind' in filter) {
      onFilter({ kind: filter.kind, kinds: [filter.kind], category: 'all', categories: [], q: '' });
    } else if ('category' in filter) {
      onFilter({ kind: 'product', kinds: ['product'], category: filter.category, categories: [filter.category], q: '' });
    } else {
      onFilter({ q: filter.query, kind: 'all', kinds: [], category: 'all', categories: [] });
    }
  };

  const rail: ServiceTile[] = [
    ...SHOP_KINDS.map((id): ServiceTile => ({
      key: id,
      label: t(({ all: 'm2w.rail.all', product: 'm2.svc.medicines', lab: 'm2.svc.labs', consultation: 'm2.svc.consults', vaccine: 'm2.svc.vaccines' } as const)[id]),
      icon: ({ all: 'star', product: 'pill-3', lab: 'lab', consultation: 'stetho', vaccine: 'syringe' } as const)[id],
      hue: ({ all: 'indigo', product: 'teal', lab: 'violet', consultation: 'blue', vaccine: 'amber' } as const)[id],
      onPress: () => onFilter({ kind: id, kinds: id === 'all' ? [] : [id], category: 'all', categories: [] }),
    })),
    { key: 'rx', label: t('m2w.rail.rx'), icon: 'doc-upload', hue: 'green', onPress: () => navigate('prescriptions') },
  ];

  let heading: string;
  if (filters.q && !filters.categories.includes(QUERY_CATEGORY_MAP[filters.q.trim().toLowerCase()] ?? '')) {
    heading = t('sw.search.heading', { query: filters.q });
  } else if (filters.categories.length === 1) {
    heading = getCategoryLabel(filters.categories[0], t);
  } else if (filters.categories.length > 1) {
    heading = t('sw.search.filtersLabel');
  } else if (filters.kinds.length === 1) {
    heading = t(`shopweb.catalog.heading.${filters.kinds[0]}` as MessageKey);
  } else {
    heading = filters.kind === 'all' ? t('shopweb.catalog.heading.shopAll') : t(`shopweb.catalog.heading.${filters.kind}` as MessageKey);
  }
  // The rows below already show a loading placeholder (and say so to a screen reader); the words wait for a slow load.
  const slow = useSlow(results.loading);
  const countLine = results.data ? (filters.q ? t('sw.search.count', { count: total }) : t('shopweb.catalog.countShop', { count: total })) : results.loading && !slow ? QUIET : t('shopweb.catalog.loading');

  const hasActiveFilters = Boolean(
    filters.q ||
    filters.kinds.length > 0 ||
    (filters.kind && filters.kind !== 'all') ||
    filters.categories.length > 0 ||
    (filters.category && filters.category !== 'all')
  );

  let body: React.ReactNode = null;
  if (!online && (results.error || results.loading)) body = <OfflinePanel onRetry={results.reload} />;
  else if (results.loading) body = <LoadingRows label={t('shopweb.catalog.loading')} rows={4} />;
  else if (results.error) body = <ErrorPanel title={t('shopweb.catalog.errorTitle')} body={t('sw.shop.errorBody')} onRetry={results.reload} />;
  else if (results.data && !items.length) {
    body = filters.q ? (
      <EmptyPanel title={t('sw.search.emptyTitle', { query: filters.q })} body={t('sw.search.emptyBody')} action={{ label: t('sw.search.askAyush'), onPress: () => navigate('ayush') }} secondary={{ label: t('sw.search.clear'), onPress: () => onFilter({ q: '' }) }} />
    ) : (
      <EmptyPanel
        title={filtered ? t('shopweb.empty.filteredTitle') : t('shopweb.empty.title')}
        body={filtered ? t('shopweb.empty.filteredBody') : t('shopweb.empty.body')}
        action={filtered ? { label: t('shopweb.filter.clear'), onPress: () => onFilter({ kind: 'all', category: 'all' }) } : undefined}
      />
    );
  } else if (items.length) {
    body = (
      <ul className="sk-m2w-grid" aria-label={t('m2w.catalogue')}>
        {items.map((item, index) => (
          <li key={item.id}>
            <Rise index={Math.min(index, RISE_STEPS)} style={CELL}>
              <ShopCard
                item={item}
                quantity={getQuantity(item)}
                onOpen={() => onOpen(item)}
                onAdd={() => add(item)}
                onSetQuantity={(q) => setQuantity(item, q)}
              />
            </Rise>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="sk-sw-page sk-m2w" data-testid="m2w-shop">
      {/* Signed in, the shell's top bar has the one search box (founder decision, 23 Oct 2026); a visitor's shop keeps its own. */}
      {signedIn ? null : (
        <Rise>
          <div className="sk-m2w-top">
            <ShopSearch initial={filters.q} onSearch={(next) => onFilter({ q: next })} />
          </div>
        </Rise>
      )}
      <Rise index={1}>
        <M2Responsive>
          <ServiceRail label={t('m2w.railLabel')} tiles={rail} current={filters.kind} testID="m2w-rail" />
        </M2Responsive>
      </Rise>

      {front ? <div className="sk-m2w-cq"><WebShopFront signedIn={signedIn} onFilter={applyFilter} /></div> : null}

      <div className="sk-m2w-cq">
      <div className="sk-m2w-browse">
        <ShopFilterPanel
          kind={filters.kind}
          kinds={filters.kinds}
          category={filters.category}
          categories={filters.categories}
          sort={sort}
          counts={counts}
          onKind={(kind) => onFilter({ kind, kinds: kind === 'all' ? [] : [kind] })}
          onToggleKind={handleToggleKind}
          onCategory={(category) => onFilter({ category, categories: category === 'all' ? [] : [category] })}
          onToggleCategory={handleToggleCategory}
          onClearAll={handleClearAll}
          onSort={setSort}
        />
        <section className="sk-m2w-results" aria-labelledby="sk-m2w-results-title">
          <div className="sk-m2w-results__head">
            <div>
              {front ? <h2 id="sk-m2w-results-title" className="sk-m2w-h2">{heading}</h2> : <h1 id="sk-m2w-results-title" className="sk-m2w-h1">{heading}</h1>}
              <p className="sk-m2w-meta">{countLine}</p>
            </div>
            {hasActiveFilters ? (
              <div className="sk-m2w-active-filters" role="region" aria-label={t('sw.search.filtersLabel')}>
                <div className="sk-m2w-active-chips">
                  {filters.q && !filters.categories.includes(QUERY_CATEGORY_MAP[filters.q.trim().toLowerCase()] ?? '') ? (
                    <span className="sk-m2w-filter-tag">
                      <span>{`“${filters.q}”`}</span>
                      <button
                        type="button"
                        className="sk-m2w-filter-tag__remove"
                        aria-label={`${t('shopweb.filter.clear')} ${filters.q}`}
                        onClick={handleRemoveQuery}
                      >
                        <Icon name="x" size={12} />
                      </button>
                    </span>
                  ) : null}

                  {filters.kinds.map((k) => (
                    <span key={k} className="sk-m2w-filter-tag">
                      <span>{t(`shopweb.tabs.${k}` as MessageKey)}</span>
                      <button
                        type="button"
                        className="sk-m2w-filter-tag__remove"
                        aria-label={`${t('shopweb.filter.clear')} ${t(`shopweb.tabs.${k}` as MessageKey)}`}
                        onClick={() => handleToggleKind(k)}
                      >
                        <Icon name="x" size={12} />
                      </button>
                    </span>
                  ))}

                  {filters.categories.map((c) => (
                    <span key={c} className="sk-m2w-filter-tag">
                      <span>{getCategoryLabel(c, t)}</span>
                      <button
                        type="button"
                        className="sk-m2w-filter-tag__remove"
                        aria-label={`${t('shopweb.filter.clear')} ${getCategoryLabel(c, t)}`}
                        onClick={() => handleToggleCategory(c)}
                      >
                        <Icon name="x" size={12} />
                      </button>
                    </span>
                  ))}

                  <button
                    type="button"
                    className="sk-m2w-filter-tag__clear"
                    onClick={handleClearAll}
                  >
                    {t('shopweb.filter.clear')}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          {body}
          {total > PAGE_SIZE ? (
            <div className="sk-m2w-pager">
              <button type="button" className="sk-m2w-btn sk-m2w-btn--ghost" disabled={page === 0} onClick={() => setPage((value) => value - 1)}><Icon name="arrow-left" size={16} />{t('sw.page.previous')}</button>
              <span>{t('sw.page.of', { page: page + 1, pages: Math.ceil(total / PAGE_SIZE) })}</span>
              <button type="button" className="sk-m2w-btn sk-m2w-btn--ghost" disabled={(page + 1) * PAGE_SIZE >= total} onClick={() => setPage((value) => value + 1)}>{t('sw.page.next')}<Icon name="arrow-right" size={16} /></button>
            </div>
          ) : null}
          <p className="sk-m2w-fine">{t('shopweb.shopNote')}</p>
        </section>
        <div className="sk-m2w-side">
          <CartRail signedIn={signedIn} />
          <ShopHelpRail />
        </div>
      </div>
      </div>

      {front ? <GenericsTable /> : null}
      <p className="sk-m2w-firewall"><Icon name="shield-check" size={16} />{t('phone.shop.firewall')}</p>
      <CartBar signedIn={signedIn} />
      {toast}
    </div>
  );
}
