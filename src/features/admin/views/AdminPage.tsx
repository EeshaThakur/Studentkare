import React, { KeyboardEvent, ReactNode, useRef } from 'react';
import { ConsolePageHeader } from '@/design-system';
import { Icon } from '@/design-system/icons';
import { navigate, RoutePath } from '@/lib/utils/workflowRouting';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import '@/features/admin/views/admin-screens.css';
import '@/features/admin/views/admin-legacy.css';

/**
 * Page frame shared by the Super Admin screens (design: 07-super-admin/*). The
 * title block is the design system's console page header (the board's h1), so
 * these pages and every other console board read the same.
 */
export function AdminPage({ eyebrow, title, description, status, children }: { eyebrow?: string; title: string; description?: string; status?: ReactNode; children: ReactNode }) {
  return <div className="sk-ds sk-admin-page">
    <ConsolePageHeader eyebrow={eyebrow} title={title} subtitle={description} actions={status} />
    {children}
  </div>;
}

/** A design KPI. A missing value is shown as unknown, never as 0. */
export interface AdminStat { label: string; value?: string | null; meta?: string }

/** `columns={5}` keeps five tiles on one row on wide screens; narrower screens still wrap. */
export function AdminStats({ stats, label, plain = false, columns = 4 }: { stats: AdminStat[]; label: string; plain?: boolean; columns?: 4 | 5 }) {
  const t = useT();
  return <div className={`sk-admin-tiles${plain ? ' is-plain' : ''}${columns === 5 ? ' is-five' : ''}`} role="group" aria-label={label}>
    {stats.map(stat => {
      const known = stat.value !== undefined && stat.value !== null;
      return <article key={stat.label} className={`sk-admin-tile${known ? '' : ' is-unreported'}`}>
        <h3 className="sk-admin-eyebrow">{stat.label}</h3>
        <strong>{known ? stat.value : '—'}</strong>
        <p>{known ? stat.meta ?? '' : t('admin.stat.unreported')}</p>
      </article>;
    })}
  </div>;
}

/** A small header pill for a real, current state (e.g. open safety events). */
export function AdminStatus({ tone, children }: { tone: 'danger' | 'attention' | 'positive' | 'neutral'; children: ReactNode }) {
  return <span className={`sk-admin-status is-${tone}`}><span aria-hidden="true" className="sk-admin-status-dot" />{children}</span>;
}

export function AdminEmpty({ title, description }: { title: string; description: string }) {
  return <div className="sk-admin-empty"><strong>{title}</strong><p>{description}</p></div>;
}

export function AdminLoading({ label }: { label: string }) {
  return <div className="sk-admin-loading" role="status">{label}</div>;
}

export function AdminError({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  const t = useT();
  return <div className="sk-admin-error" role="alert">
    <Icon name="alert-triangle" size={22} />
    <div><strong>{title}</strong><p>{t('admin.error.ourSide')}</p>{message && <p className="sk-admin-fineprint">{message}</p>}</div>
    <button type="button" className="sk-admin-button" onClick={onRetry}><Icon name="refresh" size={15} />{t('common.tryAgain')}</button>
  </div>;
}

/** Wraps an older panel so its `wf-*` markup takes the console's look (admin-legacy.css). */
export function LegacyPanel({ children }: { children: ReactNode }) {
  return <div className="sk-admin-legacy">{children}</div>;
}

/** `label` is a message key, so the tab reads in the current language. */
export interface AdminTab { route: RoutePath; label: MessageKey }

/**
 * Tabs whose selection is the URL, so each tab keeps its own address and the
 * routing system stays the only source of truth. Arrow keys move between tabs.
 */
export function AdminTabs({ label, tabs, current }: { label: string; tabs: AdminTab[]; current: RoutePath }) {
  const t = useT();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const target = (next + tabs.length) % tabs.length;
    refs.current[target]?.focus();
    navigate(tabs[target].route);
  };
  return <div className="sk-admin-tabs" role="tablist" aria-label={label}>
    {tabs.map((tab, index) => {
      const selected = tab.route === current;
      return <button key={tab.route} ref={element => { refs.current[index] = element; }} type="button" role="tab" id={`sk-admin-tab-${tab.route.replace(/\//g, '-')}`} aria-selected={selected} aria-controls="sk-admin-tabpanel" tabIndex={selected ? 0 : -1} onClick={() => navigate(tab.route)} onKeyDown={event => move(event, index)}>{t(tab.label)}</button>;
    })}
  </div>;
}
