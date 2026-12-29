import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { Overview } from '@/pages/Overview';
import { DecisionCenter } from '@/pages/DecisionCenter';
import { Products } from '@/pages/Products';
import { ProductDetails } from '@/pages/ProductDetails';
import { CustomerInsights } from '@/pages/CustomerInsights';
import { SalesProfitability } from '@/pages/SalesProfitability';
import { DataManagement } from '@/pages/DataManagement';
import { SettingsPage } from '@/pages/Settings';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<Overview />} />
          <Route path="/decisions" element={<DecisionCenter />} />
          <Route path="/products" element={<Products />} />
          <Route path="/products/:id" element={<ProductDetails />} />
          <Route path="/customer-insights" element={<CustomerInsights />} />
          <Route path="/sales-profitability" element={<SalesProfitability />} />
          <Route path="/data" element={<DataManagement />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
