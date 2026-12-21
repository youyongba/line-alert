import { lazy } from 'react';
import ChartPage from './ChartPage.jsx';

const AlertsPage = lazy(() => import('./AlertsPage.jsx'));
const HistoryPage = lazy(() => import('./HistoryPage.jsx'));
const WebhooksPage = lazy(() => import('./WebhooksPage.jsx'));
const BillingPage = lazy(() => import('./BillingPage.jsx'));

/**
 * Central page registry. The default chart workspace loads eagerly for fast
 * first paint, while secondary pages split into independent lazy chunks.
 */
export const PAGE_REGISTRY = {
  chart: ChartPage,
  alerts: AlertsPage,
  history: HistoryPage,
  webhooks: WebhooksPage,
  billing: BillingPage,
};

export function getPageComponent(tab) {
  return PAGE_REGISTRY[tab] ?? ChartPage;
}
