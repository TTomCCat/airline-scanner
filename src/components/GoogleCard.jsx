// Google account + Sheets actions, always visible on the Saved tab (not tucked in a menu).
import { useEffect, useState } from 'react';
import { CloudUpload, ExternalLink, LogIn, LogOut } from 'lucide-react';
import { connect, isConfigured, loadGis, signOut, useGoogleAccount } from '../lib/googleSheets.js';
import { useT } from '../lib/i18n.js';

/**
 * `onUpload` is left out when there is nothing to upload (empty list).
 * `children` are extra actions that don't need Google (Excel export); they show either way.
 */
export default function GoogleCard({ onToast, onUpload, uploading, busy, uploadLabel, primary = true, children }) {
  const { t } = useT();
  const account = useGoogleAccount();
  const [signingIn, setSigningIn] = useState(false);
  const configured = isConfigured();

  // Load Google Sign-In early so the popup opens directly from the button tap
  useEffect(() => {
    if (configured) loadGis().catch(() => {});
  }, [configured]);

  async function doSignIn() {
    setSigningIn(true);
    try {
      const email = await connect();
      onToast({ text: t('gSignedIn', { email }), kind: 'ok' });
    } catch (e) {
      onToast({ text: t('errorMsg', { msg: e.message }), kind: 'err' });
    } finally {
      setSigningIn(false);
    }
  }

  function doSignOut() {
    if (!confirm(t('gConfirmSignOut', { email: account.email }))) return;
    signOut();
    onToast({ text: t('gSignedOut'), kind: 'ok' });
  }

  if (!configured) return children ? <div className="card google"><div className="google-actions">{children}</div></div> : null;

  const main = primary ? 'primary' : '';
  return (
    <div className="card google">
      <div className="google-head">
        <div className="google-who">
          <h2>Google Sheets</h2>
          <p className="muted small">{account.signedIn ? account.email : t('gIntro')}</p>
        </div>
        {account.signedIn && (
          <button className="small-btn" onClick={doSignOut} disabled={busy}>
            <LogOut size={16} aria-hidden="true" /> {t('gSignOut')}
          </button>
        )}
      </div>

      <div className="google-actions">
        {!account.signedIn && (
          <button className={`wide ${main}`} onClick={doSignIn} disabled={signingIn}>
            {signingIn ? <span className="spinner" aria-hidden="true" /> : <LogIn size={18} aria-hidden="true" />} {t('gSignIn')}
          </button>
        )}
        {account.signedIn && onUpload && (
          <button className={`wide ${main}`} onClick={onUpload} disabled={busy}>
            {uploading ? <span className="spinner" aria-hidden="true" /> : <CloudUpload size={18} aria-hidden="true" />}{' '}
            {uploading ? t('gUploading') : uploadLabel}
          </button>
        )}
        {account.sheetUrl && (
          <a className="button" href={account.sheetUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={16} aria-hidden="true" /> {t('gOpenSheet')}
          </a>
        )}
        {children}
      </div>
      {account.signedIn && !account.sheetUrl && <p className="muted small google-hint">{t('gNoSheetYet')}</p>}
    </div>
  );
}
