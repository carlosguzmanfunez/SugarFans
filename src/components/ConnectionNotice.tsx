import React, { useEffect, useState } from 'react';

// Information only. Reconnection must never resubmit a mutation or a payment.
const ConnectionNotice: React.FC = () => {
  const [online, setOnline] = useState(navigator.onLine);
  const [recovered, setRecovered] = useState(false);
  useEffect(() => {
    const lost = () => { setOnline(false); setRecovered(false); };
    const restored = () => { setOnline(true); setRecovered(true); };
    window.addEventListener('offline', lost); window.addEventListener('online', restored);
    return () => { window.removeEventListener('offline', lost); window.removeEventListener('online', restored); };
  }, []);
  if (online && !recovered) return null;
  return <div role="status" data-testid="connection-notice" className="fixed bottom-24 sm:bottom-6 left-4 right-4 sm:left-auto sm:max-w-md z-[100] rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-lg">
    <p>{online ? 'La conexión volvió. Comprueba si tu operación ya se guardó antes de repetirla.' : 'Estás sin conexión. Tu borrador puede conservarse en este navegador. Espera a que vuelva internet antes de enviar.'}</p>
    {online && <button type="button" onClick={() => setRecovered(false)} className="mt-2 font-semibold underline">Entendido</button>}
  </div>;
};
export default ConnectionNotice;
