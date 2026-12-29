import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import { mapUserError } from '../../utils/errorMessages.js';
import {
  CHECKIN_CLOSE_AFTER_MINUTES,
  CHECKIN_OPEN_BEFORE_MINUTES,
  OFFICE_LIST,
  OFFICE_SHIFTS_BY_OFFICE,
  SHIFT_CODE_META,
  buildShiftLabel,
} from '../absen/shiftConfig.js';

const SHIFT_CODES = ['pagi', 'mid', 'sore', 'pagi-sore'];

function normalizeTimeValue(value) {
  if (!value) return '';
  const trimmed = String(value).trim().slice(0, 5);
  return /^\d{2}:\d{2}$/.test(trimmed) ? trimmed : '';
}

function isValidTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || '').trim());
}

function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

function formatOffsetTime(baseTime, deltaMinutes) {
  if (!isValidTime(baseTime)) return '-';
  const raw = toMinutes(baseTime) + deltaMinutes;
  const clamped = Math.max(0, Math.min(23 * 60 + 59, raw));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}.${m}`;
}

function toDisplayTime(hhmm) {
  return isValidTime(hhmm) ? hhmm.replace(':', '.') : '-';
}

export function shouldSyncShiftDraft(isDirty) {
  return !isDirty;
}

export function toShiftDraft(officeId, shiftCode, dbShift = null, localMatch = null) {
  const meta = SHIFT_CODE_META[shiftCode] || {
    code: shiftCode,
    name: shiftCode,
    sortOrder: 99,
    defaultStartTime: '08:00',
    defaultEndTime: '16:00',
  };

  if (dbShift) {
    return {
      existsInDb: true,
      isActive: dbShift.isActive !== false,
      startTime: normalizeTimeValue(dbShift.startTime) || meta.defaultStartTime,
      endTime: normalizeTimeValue(dbShift.endTime) || meta.defaultEndTime,
      weekendEndTime: normalizeTimeValue(dbShift.weekendEndTime),
      checkinOpenTime: normalizeTimeValue(dbShift.checkinOpenTime),
      checkinCloseTime: normalizeTimeValue(dbShift.checkinCloseTime),
      checkoutOpenTime: normalizeTimeValue(dbShift.checkoutOpenTime),
      weekendCheckoutOpenTime: normalizeTimeValue(dbShift.weekendCheckoutOpenTime),
      checkoutCloseTime: normalizeTimeValue(dbShift.checkoutCloseTime),
      sortOrder: Number.isFinite(Number(dbShift.sortOrder))
        ? Number(dbShift.sortOrder)
        : meta.sortOrder,
    };
  }

  if (localMatch) {
    return {
      existsInDb: false,
      isActive: true,
      startTime: normalizeTimeValue(localMatch.startTime) || meta.defaultStartTime,
      endTime: normalizeTimeValue(localMatch.checkoutTime) || meta.defaultEndTime,
      weekendEndTime: normalizeTimeValue(localMatch.weekendCheckoutTime),
      checkinOpenTime: '',
      checkinCloseTime: '',
      checkoutOpenTime: '',
      weekendCheckoutOpenTime: '',
      checkoutCloseTime: '',
      sortOrder: meta.sortOrder,
    };
  }

  return {
    existsInDb: false,
    isActive: false,
    startTime: meta.defaultStartTime,
    endTime: meta.defaultEndTime,
    weekendEndTime: '',
    checkinOpenTime: '',
    checkinCloseTime: '',
    checkoutOpenTime: '',
    weekendCheckoutOpenTime: '',
    checkoutCloseTime: '',
    sortOrder: meta.sortOrder,
  };
}

export function validateShiftConfig(draft) {
  if (!draft) return 'Data shift tidak valid.';

  if (!isValidTime(draft.startTime)) {
    return 'Jam mulai shift wajib diisi (format JJ:MM).';
  }
  if (!isValidTime(draft.endTime)) {
    return 'Jam selesai shift wajib diisi (format JJ:MM).';
  }
  if (toMinutes(draft.endTime) <= toMinutes(draft.startTime)) {
    return 'Jam selesai shift harus lebih besar dari jam mulai.';
  }

  const weekendEnd = normalizeTimeValue(draft.weekendEndTime);
  if (draft.weekendEndTime && !weekendEnd) {
    return 'Format jam selesai Sab–Min tidak valid.';
  }
  if (weekendEnd && toMinutes(weekendEnd) <= toMinutes(draft.startTime)) {
    return 'Jam selesai Sab–Min harus lebih besar dari jam mulai.';
  }

  const checkinOpen = normalizeTimeValue(draft.checkinOpenTime);
  const checkinClose = normalizeTimeValue(draft.checkinCloseTime);
  if (draft.checkinOpenTime && !checkinOpen) {
    return 'Format jam buka check-in tidak valid.';
  }
  if (draft.checkinCloseTime && !checkinClose) {
    return 'Format batas tutup check-in tidak valid.';
  }
  if (checkinOpen && checkinClose && toMinutes(checkinOpen) > toMinutes(checkinClose)) {
    return 'Jam buka check-in tidak boleh melewati batas tutup check-in.';
  }

  const checkoutOpen = normalizeTimeValue(draft.checkoutOpenTime);
  const weekendCheckoutOpen = normalizeTimeValue(draft.weekendCheckoutOpenTime);
  const checkoutClose = normalizeTimeValue(draft.checkoutCloseTime);
  if (draft.checkoutOpenTime && !checkoutOpen) {
    return 'Format jam buka check-out tidak valid.';
  }
  if (draft.weekendCheckoutOpenTime && !weekendCheckoutOpen) {
    return 'Format jam buka check-out Sab–Min tidak valid.';
  }
  if (draft.checkoutCloseTime && !checkoutClose) {
    return 'Format batas tutup check-out tidak valid.';
  }
  if (checkoutOpen && checkoutClose && toMinutes(checkoutOpen) > toMinutes(checkoutClose)) {
    return 'Jam buka check-out tidak boleh melewati batas tutup check-out.';
  }
  if (
    weekendCheckoutOpen &&
    checkoutClose &&
    toMinutes(weekendCheckoutOpen) > toMinutes(checkoutClose)
  ) {
    return 'Jam buka check-out Sab–Min tidak boleh melewati batas tutup check-out.';
  }

  return '';
}

export function buildShiftPayload(officeId, shiftCode, draft) {
  const meta = SHIFT_CODE_META[shiftCode] || { sortOrder: 99 };
  const startTime = normalizeTimeValue(draft.startTime);
  const endTime = normalizeTimeValue(draft.endTime);

  return {
    officeId,
    shiftCode,
    label: buildShiftLabel(shiftCode, startTime, endTime),
    startTime,
    endTime,
    weekendEndTime: normalizeTimeValue(draft.weekendEndTime) || null,
    isActive: draft.isActive !== false,
    checkinOpenTime: normalizeTimeValue(draft.checkinOpenTime) || null,
    checkinCloseTime: normalizeTimeValue(draft.checkinCloseTime) || null,
    checkoutOpenTime: normalizeTimeValue(draft.checkoutOpenTime) || null,
    weekendCheckoutOpenTime: normalizeTimeValue(draft.weekendCheckoutOpenTime) || null,
    checkoutCloseTime: normalizeTimeValue(draft.checkoutCloseTime) || null,
    sortOrder: Number.isFinite(Number(draft.sortOrder))
      ? Number(draft.sortOrder)
      : meta.sortOrder,
  };
}

function areDraftsEqual(a, b) {
  if (!a || !b) return false;
  return (
    Boolean(a.isActive) === Boolean(b.isActive) &&
    a.startTime === b.startTime &&
    a.endTime === b.endTime &&
    a.weekendEndTime === b.weekendEndTime &&
    a.checkinOpenTime === b.checkinOpenTime &&
    a.checkinCloseTime === b.checkinCloseTime &&
    a.checkoutOpenTime === b.checkoutOpenTime &&
    a.weekendCheckoutOpenTime === b.weekendCheckoutOpenTime &&
    a.checkoutCloseTime === b.checkoutCloseTime
  );
}

function ShiftSettingsCard({
  officeId,
  shiftCode,
  draft,
  isDirty,
  isSaving,
  errorMsg,
  savedMsg,
  onFieldChange,
  onResetOptional,
  onSave,
}) {
  const meta = SHIFT_CODE_META[shiftCode] || { name: shiftCode };
  const idPrefix = `shift-${officeId}-${shiftCode}`;
  const isUnused = !draft.existsInDb && !draft.isActive;
  const statusLabel = draft.isActive ? 'Aktif' : isUnused ? 'Belum Dipakai' : 'Tutup';
  const statusClass = draft.isActive
    ? 'shift-status-badge--active'
    : isUnused
      ? 'shift-status-badge--unused'
      : 'shift-status-badge--inactive';

  const hasOptionalOverrides = Boolean(
    draft.checkinOpenTime ||
      draft.checkinCloseTime ||
      draft.checkoutOpenTime ||
      draft.weekendCheckoutOpenTime ||
      draft.checkoutCloseTime
  );

  const defaultCheckinOpen = formatOffsetTime(draft.startTime, -CHECKIN_OPEN_BEFORE_MINUTES);
  const defaultCheckinClose = formatOffsetTime(draft.startTime, CHECKIN_CLOSE_AFTER_MINUTES);
  const defaultCheckoutOpen = toDisplayTime(draft.endTime);
  const defaultWeekendCheckoutOpen = toDisplayTime(draft.weekendEndTime || draft.endTime);

  return (
    <div
      className={`shift-card${draft.isActive ? '' : ' shift-card--inactive'}`}
      data-shift-key={`${officeId}:${shiftCode}`}
    >
      <div className="shift-card-head">
        <div>
          <div className="shift-card-title-row">
            <h3>{meta.name}</h3>
            <span className={`shift-status-badge ${statusClass}`}>{statusLabel}</span>
            {isDirty && <span className="shift-dirty-tag">Belum disimpan</span>}
          </div>
          <p className="shift-card-meta">
            {buildShiftLabel(shiftCode, draft.startTime, draft.endTime)}
            {draft.weekendEndTime
              ? ` · Sab–Min tutup ${toDisplayTime(draft.weekendEndTime)}`
              : ''}
          </p>
        </div>

        <label className="shift-toggle" htmlFor={`${idPrefix}-active`}>
          <input
            id={`${idPrefix}-active`}
            type="checkbox"
            checked={Boolean(draft.isActive)}
            onChange={(e) => onFieldChange('isActive', e.target.checked)}
            disabled={isSaving}
          />
          <span>{draft.isActive ? 'Shift Aktif' : 'Shift Tutup'}</span>
        </label>
      </div>

      <div className="shift-section">
        <span className="shift-section-label">Jam Shift</span>
        <div className="shift-fields-grid shift-fields-grid--3">
          <div className="form-field">
            <label htmlFor={`${idPrefix}-start`}>Jam Mulai</label>
            <input
              id={`${idPrefix}-start`}
              type="time"
              value={draft.startTime}
              onChange={(e) => onFieldChange('startTime', e.target.value)}
              disabled={isSaving}
            />
          </div>

          <div className="form-field">
            <label htmlFor={`${idPrefix}-end`}>Jam Selesai</label>
            <input
              id={`${idPrefix}-end`}
              type="time"
              value={draft.endTime}
              onChange={(e) => onFieldChange('endTime', e.target.value)}
              disabled={isSaving}
            />
          </div>

          <div className="form-field">
            <label htmlFor={`${idPrefix}-weekend-end`}>Selesai Sab–Min (Opsional)</label>
            <input
              id={`${idPrefix}-weekend-end`}
              type="time"
              value={draft.weekendEndTime}
              onChange={(e) => onFieldChange('weekendEndTime', e.target.value)}
              disabled={isSaving}
            />
            <span className="shift-field-hint">
              Kosong = sama dengan jam selesai Sen–Jum
            </span>
          </div>
        </div>
      </div>

      <div className="shift-section">
        <span className="shift-section-label">Jendela Check-in (Opsional)</span>
        <div className="shift-fields-grid shift-fields-grid--2">
          <div className="form-field">
            <label htmlFor={`${idPrefix}-ci-open`}>Buka Check-in</label>
            <input
              id={`${idPrefix}-ci-open`}
              type="time"
              value={draft.checkinOpenTime}
              onChange={(e) => onFieldChange('checkinOpenTime', e.target.value)}
              disabled={isSaving}
            />
            <span className="shift-field-hint">
              Default: {defaultCheckinOpen} (−{CHECKIN_OPEN_BEFORE_MINUTES} mnt)
            </span>
          </div>

          <div className="form-field">
            <label htmlFor={`${idPrefix}-ci-close`}>Batas Tutup Check-in</label>
            <input
              id={`${idPrefix}-ci-close`}
              type="time"
              value={draft.checkinCloseTime}
              onChange={(e) => onFieldChange('checkinCloseTime', e.target.value)}
              disabled={isSaving}
            />
            <span className="shift-field-hint">
              Default: {defaultCheckinClose} (+{CHECKIN_CLOSE_AFTER_MINUTES} mnt)
            </span>
          </div>
        </div>
      </div>

      <div className="shift-section">
        <span className="shift-section-label">Jendela Check-out (Opsional)</span>
        <div
          className={`shift-fields-grid ${
            draft.weekendEndTime ? 'shift-fields-grid--3' : 'shift-fields-grid--2'
          }`}
        >
          <div className="form-field">
            <label htmlFor={`${idPrefix}-co-open`}>Buka Check-out</label>
            <input
              id={`${idPrefix}-co-open`}
              type="time"
              value={draft.checkoutOpenTime}
              onChange={(e) => onFieldChange('checkoutOpenTime', e.target.value)}
              disabled={isSaving}
            />
            <span className="shift-field-hint">
              Default: {defaultCheckoutOpen} (jam selesai shift)
            </span>
          </div>

          {draft.weekendEndTime && (
            <div className="form-field">
              <label htmlFor={`${idPrefix}-co-wk-open`}>Buka Check-out Sab–Min</label>
              <input
                id={`${idPrefix}-co-wk-open`}
                type="time"
                value={draft.weekendCheckoutOpenTime}
                onChange={(e) => onFieldChange('weekendCheckoutOpenTime', e.target.value)}
                disabled={isSaving}
              />
              <span className="shift-field-hint">
                Default: {defaultWeekendCheckoutOpen}
              </span>
            </div>
          )}

          <div className="form-field">
            <label htmlFor={`${idPrefix}-co-close`}>Batas Tutup Check-out</label>
            <input
              id={`${idPrefix}-co-close`}
              type="time"
              value={draft.checkoutCloseTime}
              onChange={(e) => onFieldChange('checkoutCloseTime', e.target.value)}
              disabled={isSaving}
            />
            <span className="shift-field-hint">Default: 23.59 WITA</span>
          </div>
        </div>
      </div>

      {(errorMsg || savedMsg) && (
        <div className="office-geo-feedback">
          {errorMsg && <span className="field-error" role="alert">{errorMsg}</span>}
          {savedMsg && <span className="office-geo-saved" role="status">{savedMsg}</span>}
        </div>
      )}

      <div className="shift-card-actions">
        {hasOptionalOverrides && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={onResetOptional}
            disabled={isSaving}
          >
            Reset Opsional
          </button>
        )}
        <button
          type="button"
          className={`btn btn-sm btn-primary${isSaving ? ' btn--loading' : ''}`}
          onClick={onSave}
          disabled={isSaving}
        >
          {isSaving ? 'Menyimpan...' : 'Simpan'}
        </button>
      </div>
    </div>
  );
}

export default function ShiftSettingsModal({
  isOpen,
  onClose,
  offices = [],
  officeShifts = [],
  onSaveOfficeShift,
}) {
  const officeOptions = useMemo(
    () => (Array.isArray(offices) && offices.length > 0 ? offices : OFFICE_LIST),
    [offices]
  );

  const [selectedOfficeId, setSelectedOfficeId] = useState(
    () => officeOptions[0]?.id || 'tanah-lot-1'
  );
  const [draftsByKey, setDraftsByKey] = useState({});
  const [snapshotsByKey, setSnapshotsByKey] = useState({});
  const [savingKeys, setSavingKeys] = useState(() => new Set());
  const [errorsByKey, setErrorsByKey] = useState({});
  const [savedByKey, setSavedByKey] = useState({});
  const dirtyKeysRef = useRef(new Set());
  const savingKeysRef = useRef(new Set());

  const activeOfficeId = officeOptions.some((o) => o.id === selectedOfficeId)
    ? selectedOfficeId
    : officeOptions[0]?.id || '';

  const buildSnapshotMap = useCallback(
    () => {
      const map = {};
      for (const office of officeOptions) {
        const localShifts = OFFICE_SHIFTS_BY_OFFICE[office.id] || [];
        const hasDbForOffice = officeShifts.some((s) => s.officeId === office.id);
        for (const shiftCode of SHIFT_CODES) {
          const key = `${office.id}:${shiftCode}`;
          const dbShift = officeShifts.find(
            (s) => s.officeId === office.id && s.shiftCode === shiftCode
          );
          const localMatch = hasDbForOffice
            ? null
            : localShifts.find((s) => s.code === shiftCode || s.id === shiftCode);
          map[key] = toShiftDraft(office.id, shiftCode, dbShift || null, localMatch || null);
        }
      }
      return map;
    },
    [officeOptions, officeShifts]
  );

  useEffect(() => {
    const nextSnapshots = buildSnapshotMap();
    setSnapshotsByKey(nextSnapshots);
    setDraftsByKey((prev) => {
      const next = { ...prev };
      for (const [key, snap] of Object.entries(nextSnapshots)) {
        if (!next[key] || shouldSyncShiftDraft(dirtyKeysRef.current.has(key))) {
          next[key] = snap;
        }
      }
      return next;
    });
  }, [buildSnapshotMap]);

  const dirtyKeys = useMemo(() => {
    const set = new Set();
    for (const [key, snap] of Object.entries(snapshotsByKey)) {
      const draft = draftsByKey[key];
      if (draft && !areDraftsEqual(draft, snap)) {
        set.add(key);
      }
    }
    return set;
  }, [draftsByKey, snapshotsByKey]);

  useEffect(() => {
    dirtyKeysRef.current = dirtyKeys;
  }, [dirtyKeys]);

  const activeCountsByOffice = useMemo(() => {
    const counts = {};
    for (const office of officeOptions) {
      let active = 0;
      for (const shiftCode of SHIFT_CODES) {
        const key = `${office.id}:${shiftCode}`;
        const draft = draftsByKey[key] || snapshotsByKey[key];
        if (draft?.isActive) active += 1;
      }
      counts[office.id] = active;
    }
    return counts;
  }, [officeOptions, draftsByKey, snapshotsByKey]);

  const handleFieldChange = (officeId, shiftCode, field, value) => {
    const key = `${officeId}:${shiftCode}`;
    setDraftsByKey((prev) => {
      const current = prev[key] || snapshotsByKey[key] || toShiftDraft(officeId, shiftCode);
      const nextDraft = { ...current, [field]: value };
      if (field === 'weekendEndTime' && !value) {
        nextDraft.weekendCheckoutOpenTime = '';
      }
      return { ...prev, [key]: nextDraft };
    });
    setErrorsByKey((prev) => (prev[key] ? { ...prev, [key]: '' } : prev));
    setSavedByKey((prev) => (prev[key] ? { ...prev, [key]: '' } : prev));
  };

  const handleResetOptional = (officeId, shiftCode) => {
    const key = `${officeId}:${shiftCode}`;
    setDraftsByKey((prev) => {
      const current = prev[key] || snapshotsByKey[key] || toShiftDraft(officeId, shiftCode);
      return {
        ...prev,
        [key]: {
          ...current,
          checkinOpenTime: '',
          checkinCloseTime: '',
          checkoutOpenTime: '',
          weekendCheckoutOpenTime: '',
          checkoutCloseTime: '',
        },
      };
    });
    setErrorsByKey((prev) => (prev[key] ? { ...prev, [key]: '' } : prev));
    setSavedByKey((prev) => (prev[key] ? { ...prev, [key]: '' } : prev));
  };

  const handleSaveShift = async (officeId, shiftCode) => {
    const key = `${officeId}:${shiftCode}`;
    if (savingKeysRef.current.has(key) || !onSaveOfficeShift) return;

    const draft = draftsByKey[key] || snapshotsByKey[key] || toShiftDraft(officeId, shiftCode);
    const validationError = validateShiftConfig(draft);
    if (validationError) {
      setErrorsByKey((prev) => ({ ...prev, [key]: validationError }));
      setSavedByKey((prev) => ({ ...prev, [key]: '' }));
      return;
    }

    savingKeysRef.current.add(key);
    setSavingKeys(new Set(savingKeysRef.current));
    setErrorsByKey((prev) => ({ ...prev, [key]: '' }));
    setSavedByKey((prev) => ({ ...prev, [key]: '' }));

    try {
      const payload = buildShiftPayload(officeId, shiftCode, draft);
      const saved = await onSaveOfficeShift(payload);
      const nextSnap = toShiftDraft(officeId, shiftCode, saved || payload, null);
      setSnapshotsByKey((prev) => ({ ...prev, [key]: nextSnap }));
      setDraftsByKey((prev) => ({ ...prev, [key]: nextSnap }));
      setSavedByKey((prev) => ({ ...prev, [key]: 'Jadwal shift tersimpan.' }));
    } catch (err) {
      setErrorsByKey((prev) => ({
        ...prev,
        [key]: mapUserError(err, 'Gagal menyimpan jadwal shift. Silakan coba lagi.'),
      }));
    } finally {
      savingKeysRef.current.delete(key);
      setSavingKeys(new Set(savingKeysRef.current));
    }
  };

  const activeOffice = officeOptions.find((o) => o.id === activeOfficeId);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      hasUnsavedChanges={dirtyKeys.size > 0}
      title="Jadwal & Pengaturan Shift"
      subtitle="Pilih kantor untuk mengatur jam shift, buka/tutup shift, serta batas check-in & check-out secara opsional."
      footer={({ requestClose }) => (
        <button type="button" className="btn btn-primary" onClick={requestClose}>
          Selesai
        </button>
      )}
    >
      <div className="shift-settings-modal">
        <p className="office-geo-note">
          Semua batas check-in dan check-out bersifat <strong>opsional</strong> (format waktu
          WITA). Bila dikosongkan, check-in mengikuti default −{CHECKIN_OPEN_BEFORE_MINUTES} s.d. +
          {CHECKIN_CLOSE_AFTER_MINUTES} menit dari jam mulai, dan check-out dibuka{' '}
          <strong>tepat pada jam selesai shift</strong> hingga 23.59. Karyawan yang sudah check-in
          tetap dapat check-out walau shift ditutup.
        </p>

        <div className="shift-office-tabs" role="tablist" aria-label="Pilih kantor">
          {officeOptions.map((office) => {
            const isSelected = office.id === activeOfficeId;
            return (
              <button
                key={office.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                className={`shift-office-tab${isSelected ? ' active' : ''}`}
                onClick={() => setSelectedOfficeId(office.id)}
              >
                <span>{office.name}</span>
                <span className="shift-office-count">{activeCountsByOffice[office.id] || 0}</span>
              </button>
            );
          })}
        </div>

        {activeOffice && (
          <div className="shift-cards-list" role="tabpanel" aria-label={`Shift ${activeOffice.name}`}>
            {SHIFT_CODES.map((shiftCode) => {
              const key = `${activeOffice.id}:${shiftCode}`;
              const draft =
                draftsByKey[key] ||
                snapshotsByKey[key] ||
                toShiftDraft(activeOffice.id, shiftCode);
              return (
                <ShiftSettingsCard
                  key={key}
                  officeId={activeOffice.id}
                  shiftCode={shiftCode}
                  draft={draft}
                  isDirty={dirtyKeys.has(key)}
                  isSaving={savingKeys.has(key)}
                  errorMsg={errorsByKey[key] || ''}
                  savedMsg={savedByKey[key] || ''}
                  onFieldChange={(field, value) =>
                    handleFieldChange(activeOffice.id, shiftCode, field, value)
                  }
                  onResetOptional={() => handleResetOptional(activeOffice.id, shiftCode)}
                  onSave={() => handleSaveShift(activeOffice.id, shiftCode)}
                />
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
