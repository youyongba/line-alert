import { Suspense } from 'react';
import { AppShell } from '@components/AppShell.jsx';
import { getPageComponent } from '@pages/index.js';
import { RouterProvider, useRouter } from '@router/RouterContext.jsx';
import {
  AuthProvider,
  BillingProvider,
  MarketProvider,
  RealtimeProvider,
  ToastProvider,
  WorkspaceProvider,
} from '@store/index.js';

function PageOutlet() {
  const { activeTab } = useRouter();
  const ActivePage = getPageComponent(activeTab);

  return (
    <Suspense fallback={<div className="flex-1 bg-[#0B0E11]" />}>
      <ActivePage />
    </Suspense>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <RouterProvider>
        <AuthProvider>
          <BillingProvider>
            <RealtimeProvider>
              <MarketProvider>
                <WorkspaceProvider>
                  <AppShell>
                    <PageOutlet />
                  </AppShell>
                </WorkspaceProvider>
              </MarketProvider>
            </RealtimeProvider>
          </BillingProvider>
        </AuthProvider>
      </RouterProvider>
    </ToastProvider>
  );
}
