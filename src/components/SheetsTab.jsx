import { useState } from 'react';
import GoogleCard from './GoogleCard.jsx';
import { uploadToSheets } from '../lib/googleSheets.js';
import { groupByFlight } from '../lib/groups.js';
import { useT } from '../lib/i18n.js';

/** Uploads every saved ticket (one spreadsheet tab per flight). */
export default function SheetsTab({ tickets, onToast }) {
  const { t } = useT();
  const [uploading, setUploading] = useState(false);

  async function upload() {
    setUploading(true);
    try {
      const { added, updated } = await uploadToSheets(groupByFlight(tickets));
      onToast({ text: t('gUploaded', { added, updated }), kind: 'ok' });
    } catch (e) {
      onToast({ text: t('errorMsg', { msg: e.message }), kind: 'err' });
    } finally {
      setUploading(false);
    }
  }

  return (
    <section>
      <GoogleCard onToast={onToast} onUpload={tickets.length ? upload : undefined} uploading={uploading} />
      <p className="muted small">{t('nTickets', { n: tickets.length })}</p>
    </section>
  );
}
