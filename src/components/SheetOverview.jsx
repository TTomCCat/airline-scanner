// What is in the Google Sheet right now, one flight tab at a time, without leaving the app.
import { useEffect, useState } from 'react';
import { RefreshCw, Table } from 'lucide-react';
import { canReadSilently, readSheet } from '../lib/googleSheets.js';
import { useT } from '../lib/i18n.js';

/** `version` changes after an upload, so the table is read again. */
export default function SheetOverview({ version }) {
  const { t } = useT();
  const [data, setData] = useState(undefined); // undefined: not read yet, null: no sheet
  const [picked, setPicked] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      setData(await readSheet());
    } catch (e) {
      setError(t('errorMsg', { msg: e.message }));
    } finally {
      setLoading(false);
    }
  }

  // Read by itself only while the sign-in is still valid; otherwise wait for a tap (Google needs one for its popup)
  useEffect(() => {
    if (canReadSilently()) load();
  }, [version]);

  const tabs = data?.tabs || [];
  const tab = tabs.find((x) => x.title === picked) || tabs[tabs.length - 1];

  return (
    <div className="card overview">
      <div className="overview-head">
        <h2>{t('gViewTitle')}</h2>
        <button className="small-btn" onClick={load} disabled={loading}>
          {loading ? <span className="spinner" aria-hidden="true" /> : data === undefined ? <Table size={16} aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}{' '}
          {loading ? t('loading') : data === undefined ? t('gView') : t('gRefresh')}
        </button>
      </div>
      {error && <p className="error-text small">{error}</p>}
      {data !== undefined && !tab && <p className="muted small">{t('gViewEmpty')}</p>}
      {tab && (
        <>
          <label className="small muted">
            {t('gFlight')}
            <select value={tab.title} onChange={(e) => setPicked(e.target.value)}>
              {tabs.map((x) => (
                <option key={x.title} value={x.title}>
                  {x.title} ({t('nTickets', { n: x.tickets.length })})
                </option>
              ))}
            </select>
          </label>
          <div className="overview-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('gSeat')}</th>
                  <th>{t('gName')}</th>
                  <th>{t('gTime')}</th>
                </tr>
              </thead>
              <tbody>
                {tab.tickets.map((tk) => (
                  <tr key={tk.id}>
                    <td className="code-font">{tk.seat || '—'}</td>
                    <td>
                      {tk.name || '—'}
                      {tk.note && <div className="muted">{tk.note}</div>}
                    </td>
                    <td className="muted">{tk.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
