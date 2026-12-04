import { useState } from 'react';
import GoogleCard from './GoogleCard.jsx';
import SheetOverview from './SheetOverview.jsx';
import { uploadToSheets, useGoogleAccount } from '../lib/googleSheets.js';
import { groupByFlight } from '../lib/groups.js';
import { useT } from '../lib/i18n.js';

/** Uploads every saved ticket (one spreadsheet tab per flight). */
export default function SheetsTab({ tickets, onToast }) {
  const { t } = useT();
  const [uploading, setUploading] = useState(false);
  const [version, setVersion] = useState(0); // bumps after an upload
  const account = useGoogleAccount();

  async function upload() {
    setUploading(true);
    try {
      const { added, updated } = await uploadToSheets(groupByFlight(tickets));
      onToast({ text: t('gUploaded', { added, updated }), kind: 'ok' });
      setVersion((v) => v + 1);
    } catch (e) {
      onToast({ text: t('errorMsg', { msg: e.message }), kind: 'err' });
    } finally {
      setUploading(false);
    }
  }

  return (
    <section>
      <GoogleCard onToast={onToast} onUpload={tickets.length ? upload : undefined} uploading={uploading} />
      {/* keyed by account, so another account never sees the previous one's rows */}
      {account.signedIn && <SheetOverview key={account.email} version={version} />}
    </section>
  );
}
