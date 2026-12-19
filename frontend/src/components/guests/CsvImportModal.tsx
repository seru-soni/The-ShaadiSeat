import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import {
  analyzeGuestCsv,
  SAMPLE_GUEST_CSV_TEMPLATE,
  type ParsedCsvGuestRow,
} from '../../services/csvUtils';
import type { EventGuest, Household } from '../../types/domain';
import { Modal } from '../ui/Modal';

interface CsvImportModalProps {
  isOpen: boolean;
  existingGuests: EventGuest[];
  households: Household[];
  onClose: () => void;
  onImport: (rows: ParsedCsvGuestRow[], skipDuplicates: boolean) => Promise<{
    ok: boolean;
    error?: string;
    data?: { importedCount: number; skippedCount: number };
  }> | {
    ok: boolean;
    error?: string;
    data?: { importedCount: number; skippedCount: number };
  };
}

export const CsvImportModal: React.FC<CsvImportModalProps> = (props) => {
  if (!props.isOpen) return null;
  return <CsvImportInner {...props} />;
};

const CsvImportInner: React.FC<CsvImportModalProps> = ({
  existingGuests,
  households,
  onClose,
  onImport,
}) => {
  const [csvText, setCsvText] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const householdMap = useMemo(
    () => new Map(households.map((h) => [h.id, h.name])),
    [households],
  );

  const previewRows = useMemo(
    () => (csvText.trim() ? analyzeGuestCsv(csvText, existingGuests, householdMap) : []),
    [csvText, existingGuests, householdMap],
  );

  const summary = useMemo(() => {
    const ready = previewRows.filter((r) => r.status === 'ready').length;
    const dup = previewRows.filter(
      (r) => r.status === 'duplicate_existing' || r.status === 'duplicate_in_file',
    ).length;
    const invalid = previewRows.filter((r) => r.status === 'invalid').length;
    return { ready, dup, invalid };
  }, [previewRows]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setError(null);
      }
    };
    reader.readAsText(file);
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([SAMPLE_GUEST_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'shaadiseat-guest-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmImport = async () => {
    if (importing) return;
    if (previewRows.length === 0) {
      setError('Upload a CSV file or paste guest rows first.');
      return;
    }
    setError(null);
    setImporting(true);
    try {
      const res = await onImport(previewRows, skipDuplicates);
      if (!res.ok) {
        setError(res.error ?? 'Import failed.');
        return;
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      isOpen
      title="Import Guests via CSV"
      subtitle="Preview rows and review duplicate detection before creating individual guest records."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={importing}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleConfirmImport}
            disabled={importing || previewRows.length === 0 || (skipDuplicates ? summary.ready === 0 : summary.ready + summary.dup === 0)}
          >
            <Upload size={13} aria-hidden="true" />
            {importing ? 'Importing…' : `Import ${skipDuplicates ? summary.ready : summary.ready + summary.dup} Guests`}
          </button>
        </>
      }
    >
      <div className="panel-stack" style={{ gap: 'var(--space-3)' }}>
        {error && (
          <div className="feedback-banner feedback-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
            <FileSpreadsheet size={13} aria-hidden="true" />
            Choose CSV File
            <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="sr-only" />
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setCsvText(SAMPLE_GUEST_CSV_TEMPLATE);
              setError(null);
            }}
          >
            Load Sample CSV
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleDownloadTemplate}>
            <Download size={13} aria-hidden="true" />
            Template
          </button>
        </div>

        <div className="field">
          <label htmlFor="csv-paste" className="field-label">Or paste CSV rows</label>
          <textarea
            id="csv-paste"
            className="textarea"
            style={{ minHeight: 84, fontFamily: 'monospace', fontSize: '0.72rem' }}
            placeholder="Full Name,Household,Relationship,Category,Email,Phone,..."
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
        </div>

        {previewRows.length > 0 && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <span className="badge badge-success">{summary.ready} Ready</span>
                <span className="badge badge-warning">{summary.dup} Duplicate</span>
                <span className="badge badge-error">{summary.invalid} Invalid</span>
              </div>
              <label className="check-chip" style={{ paddingBlock: '0.28rem' }}>
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                />
                <span>Skip duplicate rows</span>
              </label>
            </div>

            <div className="table-scroll" style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Guest</th>
                    <th>Household</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row) => (
                    <tr key={row.rowNumber}>
                      <td>{row.rowNumber}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{row.fullName || '—'}</div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                          {row.email || row.phone || row.category}
                        </div>
                      </td>
                      <td>{row.householdName}</td>
                      <td>
                        <span
                          className={`badge badge-${
                            row.status === 'ready'
                              ? 'success'
                              : row.status === 'invalid'
                                ? 'error'
                                : 'warning'
                          }`}
                        >
                          {row.status === 'ready'
                            ? 'Ready'
                            : row.status === 'duplicate_existing'
                              ? 'Exists'
                              : row.status === 'duplicate_in_file'
                                ? 'Duplicate'
                                : 'Invalid'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
