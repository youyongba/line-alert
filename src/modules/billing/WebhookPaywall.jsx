import { CheckoutPanel } from './CheckoutPanel.jsx';
import { PaymentHistoryTable } from './PaymentHistoryTable.jsx';
import { PlanSelector } from './PlanSelector.jsx';
import { useBillingController } from './useBillingController.js';

export function WebhookPaywall({
  isDemo,
  config,
  activeOrder,
  orders,
  showHistory = true,
  onOrderUpdated,
  onReloadBilling,
  onUnlocked,
  onExitDemoToRegister,
  onNotify,
}) {
  const ctrl = useBillingController({
    config,
    activeOrder,
    onOrderUpdated,
    onReloadBilling,
    onUnlocked,
    onNotify,
  });

  return (
    <div className="space-y-4">
      <PlanSelector
        plans={config?.plans}
        selectedPlanId={ctrl.selectedPlanId}
        disabled={Boolean(activeOrder) || ctrl.creating}
        onSelect={ctrl.setSelectedPlanId}
      />
      <CheckoutPanel
        isDemo={isDemo}
        config={config}
        activeOrder={activeOrder}
        ctrl={ctrl}
        onExitDemoToRegister={onExitDemoToRegister}
      />
      {showHistory && <PaymentHistoryTable orders={orders} />}
    </div>
  );
}
