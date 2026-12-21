// Disabled for now, not linked in the UI
import { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  UploadCloud,
  Download,
  CheckCircle2,
  AlertTriangle,
  Users,
  UserPlus,
} from 'lucide-react';
import api, { API_URL, getErrorMessage } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { formatMoney } from '../../utils/format';

export default function ExcelImportPage() {
  const toast = useToast();
  const inputRef = useRef(null);
  const [mode, setMode] = useState('players'); // 'players' | 'teams'
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [autoApprove, setAutoApprove] = useState(true);
  const [preview, setPreview] = useState(null);
  const [importSummary, setImportSummary] = useState(null);

  const reset = () => {
    setPreview(null);
    setImportSummary(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleFile = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File exceeds 5 MB limit');
      return;
    }
    setUploading(true);
    setImportSummary(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await api.post(`/excel/${mode}/preview`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setPreview(data);
      toast.info(
        `Parsed ${data.summary.total} row(s): ${data.summary.valid} valid, ${data.summary.invalid} with errors.`
      );
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    handleFile(file);
  };

  const handleImportValid = async () => {
    if (!preview?.validRows?.length) return;
    if (
      !window.confirm(
        `Import ${preview.validRows.length} valid ${mode}? ${preview.errorRows.length} error row(s) will be skipped.`
      )
    ) {
      return;
    }
    setImporting(true);
    try {
      const { data } = await api.post(`/excel/${mode}/import`, {
        rows: preview.validRows,
        autoApprove,
      });
      setImportSummary({
        imported: data.imported,
        skipped: preview.errorRows.length + data.skipped,
        message: data.message,
      });
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadErrors = async () => {
    if (!preview?.errorRows?.length) return;
    try {
      const res = await api.post(
        '/excel/players/errors-export',
        { errorRows: preview.errorRows },
        { responseType: 'blob' }
      );
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${mode}-import-errors.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Excel Import & Export</h1>
            <p className="text-sm text-slate-500">
              Bulk upload with server-side validation, preview table & error reports
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={`${API_URL}/excel/export/players`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> Players
          </a>
          <a
            href={`${API_URL}/excel/export/squads`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> Team Squads
          </a>
          <a
            href={`${API_URL}/excel/export/results`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" /> Auction Results
          </a>
        </div>
      </div>

      {/* Mode Switch */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => {
            setMode('players');
            reset();
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition ${
            mode === 'players'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <UserPlus className="w-4 h-4" /> Import Players
        </button>
        <button
          onClick={() => {
            setMode('teams');
            reset();
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition ${
            mode === 'teams'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Users className="w-4 h-4" /> Import Teams
        </button>
      </div>

      {/* Upload Box */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-slate-900 capitalize">
              Upload {mode} Excel / CSV File
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {mode === 'players'
                ? 'Required columns: Name, Role, Age, Area, Phone, Category, BasePrice, PhotoURL'
                : 'Required columns: Name, ShortName, OwnerName, OwnerEmail, OwnerPassword, TotalPurse, Color, LogoURL'}
            </p>
          </div>
          <a
            href={`${API_URL}/excel/${mode}/template`}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold"
          >
            <Download className="w-4 h-4" /> Download Template (.xlsx)
          </a>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition ${
            dragActive
              ? 'border-amber-500 bg-amber-50'
              : 'border-slate-300 hover:border-amber-400 bg-slate-50/70'
          }`}
        >
          <UploadCloud className="w-10 h-10 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800">
            {uploading
              ? 'Parsing and validating on server...'
              : 'Drag & drop your .xlsx or .csv file here, or click to browse'}
          </p>
          <p className="text-xs text-slate-500 mt-1">Maximum file size: 5 MB</p>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.csv,.xls"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </div>

        {mode === 'players' && (
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={autoApprove}
              onChange={(e) => setAutoApprove(e.target.checked)}
              className="w-4 h-4 rounded accent-amber-500"
            />
            Automatically mark imported players as <strong>approved</strong> (ready for auction)
          </label>
        )}
      </div>

      {/* Import Success Banner */}
      {importSummary && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" />
            <div>
              <p className="font-bold text-emerald-900">Import Completed!</p>
              <p className="text-sm text-emerald-800">
                <strong>{importSummary.imported}</strong> imported,{' '}
                <strong>{importSummary.skipped}</strong> skipped.
              </p>
            </div>
          </div>
          <button
            onClick={reset}
            className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
          >
            Upload Another File
          </button>
        </div>
      )}

      {/* Preview Table */}
      {preview && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-slate-900">
                Preview: {preview.fileName}
              </h3>
              <div className="flex flex-wrap gap-3 mt-1 text-xs font-semibold">
                <span className="text-slate-600">Total: {preview.summary.total}</span>
                <span className="text-emerald-700">Valid: {preview.summary.valid}</span>
                <span className="text-rose-700">Errors: {preview.summary.invalid}</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {preview.errorRows.length > 0 && mode === 'players' && (
                <button
                  onClick={handleDownloadErrors}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-xs font-bold"
                >
                  <Download className="w-4 h-4" /> Download Error Rows (.xlsx)
                </button>
              )}
              <button
                onClick={handleImportValid}
                disabled={importing || preview.validRows.length === 0 || Boolean(importSummary)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {importing
                  ? 'Importing...'
                  : `Import Valid Rows Only (${preview.validRows.length})`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase sticky top-0 z-10">
                <tr>
                  <th className="px-3 py-2.5 text-left">Row</th>
                  <th className="px-3 py-2.5 text-left">Status</th>
                  <th className="px-3 py-2.5 text-left">Name</th>
                  {mode === 'players' ? (
                    <>
                      <th className="px-3 py-2.5 text-left">Role</th>
                      <th className="px-3 py-2.5 text-left">Age</th>
                      <th className="px-3 py-2.5 text-left">Area</th>
                      <th className="px-3 py-2.5 text-left">Phone</th>
                      <th className="px-3 py-2.5 text-left">Cat</th>
                      <th className="px-3 py-2.5 text-right">Base Price</th>
                    </>
                  ) : (
                    <>
                      <th className="px-3 py-2.5 text-left">Code</th>
                      <th className="px-3 py-2.5 text-left">Owner</th>
                      <th className="px-3 py-2.5 text-left">Email</th>
                      <th className="px-3 py-2.5 text-right">Purse</th>
                    </>
                  )}
                  <th className="px-3 py-2.5 text-left">Validation Errors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.allRows.map((row) => (
                  <tr
                    key={row.rowNumber}
                    className={row.isValid ? 'bg-white' : 'bg-rose-50/70'}
                  >
                    <td className="px-3 py-2.5 font-mono text-slate-500">#{row.rowNumber}</td>
                    <td className="px-3 py-2.5">
                      {row.isValid ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                          <CheckCircle2 className="w-3 h-3" /> Valid
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-semibold">
                          <AlertTriangle className="w-3 h-3" /> Error
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      {row.name || <em className="text-rose-500">(empty)</em>}
                    </td>
                    {mode === 'players' ? (
                      <>
                        <td className="px-3 py-2.5">{row.role}</td>
                        <td className="px-3 py-2.5">{row.age}</td>
                        <td className="px-3 py-2.5">{row.area}</td>
                        <td className="px-3 py-2.5 font-mono">{row.phone}</td>
                        <td className="px-3 py-2.5 font-bold">{row.category}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {typeof row.basePrice === 'number'
                            ? formatMoney(row.basePrice)
                            : row.basePrice}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-3 py-2.5 font-bold">{row.shortName}</td>
                        <td className="px-3 py-2.5">{row.ownerName}</td>
                        <td className="px-3 py-2.5">{row.ownerEmail}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {typeof row.totalPurse === 'number'
                            ? formatMoney(row.totalPurse)
                            : row.totalPurse}
                        </td>
                      </>
                    )}
                    <td className="px-3 py-2.5 text-rose-700 font-medium">
                      {row.errors.join(' • ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
