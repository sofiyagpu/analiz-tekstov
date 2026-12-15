import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.jsx';
import Login from './pages/Login.jsx';
import Drive from './pages/Drive.jsx';
import DocPage from './pages/DocPage.jsx';
import './styles.css';

function Gate({ children }) {
  const { user, ready } = useAuth();
  if (!ready) return <div className="splash"><span className="logo-mark lg" /></div>;
  return user ? children : <Login />;
}

createRoot(document.getElementById('root')).render(
  <AuthProvider>
    <BrowserRouter>
      <Gate>
        <Routes>
          <Route path="/" element={<Drive />} />
          <Route path="/d/:id" element={<DocPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Gate>
    </BrowserRouter>
  </AuthProvider>,
);
