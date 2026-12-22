import { useCallback, useEffect, useRef, useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import { MapPinIcon } from '../../components/common/Icons.jsx';
import { mapUserError } from '../../utils/errorMessages.js';
import {
  DEFAULT_OFFICE_RADIUS_METERS,
  hasOfficeGeofence,
  requestCurrentPosition,
} from '../absen/geoUtils.js';

function toOfficeSnapshot(office) {
  return {
    latitude:
      office.latitude !== null && office.latitude !== undefined ? String(office.latitude) : '',
    longitude:
      office.longitude !== null && office.longitude !== undefined ? String(office.longitude) : '',
    radiusMeters: office.radiusMeters
      ? String(office.radiusMeters)
      : String(DEFAULT_OFFICE_RADIUS_METERS),
  };
}

export function shouldSyncOfficeSnapshot(isDirty) {
  return !isDirty;
}

function OfficeLocationRow({ office, onSaveOfficeLocation, onDirtyChange }) {
  const isConfigured = hasOfficeGeofence(office);
  const [savedSnapshot, setSavedSnapshot] = useState(() => toOfficeSnapshot(office));
  const [latitude, setLatitude] = useState(() => toOfficeSnapshot(office).latitude);
  const [longitude, setLongitude] = useState(() => toOfficeSnapshot(office).longitude);
  const [radiusMeters, setRadiusMeters] = useState(() => toOfficeSnapshot(office).radiusMeters);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [accuracyText, setAccuracyText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [copyState, setCopyState] = useState('');
  const copyTimeoutRef = useRef(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const locatingRef = useRef(false);

  const isDirty =
    latitude.trim() !== savedSnapshot.latitude.trim() ||
    longitude.trim() !== savedSnapshot.longitude.trim() ||
    radiusMeters.trim() !== savedSnapshot.radiusMeters.trim();

  useEffect(
    () => () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    },
    []
  );

  useEffect(() => {
    onDirtyChange?.(office.id, isDirty);
  }, [office.id, isDirty, onDirtyChange]);

  useEffect(() => {
    dirtyRef.current = isDirty;
  }, [isDirty]);

  useEffect(() => {
    // Jangan timpa edit manual yang belum tersimpan saat props office berubah
    // (mis. refetch setelah tab kembali terlihat); hanya sinkron dari props
    // bila baris bersih.
    if (!shouldSyncOfficeSnapshot(dirtyRef.current)) return;
    const snapshot = toOfficeSnapshot(office);
    setSavedSnapshot(snapshot);
    setLatitude(snapshot.latitude);
    setLongitude(snapshot.longitude);
    setRadiusMeters(snapshot.radiusMeters);
    setConfirmingClear(false);
  }, [office]);

  const handleCopyLink = async () => {
    const link = `${window.location.origin}/absen?office=${office.id}`;
    let copied;
    try {
      await navigator.clipboard.writeText(link);
      copied = true;
    } catch {
      let textarea = null;
      try {
        textarea = document.createElement('textarea');
        textarea.value = link;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        if (textarea && textarea.parentNode) textarea.parentNode.removeChild(textarea);
      }
    }
    if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    setCopyState(copied ? 'copied' : 'failed');
    copyTimeoutRef.current = setTimeout(() => setCopyState(''), 2000);
  };

  const handleCaptureGps = async () => {
    if (locating || saving || locatingRef.current || savingRef.current) return;
    locatingRef.current = true;
    setLocating(true);
    setErrorMsg('');
    setSavedMsg('');
    setAccuracyText('');
    try {
      const coords = await requestCurrentPosition();
      setLatitude(Number(coords.latitude).toFixed(6));
      setLongitude(Number(coords.longitude).toFixed(6));
      if (!radiusMeters || Number(radiusMeters) <= 0) {
        setRadiusMeters(String(DEFAULT_OFFICE_RADIUS_METERS));
      }
      if (Number.isFinite(Number(coords.accuracy))) {
        setAccuracyText(`Lokasi terdeteksi · akurasi ±${Math.round(Number(coords.accuracy))} m`);
      } else {
        setAccuracyText('Lokasi terdeteksi dari perangkat ini.');
      }
    } catch (err) {
      setErrorMsg(mapUserError(err, 'Gagal mengambil lokasi GPS perangkat.'));
    } finally {
      locatingRef.current = false;
      setLocating(false);
    }
  };

  const handleSave = async () => {
    if (saving || locating || savingRef.current || locatingRef.current) return;
    setErrorMsg('');
    setSavedMsg('');

    const parsedLat = Number(String(latitude).replace(',', '.').trim());
    const parsedLng = Number(String(longitude).replace(',', '.').trim());
    const parsedRadius = Math.round(Number(String(radiusMeters).trim()));

    if (
      latitude === '' ||
      longitude === '' ||
      !Number.isFinite(parsedLat) ||
      parsedLat < -90 ||
      parsedLat > 90
    ) {
      setErrorMsg('Latitude tidak valid (harus antara -90 sampai 90).');
      return;
    }
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      setErrorMsg('Longitude tidak valid (harus antara -180 sampai 180).');
      return;
    }
    if (!Number.isFinite(parsedRadius) || parsedRadius < 10 || parsedRadius > 5000) {
      setErrorMsg('Radius harus antara 10 sampai 5000 meter.');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      await onSaveOfficeLocation({
        officeId: office.id,
        latitude: parsedLat,
        longitude: parsedLng,
        radiusMeters: parsedRadius,
      });
      const nextSnapshot = {
        latitude: String(parsedLat),
        longitude: String(parsedLng),
        radiusMeters: String(parsedRadius),
      };
      setLatitude(nextSnapshot.latitude);
      setLongitude(nextSnapshot.longitude);
      setRadiusMeters(nextSnapshot.radiusMeters);
      setSavedSnapshot(nextSnapshot);
      setSavedMsg(`Tersimpan (${parsedRadius} m).`);
      setAccuracyText('');
    } catch (err) {
      setErrorMsg(mapUserError(err, 'Gagal menyimpan lokasi kantor.'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (saving || locating || savingRef.current || locatingRef.current) return;
    setErrorMsg('');
    setSavedMsg('');
    savingRef.current = true;
    setSaving(true);
    try {
      await onSaveOfficeLocation({
        officeId: office.id,
        latitude: null,
        longitude: null,
        radiusMeters: null,
      });
      const clearedSnapshot = {
        latitude: '',
        longitude: '',
        radiusMeters: String(DEFAULT_OFFICE_RADIUS_METERS),
      };
      setLatitude('');
      setLongitude('');
      setRadiusMeters(clearedSnapshot.radiusMeters);
      setSavedSnapshot(clearedSnapshot);
      setAccuracyText('');
      setConfirmingClear(false);
      setSavedMsg('Radius GPS dinonaktifkan. Absensi QR kini tanpa pengecekan jarak GPS.');
    } catch (err) {
      setErrorMsg(mapUserError(err, 'Gagal mereset lokasi kantor.'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="office-geo-card">
      <div className="office-geo-head">
        <div>
          <strong className="office-geo-name">{office.name}</strong>
          <div className="office-geo-status-row">
            <span
              className={`office-geo-pill ${
                isConfigured ? 'office-geo-pill--active' : 'office-geo-pill--idle'
              }`}
            >
              {isConfigured
                ? `Radius Aktif · ${office.radiusMeters} m`
                : 'Belum Diset · Tanpa GPS'}
            </span>
            {accuracyText && <span className="office-geo-accuracy">{accuracyText}</span>}
          </div>
        </div>

        <button
          type="button"
          className={`btn btn-sm office-geo-capture-btn${locating ? ' btn--loading' : ''}`}
          onClick={handleCaptureGps}
          disabled={locating || saving}
        >
          <MapPinIcon />
          <span>{locating ? 'Membaca GPS...' : 'Ambil Lokasi Saya'}</span>
        </button>
        <button type="button" className="btn-copy-link" onClick={handleCopyLink}>
          {copyState === 'copied'
            ? 'Tersalin!'
            : copyState === 'failed'
              ? 'Gagal menyalin'
              : 'Salin Link QR'}
        </button>
      </div>

      <div className="office-geo-fields">
        <div className="form-field">
          <label htmlFor={`geo-lat-${office.id}`}>Latitude</label>
          <input
            id={`geo-lat-${office.id}`}
            type="text"
            inputMode="decimal"
            placeholder="-8.650000"
            value={latitude}
            onChange={(e) => {
              setLatitude(e.target.value);
              setErrorMsg('');
              setSavedMsg('');
            }}
          />
        </div>

        <div className="form-field">
          <label htmlFor={`geo-lng-${office.id}`}>Longitude</label>
          <input
            id={`geo-lng-${office.id}`}
            type="text"
            inputMode="decimal"
            placeholder="115.130000"
            value={longitude}
            onChange={(e) => {
              setLongitude(e.target.value);
              setErrorMsg('');
              setSavedMsg('');
            }}
          />
        </div>

        <div className="form-field">
          <label htmlFor={`geo-rad-${office.id}`}>Radius (m)</label>
          <input
            id={`geo-rad-${office.id}`}
            type="number"
            min={10}
            max={5000}
            step={5}
            value={radiusMeters}
            onChange={(e) => {
              setRadiusMeters(e.target.value);
              setErrorMsg('');
              setSavedMsg('');
            }}
          />
        </div>
      </div>

      {(errorMsg || savedMsg) && (
        <div className="office-geo-feedback">
          {errorMsg && <span className="field-error">{errorMsg}</span>}
          {savedMsg && <span className="office-geo-saved">{savedMsg}</span>}
        </div>
      )}

      {confirmingClear ? (
        <div className="office-geo-confirm">
          <p role="alert">
            Menonaktifkan GPS untuk <strong>{office.name}</strong> berarti check-in/check-out QR
            kantor ini dapat dilakukan dari lokasi mana pun tanpa pengecekan jarak GPS. Yakin?
          </p>
          <div className="office-geo-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setConfirmingClear(false)}
              disabled={saving}
            >
              Batal
            </button>
            <button
              type="button"
              className={`btn btn-sm btn-danger${saving ? ' btn--loading' : ''}`}
              onClick={handleClear}
              disabled={saving}
            >
              {saving ? 'Menonaktifkan...' : 'Ya, Nonaktifkan GPS'}
            </button>
          </div>
        </div>
      ) : (
        <div className="office-geo-actions">
          {isConfigured && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setErrorMsg('');
                setSavedMsg('');
                setConfirmingClear(true);
              }}
              disabled={saving || locating}
            >
              Nonaktifkan
            </button>
          )}
          <button
            type="button"
            className={`btn btn-sm btn-primary${saving ? ' btn--loading' : ''}`}
            onClick={handleSave}
            disabled={saving || locating}
          >
            {saving ? 'Menyimpan...' : 'Simpan'}
          </button>
        </div>
      )}
    </div>
  );
}

export default function OfficeLocationModal({
  isOpen,
  onClose,
  offices = [],
  onSaveOfficeLocation,
}) {
  const configuredCount = offices.filter((office) => hasOfficeGeofence(office)).length;
  const [dirtyIds, setDirtyIds] = useState(() => new Set());
  const handleDirtyChange = useCallback((officeId, isDirty) => {
    setDirtyIds((prev) => {
      if (isDirty && prev.has(officeId)) return prev;
      if (!isDirty && !prev.has(officeId)) return prev;
      const next = new Set(prev);
      if (isDirty) next.add(officeId);
      else next.delete(officeId);
      return next;
    });
  }, []);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      hasUnsavedChanges={dirtyIds.size > 0}
      title="Lokasi & Radius Kantor"
      subtitle="Atur titik koordinat dan batas radius GPS tiap kantor. QR code yang sudah dicetak tidak berubah."
      footer={({ requestClose }) => (
        <button type="button" className="btn btn-primary" onClick={requestClose}>
          Selesai
        </button>
      )}
    >
      <div className="office-geo-modal">
        <p className="office-geo-note">
          Berdiri di area kantor lalu klik <strong>Ambil Lokasi Saya</strong> untuk mengisi
          koordinat otomatis (atau tempel koordinat dari Google Maps). Kantor yang statusnya{' '}
          <strong>Belum Diset · Tanpa GPS</strong> masih menerima absensi QR tanpa pengecekan
          jarak GPS — pengecekan GPS hanya aktif untuk kantor yang koordinat dan radiusnya sudah
          disimpan.
        </p>

        {offices.length === 0 ? (
          <div className="office-geo-summary-bar" role="status">
            Belum ada kantor
          </div>
        ) : (
          <div className="office-geo-summary-bar" role="status">
            {configuredCount} dari {offices.length} kantor sudah aktif GPS ·{' '}
            {offices.length - configuredCount} kantor masih tanpa pengecekan jarak
          </div>
        )}

        <div className="office-geo-list">
          {offices.map((office) => (
            <OfficeLocationRow
              key={office.id}
              office={office}
              onSaveOfficeLocation={onSaveOfficeLocation}
              onDirtyChange={handleDirtyChange}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}
