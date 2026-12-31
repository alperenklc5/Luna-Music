import React, { useState, useCallback } from 'react'
import { Globe, Download, CheckCircle, AlertCircle, X, ExternalLink, Loader } from 'lucide-react'
import type { CookieImportResult } from '@shared/types'
import './CookieImportModal.css'

interface CookieImportModalProps {
  isOpen: boolean
  onClose: () => void
}

type Phase = 'idle' | 'importing' | 'done' | 'error'

const CookieImportModal: React.FC<CookieImportModalProps> = ({ isOpen, onClose }) => {
  const [phase, setPhase] = useState<Phase>('idle')
  const [result, setResult] = useState<CookieImportResult | null>(null)

  const handleImport = useCallback(async () => {
    setPhase('importing')
    setResult(null)

    try {
      const res = await window.lunaAPI.auth.importCookies()
      setResult(res)
      setPhase(res.success ? 'done' : 'error')
    } catch (err) {
      setResult({
        success: false,
        imported: 0,
        skipped: 0,
        message: err instanceof Error ? err.message : 'Unknown error',
      })
      setPhase('error')
    }
  }, [])

  const handleClose = useCallback(() => {
    setPhase('idle')
    setResult(null)
    onClose()
  }, [onClose])

  const handleOpenGoogle = useCallback(() => {
    window.lunaAPI.auth.openLogin()
  }, [])

  if (!isOpen) return null

  return (
    <div className="cim-backdrop" onClick={(e) => e.target === e.currentTarget && handleClose()}>
      <div className="cim-card" role="dialog" aria-modal="true" aria-label="Sign in to YouTube Music">

        {/* Header */}
        <div className="cim-header">
          <div className="cim-header-icon">
            <Globe size={22} strokeWidth={1.5} />
          </div>
          <div className="cim-header-text">
            <h2 className="cim-title">Sign in to YouTube Music</h2>
            <p className="cim-subtitle">Import your Google account cookies from Chrome</p>
          </div>
          <button className="cim-close" onClick={handleClose} aria-label="Close">
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        {/* Body */}
        <div className="cim-body">
          {phase !== 'done' && (
            <div className="cim-steps">
              <div className={`cim-step ${phase === 'idle' ? 'cim-step--active' : 'cim-step--done'}`}>
                <span className="cim-step-num">1</span>
                <div className="cim-step-content">
                  <p className="cim-step-title">Sign in to Google Chrome</p>
                  <p className="cim-step-desc">
                    Make sure you're signed into your Google account in Chrome.
                    Already signed in? Skip to step 2.
                  </p>
                  <button className="cim-open-btn" onClick={handleOpenGoogle}>
                    <ExternalLink size={14} strokeWidth={2} />
                    Open accounts.google.com
                  </button>
                </div>
              </div>

              <div className={`cim-step ${phase !== 'idle' ? 'cim-step--active' : ''}`}>
                <span className="cim-step-num">2</span>
                <div className="cim-step-content">
                  <p className="cim-step-title">Import cookies into Luna</p>
                  <p className="cim-step-desc">
                    Once signed in to Chrome, click the button below. Luna will
                    read your YouTube Music cookies and authenticate automatically.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Success */}
          {phase === 'done' && result && (
            <div className="cim-result cim-result--success">
              <CheckCircle size={40} strokeWidth={1.5} className="cim-result-icon" />
              <p className="cim-result-title">Signed in successfully!</p>
              <p className="cim-result-detail">{result.imported} cookies imported from Chrome.</p>
              <p className="cim-result-sub">YouTube Music is reloading with your account…</p>
            </div>
          )}

          {/* Error */}
          {phase === 'error' && result && (
            <div className="cim-result cim-result--error">
              <AlertCircle size={40} strokeWidth={1.5} className="cim-result-icon" />
              <p className="cim-result-title">Import failed</p>
              <p className="cim-result-detail">{result.message}</p>
              {result.skipped > 0 && (
                <p className="cim-result-sub">{result.skipped} cookies were skipped.</p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="cim-footer">
          {phase === 'idle' && (
            <>
              <button className="cim-btn cim-btn--ghost" onClick={handleClose}>
                Cancel
              </button>
              <button className="cim-btn cim-btn--primary" onClick={handleImport}>
                <Download size={15} strokeWidth={2} />
                Import Cookies
              </button>
            </>
          )}

          {phase === 'importing' && (
            <button className="cim-btn cim-btn--primary" disabled>
              <Loader size={15} strokeWidth={2} className="cim-spinner" />
              Importing…
            </button>
          )}

          {phase === 'done' && (
            <button className="cim-btn cim-btn--primary" onClick={handleClose}>
              <CheckCircle size={15} strokeWidth={2} />
              Done
            </button>
          )}

          {phase === 'error' && (
            <>
              <button className="cim-btn cim-btn--ghost" onClick={handleClose}>
                Cancel
              </button>
              <button className="cim-btn cim-btn--primary" onClick={handleImport}>
                <Download size={15} strokeWidth={2} />
                Try Again
              </button>
            </>
          )}
        </div>

      </div>
    </div>
  )
}

export default CookieImportModal
