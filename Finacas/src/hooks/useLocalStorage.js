import { useRef, useState } from 'react';

export function useLocalStorage(key, initialValue) {
  const [storedValue, setStoredValue] = useState(() => {
    try {
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.error('Erro ao ler o localStorage:', error);
      return initialValue;
    }
  });
  const latestValue = useRef(storedValue);

  function persist(update) {
    const nextValue = update(latestValue.current);
    try {
      window.localStorage.setItem(key, JSON.stringify(nextValue));
    } catch (error) {
      console.error('Erro ao salvar no localStorage:', error);
      return false;
    }

    latestValue.current = nextValue;
    setStoredValue(nextValue);
    return true;
  }

  return [storedValue, persist];
}
