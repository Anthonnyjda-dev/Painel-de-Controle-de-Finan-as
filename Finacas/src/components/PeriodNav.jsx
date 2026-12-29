const periods = [
  ['daily', 'Diário', 'M5 5h14v16H5z M8 3v4m8-4v4M5 10h14M10 15h4'],
  ['weekly', 'Semanal', 'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18M7 14v2m5-2v2m5-2v2'],
  ['monthly', 'Mensal', 'M3 20h18M6 16v-5m6 5V4m6 12V8'],
];

export function PeriodNav({ view, select }) {
  return <nav className="period-switch" aria-label="Período do resumo">
    {periods.map(([key, title, path]) => (
      <button key={key} type="button" aria-pressed={view === key} onClick={() => {
        select(key);
        window.scrollTo(0, 0);
      }}>
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
        {title}
      </button>
    ))}
  </nav>;
}
