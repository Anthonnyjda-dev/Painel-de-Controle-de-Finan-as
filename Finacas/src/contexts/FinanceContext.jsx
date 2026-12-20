import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { financeApi } from '../utils/financeApi';

const FinanceContext = createContext();
const legacyKey = 'my_finances_transactions';

function bankEntry({ id, type, amount, date }) {
  return { id: String(id), type, amountCents: Math.round(Number(amount) * 100), date };
}

export function FinanceProvider({ profileId, storeDescriptions, children }) {
  const draft = useRef(null);
  const [entries, setEntries] = useState([]);
  const [status, setStatus] = useState('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [profileBackup] = useLocalStorage(`${legacyKey}_${profileId}`, null);
  const [legacyEntries] = useLocalStorage(legacyKey, []);
  const [localData, setLocalData] = useLocalStorage(
    `my_finances_descriptions_${profileId}`,
    { descriptions: {}, imported: false },
  );
  const previousEntries = [...(profileBackup?.transactions ?? []), ...(
    profileBackup?.legacyImported || !Array.isArray(legacyEntries) ? [] : legacyEntries
  )];
  const canImportLegacy = !storeDescriptions && !localData.imported && previousEntries.length > 0;

  useEffect(() => {
    const controller = new AbortController();
    financeApi('transactions', 'GET', undefined, controller.signal).then((rows) => {
      setEntries(rows);
      setStatus('ready');
    }).catch(() => {
      if (!controller.signal.aborted) setStatus('error');
    });
    return () => controller.abort();
  }, [loadAttempt]);

  function retryLoad() {
    setStatus('loading');
    setLoadAttempt((attempt) => attempt + 1);
  }

  function rememberDescriptions(items, imported) {
    return setLocalData((previous) => ({
      descriptions: {
        ...Object.fromEntries(items.map(({ id, description }) => [id, description])),
        ...previous.descriptions,
      },
      imported: imported || previous.imported,
    }));
  }

  async function importLegacy() {
    if (!canImportLegacy || !rememberDescriptions(previousEntries, false)) return false;
    const byId = new Map();
    for (const entry of previousEntries) {
      const row = bankEntry(entry);
      if (!byId.has(row.id)) byId.set(row.id, row);
    }
    try {
      await financeApi('transactions', 'POST', { entries: [...byId.values()] });
      const rows = await financeApi('transactions');
      setEntries(rows);
      return rememberDescriptions([], true);
    } catch {
      return false;
    }
  }

  async function addTransaction(transaction) {
    const fingerprint = JSON.stringify(transaction);
    if (draft.current?.fingerprint !== fingerprint) {
      draft.current = { fingerprint, entry: { ...transaction, id: crypto.randomUUID() } };
    }
    const { entry } = draft.current;
    if (!storeDescriptions && !rememberDescriptions([entry], false)) return false;
    const row = bankEntry(entry);
    if (storeDescriptions) row.description = entry.description;
    try {
      await financeApi('transactions', 'POST', { entries: [row] });
      draft.current = null;
      setEntries((previous) => [row, ...previous]);
      return true;
    } catch {
      return false;
    }
  }

  async function deleteTransaction(id) {
    try {
      await financeApi(`transactions?id=${encodeURIComponent(id)}`, 'DELETE');
      setEntries((previous) => previous.filter((entry) => entry.id !== id));
      return true;
    } catch {
      return false;
    }
  }

  const transactions = entries.map(({ amountCents, description, ...entry }) => ({
    ...entry,
    amount: Number(amountCents) / 100,
    description: (storeDescriptions ? description : localData.descriptions[entry.id]) ?? (entry.type === 'income' ? 'Recebimento' : 'Gasto'),
  }));
  const income = transactions.filter(({ type }) => type === 'income').reduce((total, { amount }) => total + amount, 0);
  const expense = transactions.filter(({ type }) => type === 'expense').reduce((total, { amount }) => total + amount, 0);

  return (
    <FinanceContext.Provider value={{
      transactions, addTransaction, deleteTransaction, canImportLegacy, importLegacy,
      income, expense, totalBalance: income - expense, status, retryLoad,
    }}>
      {children}
    </FinanceContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFinance() {
  const context = useContext(FinanceContext);
  if (!context) throw new Error('useFinance deve ser usado dentro de um FinanceProvider');
  return context;
}
