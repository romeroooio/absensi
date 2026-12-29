import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarIcon,
  CheckCircleIcon,
  ClockIcon,
  MapPinIcon,
} from '../../components/common/Icons.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import {
  formatFullDateId,
  getTodayIso,
  getWitaParts,
} from '../../services/attendanceService.js';
import {
  GPS_FRESHNESS_TTL_MS,
  evaluateOfficeGeofence,
  formatDistanceMeters,
  getGeolocationPermissionState,
  getPermissionDeniedMessage,
  hasOfficeGeofence,
  isGeofenceFixFinal,
  requestBestPosition,
} from './geoUtils.js';
import {
  DEVICE_BINDING_ENABLED,
  detectOS,
  getCurrentDeviceLabel,
  getInAppBrowserName,
  getOrCreateDeviceId,
} from './deviceUtils.js';
import { mapUserError } from '../../utils/errorMessages.js';
import {
  formatCountdownDuration,
  formatTimeHHMM,
  getCheckInAvailability,
  getCheckoutAvailability,
  getShiftByCode,
  getShiftsForOffice,
  resolveOfficeFromLocation,
} from './shiftConfig.js';

// Keamanan Lapis 2 (Device Binding) dinonaktifkan sementara (DEVICE_BINDING_ENABLED
// di deviceUtils.js) untuk kelancaran operasional sambil menunggu keputusan Manajer/HR.

function formatDisplayTime(hhmm) {
  if (!hhmm) return '-';
  return String(hhmm).replace(':', '.');
}

function minutesUntilTime(nowDate, hhmm) {
  if (!hhmm) return null;
  const [targetHour, targetMinute] = String(hhmm).split(':').map(Number);
  if (!Number.isFinite(targetHour) || !Number.isFinite(targetMinute)) return null;
  const { hour, minute } = getWitaParts(nowDate);
  const diff = targetHour * 60 + targetMinute - (hour * 60 + minute);
  return diff > 0 ? diff : null;
}

function CountdownPill({ text }) {
  return (
    <span className="absen-countdown-pill" aria-live="off">
      {text}
    </span>
  );
}

function getGeoLockedButtonLabel(geoState) {
  if (geoState?.status === 'checking') return 'Memeriksa lokasi GPS...';
  if (geoState?.status === 'idle') return 'Periksa lokasi GPS terlebih dahulu';
  if (geoState?.reason === 'accuracy_too_low') return 'Akurasi GPS terlalu rendah';
  if (geoState?.status === 'outside') return 'Di luar radius kantor';
  return 'Lokasi GPS belum tersedia';
}

function attendanceActionErrorMessage(err, fallback, action = 'check-in') {
  if (err?.code === 'NON_ATTENDANCE_RECORD_EXISTS') {
    return `Absensi hari ini sudah dicatat HR sebagai izin/sakit/cuti/OFF/tidak hadir, sehingga ${action} QR tidak dapat dilakukan. Hubungi Manajer/HR bila ini keliru.`;
  }
  if (err?.code === 'MANUAL_RECORD_EXISTS') {
    return `Absensi hari ini sudah dicatat manual oleh HR, sehingga tidak dapat ditimpa ${action} QR. Hubungi Manajer/HR bila perlu perubahan.`;
  }
  return mapUserError(err, fallback);
}

function AlertTriangleIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 4 3.2 19.5a1 1 0 0 0 .9 1.5h15.8a1 1 0 0 0 .9-1.5L12 4Z" />
      <path d="M12 9.5v4.5M12 17.3h.01" />
    </svg>
  );
}

function EyeIcon({ hidden = false }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {hidden ? (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6a2 2 0 002.8 2.8" />
          <path d="M9.9 5.2A10.8 10.8 0 0112 5c5.5 0 9 5.5 9 7 0 .6-.4 1.5-1.2 2.5" />
          <path d="M6.2 6.2C4 8 3 10.2 3 12c0 1.5 3.5 7 9 7 1.3 0 2.5-.3 3.6-.8" />
        </>
      ) : (
        <>
          <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

export default function AbsenPage({
  session,
  currentEmployee,
  isLoading = false,
  offices,
  officeShifts,
  attendanceRecords,
  deviceRequests = [],
  lateRequests = [],
  onLogin,
  authSubmitting = false,
  authError = '',
  onVerifyDevice,
  onSubmitDeviceRequest,
  onSubmitLateRequest,
  onCheckIn,
  onCheckOut,
  onOpenDashboard,
  onSignOut,
  dataError = '',
  onRetryLoad,
  isOnline = true,
}) {
  const office = resolveOfficeFromLocation(
    typeof window !== 'undefined' ? window.location.search : '',
    offices
  );
  const todayIso = getTodayIso();

  const [now, setNow] = useState(() => new Date());
  const [deviceId] = useState(() => getOrCreateDeviceId());
  const [deviceLabel] = useState(() => getCurrentDeviceLabel());
  const [deviceOS] = useState(() => detectOS());
  const [inAppBrowserName] = useState(() => getInAppBrowserName());
  const [deviceState, setDeviceState] = useState({
    status: 'idle',
    trustedDeviceLabel: '',
    conflictEmployeeId: null,
    conflictEmployeeName: '',
    errorMessage: '',
  });
  const [deviceReason, setDeviceReason] = useState('');
  const [submittingDeviceReq, setSubmittingDeviceReq] = useState(false);
  const [deviceReqError, setDeviceReqError] = useState('');
  const [lateReason, setLateReason] = useState('');
  const [submittingLateReq, setSubmittingLateReq] = useState(false);
  const [lateReqError, setLateReqError] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const copyTimeoutRef = useRef(null);
  const [shiftCode, setShiftCode] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [actionError, setActionError] = useState('');
  const [geoSyncError, setGeoSyncError] = useState(false);
  const [errors, setErrors] = useState({});
  const [geoState, setGeoState] = useState({
    status: 'idle',
    coords: null,
    distanceMeters: null,
    radiusMeters: null,
    accuracyMeters: null,
    message: '',
    reason: null,
    capturedAt: null,
  });
  const [geoResumeNonce, setGeoResumeNonce] = useState(0);
  const displayAuthError = authError ? mapUserError(authError, authError) : '';
  // Guard sinkron agar double-tap/Enter saat GPS dibaca tidak mengirim dua RPC.
  const submittingRef = useRef(false);
  const inlineLoginSubmittingRef = useRef(false);
  const submittingLateReqRef = useRef(false);
  const lastResumeRetryRef = useRef(0);
  const geoAbortRef = useRef(null);
  const geoRequestIdRef = useRef(0);

  useEffect(
    () => () => {
      geoRequestIdRef.current += 1;
      geoAbortRef.current?.abort();
      geoAbortRef.current = null;
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    },
    []
  );

  const handleCopyAbsenLink = async () => {
    const link = window.location.href;
    let copied = false;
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
        // Biarkan copied tetap false bila fallback juga gagal.
      } finally {
        if (textarea && textarea.parentNode) textarea.parentNode.removeChild(textarea);
      }
    }
    if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    setLinkCopied(copied);
    copyTimeoutRef.current = setTimeout(() => setLinkCopied(false), 2500);
  };

  useEffect(() => {
    const timer = setInterval(() => {
      setNow((prev) => {
        const next = new Date();
        const prevParts = getWitaParts(prev);
        const nextParts = getWitaParts(next);
        return prevParts.hour === nextParts.hour && prevParts.minute === nextParts.minute
          ? prev
          : next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const isGeofenceRequired = hasOfficeGeofence(office);

  const checkOfficeLocation = useCallback(async () => {
    geoRequestIdRef.current += 1;
    const requestId = geoRequestIdRef.current;
    geoAbortRef.current?.abort();
    geoAbortRef.current = null;

    if (!office || !hasOfficeGeofence(office)) {
      setGeoState({
        status: 'idle',
        coords: null,
        distanceMeters: null,
        radiusMeters: null,
        accuracyMeters: null,
        message: '',
        reason: null,
        capturedAt: null,
      });
      return null;
    }

    const controller = new AbortController();
    geoAbortRef.current = controller;

    setGeoState((prev) => ({
      ...prev,
      status: 'checking',
      message: 'Memeriksa lokasi GPS perangkat...',
    }));

    try {
      const coords = await requestBestPosition({
        signal: controller.signal,
        // Berhenti lebih awal bila bacaan sudah akurat (di dalam atau di luar radius);
        // hanya bacaan berakurasi rendah yang perlu ditunggu sampai timeout.
        isAcceptable: (candidate) => isGeofenceFixFinal(office, candidate),
      });
      if (controller.signal.aborted || requestId !== geoRequestIdRef.current) return null;
      const result = evaluateOfficeGeofence(office, coords);
      const nextState = {
        status: result.allowed ? 'inside' : 'outside',
        coords,
        distanceMeters: result.distanceMeters,
        radiusMeters: result.radiusMeters,
        accuracyMeters: result.accuracyMeters,
        message: result.message,
        reason: result.reason || null,
        capturedAt: Date.now(),
      };
      setGeoState(nextState);
      return nextState;
    } catch (err) {
      if (
        err?.name === 'AbortError' ||
        controller.signal.aborted ||
        requestId !== geoRequestIdRef.current
      ) {
        return null;
      }
      const failState = {
        status: 'error',
        coords: null,
        distanceMeters: null,
        radiusMeters: Number(office.radiusMeters) || null,
        accuracyMeters: null,
        message: mapUserError(err, err?.message || 'Gagal membaca lokasi GPS.'),
        reason: null,
        capturedAt: null,
      };
      setGeoState(failState);
      return failState;
    } finally {
      if (geoAbortRef.current === controller) geoAbortRef.current = null;
    }
  }, [office]);

  const availableShifts = useMemo(
    () => (office ? getShiftsForOffice(office.id, officeShifts, now) : []),
    [office, officeShifts, now]
  );

  useEffect(() => {
    if (!office || shiftCode) return;
    const openShifts = availableShifts.filter((shift) =>
      getCheckInAvailability(shift, now, office.id, officeShifts).canCheckIn
    );
    if (openShifts.length === 1) {
      setShiftCode(openShifts[0].code || openShifts[0].id);
    }
  }, [office, officeShifts, availableShifts, shiftCode, now]);

  const todayRecord = currentEmployee
    ? attendanceRecords.find(
        (item) =>
          item.date === todayIso &&
          item.employeeId === currentEmployee.id &&
          Boolean(item.checkInTime)
      )
    : null;

  useEffect(() => {
    // Setelah data hari ini masuk (mis. hasil rekonsiliasi setelah respons hilang),
    // pesan error dari percobaan sebelumnya tidak relevan lagi.
    if (todayRecord?.checkInTime) setActionError('');
  }, [todayRecord?.id, todayRecord?.checkInTime, todayRecord?.checkOutTime]);

  const recordedOfficeId = todayRecord?.officeId || '';
  const recordedOfficeName =
    todayRecord?.office ||
    offices.find((item) => item.id === recordedOfficeId)?.name ||
    recordedOfficeId ||
    'kantor lain';
  const isDifferentOfficeToday = Boolean(
    todayRecord &&
      office &&
      ((recordedOfficeId && recordedOfficeId !== office.id) ||
        (!recordedOfficeId &&
          recordedOfficeName &&
          recordedOfficeName.trim().toLowerCase() !== office.name.trim().toLowerCase()))
  );

  const officeId = office?.id || null;
  const officeRadiusMeters = Number(office?.radiusMeters) || null;
  const sessionUserId = session?.user?.id || null;
  const currentEmployeeId = currentEmployee?.id || null;
  const todayCheckOutTime = todayRecord?.checkOutTime || null;

  useEffect(() => {
    setGeoSyncError(false);
    setActionError('');
  }, [officeId]);

  useEffect(() => {
    if (isGeofenceRequired) setGeoSyncError(false);
  }, [isGeofenceRequired]);

  useEffect(() => {
    if (!officeId || isLoading || !sessionUserId || !currentEmployeeId) {
      setDeviceState({
        status: 'idle',
        trustedDeviceLabel: '',
        conflictEmployeeId: null,
        conflictEmployeeName: '',
        errorMessage: '',
      });
      return undefined;
    }

    if (!DEVICE_BINDING_ENABLED) {
      setDeviceState({
        status: 'trusted',
        trustedDeviceLabel: '',
        conflictEmployeeId: null,
        conflictEmployeeName: '',
        errorMessage: '',
      });
      return undefined;
    }

    let active = true;
    setDeviceState((prev) => ({
      ...prev,
      status: 'checking',
      errorMessage: '',
    }));

    Promise.resolve(onVerifyDevice?.({ deviceId, deviceLabel }))
      .then((res) => {
        if (!active) return;
        setDeviceState({
          status: res?.status || 'error',
          trustedDeviceLabel: res?.trustedDeviceLabel || '',
          conflictEmployeeId: res?.conflictEmployeeId || null,
          conflictEmployeeName: res?.conflictEmployeeName || '',
          errorMessage: res ? '' : 'Verifikasi perangkat tidak tersedia.',
        });
      })
      .catch((err) => {
        if (!active) return;
        setDeviceState({
          status: 'error',
          trustedDeviceLabel: '',
          conflictEmployeeId: null,
          conflictEmployeeName: '',
          errorMessage: mapUserError(err, 'Gagal memverifikasi perangkat Anda.'),
        });
      });

    return () => {
      active = false;
    };
  }, [
    officeId,
    isLoading,
    sessionUserId,
    currentEmployeeId,
    deviceId,
    deviceLabel,
    onVerifyDevice,
  ]);

  const refreshDeviceStateAfterServerError = async (err) => {
    if (!DEVICE_BINDING_ENABLED) return;
    const code = err?.code;
    if (code !== 'DEVICE_MISMATCH' && code !== 'DEVICE_CONFLICT') return;
    try {
      const res = await onVerifyDevice?.({ deviceId, deviceLabel });
      if (!res) return;
      setDeviceState({
        status: res.status || 'mismatch',
        trustedDeviceLabel: res.trustedDeviceLabel || '',
        conflictEmployeeId: res.conflictEmployeeId || null,
        conflictEmployeeName: res.conflictEmployeeName || '',
        errorMessage: '',
      });
    } catch (verifyErr) {
      setDeviceState({
        status: 'mismatch',
        trustedDeviceLabel: currentEmployee?.trustedDeviceLabel || '',
        conflictEmployeeId: null,
        conflictEmployeeName: '',
        errorMessage: verifyErr ? mapUserError(verifyErr, 'Gagal memverifikasi perangkat.') : '',
      });
    }
  };

  const handleRetryDeviceVerification = async () => {
    if (!onVerifyDevice) return;
    setDeviceState((prev) => ({ ...prev, status: 'checking', errorMessage: '' }));
    try {
      const res = await onVerifyDevice({ deviceId, deviceLabel });
      setDeviceState({
        status: res?.status || 'error',
        trustedDeviceLabel: res?.trustedDeviceLabel || '',
        conflictEmployeeId: res?.conflictEmployeeId || null,
        conflictEmployeeName: res?.conflictEmployeeName || '',
        errorMessage: res ? '' : 'Verifikasi perangkat tidak tersedia.',
      });
    } catch (err) {
      setDeviceState({
        status: 'error',
        trustedDeviceLabel: '',
        conflictEmployeeId: null,
        conflictEmployeeName: '',
        errorMessage: mapUserError(err, 'Gagal memverifikasi perangkat. Periksa koneksi lalu coba lagi.'),
      });
    }
  };

  const isDeviceBlocked =
    DEVICE_BINDING_ENABLED &&
    (deviceState.status === 'mismatch' || deviceState.status === 'device_conflict');

  useEffect(() => {
    if (
      !isGeofenceRequired ||
      isLoading ||
      !sessionUserId ||
      !currentEmployeeId ||
      deviceState.status === 'idle' ||
      deviceState.status === 'checking' ||
      isDeviceBlocked ||
      isDifferentOfficeToday ||
      Boolean(todayCheckOutTime)
    ) {
      return undefined;
    }

    let active = true;
    (async () => {
      const permissionState = await getGeolocationPermissionState();
      if (!active) return;

      if (permissionState === 'granted') {
        checkOfficeLocation();
        return;
      }

      if (permissionState === 'denied') {
        setGeoState({
          status: 'error',
          coords: null,
          distanceMeters: null,
          radiusMeters: officeRadiusMeters,
          accuracyMeters: null,
          message: getPermissionDeniedMessage(),
          reason: null,
          capturedAt: null,
        });
        return;
      }

      // 'prompt'/'unsupported' (termasuk Safari tanpa Permissions API):
      // jangan panggil GPS otomatis; tampilkan tombol pemeriksaan manual.
      setGeoState({
        status: 'idle',
        coords: null,
        distanceMeters: null,
        radiusMeters: officeRadiusMeters,
        accuracyMeters: null,
        message:
          'Izin lokasi belum diberikan. Tekan tombol di bawah untuk memeriksa lokasi GPS perangkat Anda.',
        reason: null,
        capturedAt: null,
      });
    })();

    return () => {
      active = false;
    };
  }, [
    isGeofenceRequired,
    isLoading,
    sessionUserId,
    currentEmployeeId,
    deviceState.status,
    isDeviceBlocked,
    isDifferentOfficeToday,
    todayCheckOutTime,
    officeRadiusMeters,
    checkOfficeLocation,
    geoResumeNonce,
  ]);

  useEffect(() => {
    const handleResume = () => {
      // Jangan membatalkan pembacaan GPS yang sedang dipakai submit aktif.
      if (submittingRef.current || submittingLateReqRef.current) return;
      setNow(new Date());
      setGeoState({
        status: 'idle',
        coords: null,
        distanceMeters: null,
        radiusMeters: null,
        accuracyMeters: null,
        message: '',
        reason: null,
        capturedAt: null,
      });
      setGeoResumeNonce((prev) => prev + 1);

      if (sessionUserId && onRetryLoad) {
        const nowMs = Date.now();
        if (nowMs - lastResumeRetryRef.current >= 5000) {
          lastResumeRetryRef.current = nowMs;
          onRetryLoad();
        }
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') handleResume();
    };
    const handlePageShow = (event) => {
      if (event?.persisted) handleResume();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('online', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('online', handleResume);
    };
  }, [sessionUserId, onRetryLoad]);

  const handleLoginSubmit = async (event) => {
    event.preventDefault();
    if (inlineLoginSubmittingRef.current || authSubmitting) return;

    if (!loginEmail.trim() || !loginPassword) {
      setActionError('Isi email dan password terlebih dahulu.');
      return;
    }

    inlineLoginSubmittingRef.current = true;
    setActionError('');
    try {
      await onLogin?.({ email: loginEmail.trim(), password: loginPassword });
    } finally {
      inlineLoginSubmittingRef.current = false;
    }
  };

  const handleSubmitCheckIn = async (event) => {
    event.preventDefault();
    if (!office || !currentEmployee || submittingAction || submittingRef.current) return;

    if (isDifferentOfficeToday) {
      setActionError(
        `Anda sudah check-in hari ini di ${recordedOfficeName}. Tidak dapat check-in ulang di ${office.name}.`
      );
      return;
    }

    const nextErrors = {};
    if (!shiftCode) {
      nextErrors.shiftCode = 'Pilih shift terlebih dahulu.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const selectedShift = getShiftByCode(office.id, shiftCode, officeShifts, new Date());
    if (!selectedShift) {
      setErrors({ shiftCode: 'Shift tidak tersedia untuk kantor ini.' });
      return;
    }

    const latestCheckInWindow = getCheckInAvailability(
      selectedShift,
      new Date(),
      office.id,
      officeShifts
    );
    if (!latestCheckInWindow.canCheckIn) {
      setActionError(latestCheckInWindow.message);
      return;
    }

    // Kunci sebelum await GPS agar submit kedua tidak lolos saat GPS dibaca.
    submittingRef.current = true;
    setSubmittingAction(true);
    try {
      let coordsForSubmit = geoState.coords;
      if (isGeofenceRequired) {
        const isGeoFresh =
          geoState.status === 'inside' &&
          geoState.coords &&
          geoState.capturedAt &&
          Date.now() - geoState.capturedAt <= GPS_FRESHNESS_TTL_MS;
        const latestGeo = isGeoFresh ? geoState : await checkOfficeLocation();
        if (!latestGeo) {
          setActionError('Pembacaan lokasi diperbarui. Tekan tombol Check-in sekali lagi untuk melanjutkan.');
          return;
        }
        if (latestGeo.status !== 'inside') {
          setActionError(
            latestGeo.message || `Anda harus berada di dalam radius ${office.name} untuk check-in.`
          );
          return;
        }
        coordsForSubmit = latestGeo.coords || geoState.coords;
      }

      if (isDeviceBlocked) {
        setActionError(
          'Perangkat ini belum disetujui untuk akun Anda. Ajukan izin ke Manajer/HR terlebih dahulu.'
        );
        return;
      }

      setActionError('');
      await onCheckIn({
        employeeId: currentEmployee.id,
        employeeName: currentEmployee.name,
        officeId: office.id,
        officeName: office.name,
        shiftCode: selectedShift.code,
        shiftLabel: selectedShift.label,
        coords: coordsForSubmit,
        deviceId,
      });
      setGeoSyncError(false);
    } catch (err) {
      await refreshDeviceStateAfterServerError(err);
      const isGeoOnlyError = ['GPS_ACCURACY_TOO_LOW', 'GPS_INVALID', 'OUTSIDE_GEOFENCE'].includes(
        err?.code
      );
      if (!isGeofenceRequired && isGeoOnlyError) {
        setGeoSyncError(true);
      }
      setActionError(attendanceActionErrorMessage(err, 'Gagal mencatat check-in.'));
      // Respons bisa hilang di tengah jalan padahal RPC sudah mencatat record.
      // Muat ulang data; bila record hari ini sudah ada, halaman otomatis pindah
      // ke tahap Check-out sambil membersihkan pesan error.
      if (isOnline && onRetryLoad && !isGeoOnlyError) {
        onRetryLoad();
      }
    } finally {
      submittingRef.current = false;
      setSubmittingAction(false);
    }
  };

  const handleCheckOutClick = async () => {
    if (!todayRecord || !office || submittingAction || submittingRef.current) return;

    if (isDifferentOfficeToday) {
      setActionError(
        `Anda sudah check-in hari ini di ${recordedOfficeName}. Check-out tidak dapat dilakukan dari ${office.name}.`
      );
      return;
    }

    if (isDeviceBlocked) {
      setActionError(
        'Perangkat ini belum disetujui untuk akun Anda. Ajukan izin ke Manajer/HR terlebih dahulu.'
      );
      return;
    }

    const latestCheckoutWindow = getCheckoutAvailability(
      getShiftByCode(todayRecord.officeId || office.id, todayRecord.shiftId, officeShifts, new Date()) ||
        todayRecord.shiftId,
      new Date(),
      todayRecord.officeId || office.id,
      officeShifts
    );
    if (!latestCheckoutWindow.canCheckout) {
      setActionError(latestCheckoutWindow.message);
      return;
    }

    // Kunci sebelum await GPS agar submit kedua tidak lolos saat GPS dibaca.
    submittingRef.current = true;
    setSubmittingAction(true);
    try {
      let coordsForSubmit = geoState.coords;
      if (isGeofenceRequired) {
        // Check-out selalu membaca GPS baru agar koordinat tidak identik dengan cache
        // check-in (yang dapat memicu flag IDENTICAL_COORDS) dan memastikan posisi terkini.
        const latestGeo = await checkOfficeLocation();
        if (!latestGeo) {
          setActionError('Pembacaan lokasi diperbarui. Tekan tombol Check-out sekali lagi untuk melanjutkan.');
          return;
        }
        if (latestGeo.status !== 'inside') {
          setActionError(
            latestGeo.message || `Anda harus berada di dalam radius ${office.name} untuk check-out.`
          );
          return;
        }
        coordsForSubmit = latestGeo.coords || geoState.coords;
      }

      setActionError('');
      await onCheckOut({
        recordId: todayRecord.id,
        employeeId: todayRecord.employeeId,
        date: todayRecord.date,
        officeId: office.id,
        officeName: office.name,
        shiftCode: todayRecord.shiftId || '',
        coords: coordsForSubmit,
        deviceId,
      });
      setGeoSyncError(false);
    } catch (err) {
      await refreshDeviceStateAfterServerError(err);
      const isGeoOnlyError = ['GPS_ACCURACY_TOO_LOW', 'GPS_INVALID', 'OUTSIDE_GEOFENCE'].includes(
        err?.code
      );
      if (!isGeofenceRequired && isGeoOnlyError) {
        setGeoSyncError(true);
      }
      setActionError(attendanceActionErrorMessage(err, 'Gagal mencatat check-out.', 'check-out'));
      if (isOnline && onRetryLoad && !isGeoOnlyError) {
        onRetryLoad();
      }
    } finally {
      submittingRef.current = false;
      setSubmittingAction(false);
    }
  };

  const handleSubmitDeviceRequest = async (event) => {
    event.preventDefault();
    if (!currentEmployee || submittingDeviceReq) return;

    const trimmedReason = deviceReason.trim();
    if (trimmedReason.length < 5) {
      setDeviceReqError('Masukkan alasan minimal 5 karakter (contoh: ganti HP baru).');
      return;
    }

    setSubmittingDeviceReq(true);
    setDeviceReqError('');
    try {
      await onSubmitDeviceRequest?.({
        employeeId: currentEmployee.id,
        employeeName: currentEmployee.name,
        division: currentEmployee.division || 'Umum',
        currentDeviceLabel:
          deviceState.trustedDeviceLabel || currentEmployee.trustedDeviceLabel || '',
        requestedDeviceId: deviceId,
        requestedDeviceLabel: deviceLabel,
        conflictEmployeeId: deviceState.conflictEmployeeId || null,
        conflictEmployeeName: deviceState.conflictEmployeeName || '',
        reason: trimmedReason,
      });
      setDeviceReason('');
    } catch (err) {
      setDeviceReqError(mapUserError(err, 'Gagal mengirim izin perangkat ke Manajer/HR.'));
    } finally {
      setSubmittingDeviceReq(false);
    }
  };

  const todayLateRequest = currentEmployee
    ? [...lateRequests]
        .filter(
          (req) =>
            req.employeeId === currentEmployee.id && req.attendanceDate === todayIso
        )
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] ||
      null
    : null;

  const handleSubmitLateRequest = async (event) => {
    event.preventDefault();
    if (
      !office ||
      !currentEmployee ||
      !session?.user?.id ||
      submittingLateReq ||
      submittingLateReqRef.current ||
      !onSubmitLateRequest
    ) {
      return;
    }

    const selectedShift = shiftCode ? getShiftByCode(office.id, shiftCode, officeShifts, new Date()) : null;
    if (!selectedShift) {
      setLateReqError('Pilih shift kerja Anda terlebih dahulu.');
      return;
    }

    const trimmedReason = lateReason.trim();
    if (trimmedReason.length < 5) {
      setLateReqError('Masukkan alasan keterlambatan minimal 5 karakter.');
      return;
    }

    submittingLateReqRef.current = true;
    setSubmittingLateReq(true);
    setLateReqError('');
    try {
      await onSubmitLateRequest({
        userId: session.user.id,
        employeeId: currentEmployee.id,
        employeeName: currentEmployee.name,
        division: currentEmployee.division || 'Umum',
        attendanceDate: todayIso,
        officeId: office.id,
        officeName: office.name,
        shiftCode: selectedShift.code || selectedShift.id,
        shiftLabel: selectedShift.label,
        requestedTime: formatTimeHHMM(new Date()),
        reason: trimmedReason,
      });
      setLateReason('');
    } catch (err) {
      setLateReqError(mapUserError(err, 'Gagal mengirim izin terlambat ke Manajer/HR.'));
    } finally {
      submittingLateReqRef.current = false;
      setSubmittingLateReq(false);
    }
  };

  const renderUnknownOffice = () => (
    <div className="absen-stage">
      <div className="absen-summary-box">
        <strong style={{ fontSize: '15px', color: 'var(--text-primary)' }}>
          QR Kantor Tidak Dikenali
        </strong>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          Silakan pindai ulang QR resmi kantor Anda (Tanah Lot 1, Tanah Lot 2, Sanur, Tanjung
          Benoa, KS Square, atau Semat). Jika sudah memindai QR yang benar, hubungi Manajer/HR
          untuk bantuan.
        </p>
      </div>
      <button
        type="button"
        className="btn btn-primary absen-submit-btn"
        onClick={() => {
          if (onRetryLoad) onRetryLoad();
          else window.location.reload();
        }}
      >
        Coba Lagi
      </button>
    </div>
  );

  const renderGeoSyncError = () =>
    geoSyncError ? (
      <div className="absen-error-banner" role="alert">
        <AlertTriangleIcon />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2>Pengaturan GPS Kantor Belum Termuat</h2>
          <p>
            Server meminta verifikasi GPS, tetapi data lokasi kantor belum termuat di perangkat
            ini. Muat ulang data, lalu periksa lokasi GPS kembali. Bila berlanjut, hubungi
            Manajer/HR.
          </p>
          <button
            type="button"
            className="btn absen-geo-refresh-btn"
            style={{ marginTop: '10px' }}
            onClick={() => {
              if (onRetryLoad) onRetryLoad();
              else window.location.reload();
            }}
          >
            Muat Ulang Data
          </button>
        </div>
      </div>
    ) : null;

  const renderLoginPrompt = () => (
    <form className="absen-form" onSubmit={handleLoginSubmit} noValidate>
      <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
        Masuk dengan akun karyawan Anda untuk mencatat check-in di <strong>{office.name}</strong>.
      </p>

      <div className="form-field">
        <label htmlFor="absen-login-email">Email Akun *</label>
        <input
          id="absen-login-email"
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="email"
          placeholder="nama@perusahaan.com"
          value={loginEmail}
          onChange={(e) => {
            setLoginEmail(e.target.value);
            setActionError('');
          }}
          aria-invalid={Boolean(actionError && !loginEmail.trim())}
          required
        />
      </div>

      <div className="form-field">
        <label htmlFor="absen-login-password">Password *</label>
        <div className="absen-password-wrap">
          <input
            id="absen-login-password"
            type={showLoginPassword ? 'text' : 'password'}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="current-password"
            placeholder="Masukkan password"
            value={loginPassword}
            onChange={(e) => {
              setLoginPassword(e.target.value);
              setActionError('');
            }}
            aria-invalid={Boolean(actionError && !loginPassword)}
            required
          />
          <button
            type="button"
            className="absen-password-toggle"
            onClick={() => setShowLoginPassword((value) => !value)}
            aria-label={showLoginPassword ? 'Sembunyikan password' : 'Tampilkan password'}
            aria-pressed={showLoginPassword}
          >
            <EyeIcon hidden={showLoginPassword} />
          </button>
        </div>
      </div>

      {actionError && (
        <div className="field-error" role="alert" style={{ marginBottom: '12px' }}>
          {actionError}
        </div>
      )}

      {displayAuthError && (
        <div className="field-error" role="alert" style={{ marginBottom: '12px' }}>
          {displayAuthError}
        </div>
      )}

      <button
        type="submit"
        className={`btn btn-primary absen-submit-btn${authSubmitting ? ' btn--loading' : ''}`}
        disabled={authSubmitting}
      >
        {authSubmitting ? 'Memproses...' : 'Masuk & Lanjutkan'}
      </button>
    </form>
  );

  const renderLoadingSkeleton = () => (
    <div className="absen-stage absen-skeleton" aria-busy="true">
      <div className="absen-skeleton-head">
        <span className="skeleton-bar" style={{ width: '48%', height: '20px' }} />
        <span className="skeleton-bar" style={{ width: '24%', height: '22px', borderRadius: '999px' }} />
      </div>

      <div className="absen-summary-box">
        <div className="absen-skeleton-row">
          <span className="skeleton-bar" style={{ width: '36%', height: '13px' }} />
          <span className="skeleton-bar" style={{ width: '44%', height: '13px' }} />
        </div>
        <div className="absen-skeleton-row">
          <span className="skeleton-bar" style={{ width: '28%', height: '13px' }} />
          <span className="skeleton-bar" style={{ width: '50%', height: '13px' }} />
        </div>
        <div className="absen-skeleton-row">
          <span className="skeleton-bar" style={{ width: '32%', height: '13px' }} />
          <span className="skeleton-bar" style={{ width: '38%', height: '13px' }} />
        </div>
      </div>

      <div className="skeleton-bar absen-skeleton-btn" />
      <p className="absen-skeleton-caption" role="status" aria-live="polite">
        Menyiapkan data absensi Anda...
      </p>
    </div>
  );

  const renderDeviceBlockedStage = () => {
    const matchingRequests = deviceRequests
      .filter(
        (req) =>
          req.employeeId === currentEmployee.id && req.requestedDeviceId === deviceId
      )
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const latestReq = matchingRequests[0] || null;
    const isPendingApproval = latestReq?.status === 'Menunggu';
    const isRejected = latestReq?.status === 'Ditolak';

    const registeredLabel =
      deviceState.trustedDeviceLabel ||
      currentEmployee.trustedDeviceLabel ||
      'Perangkat Sebelumnya';
    const isConflict = Boolean(deviceState.conflictEmployeeName);

    return (
      <div className="absen-stage">
        <div className="absen-error-banner" role="alert">
          <AlertTriangleIcon />
          <div>
            <h2>
              {isConflict
                ? 'Peringatan: Perangkat Sudah Terdaftar'
                : 'Peringatan: Perangkat Baru Terdeteksi'}
            </h2>
            <p>
              {isConflict ? (
                <>
                  Perangkat ini (<strong>{deviceLabel}</strong>) sudah terdaftar untuk akun{' '}
                  <strong>{deviceState.conflictEmployeeName}</strong>. Anda tidak bisa menggunakan
                  akun <strong>{currentEmployee.name}</strong> di perangkat ini tanpa izin
                  Manajer/HR.
                </>
              ) : (
                <>
                  Akun <strong>{currentEmployee.name}</strong> sudah terdaftar di perangkat lain (
                  <strong>{registeredLabel}</strong>). Anda tidak bisa menggunakan akun ini untuk
                  absensi di perangkat ini tanpa izin Manajer/HR.
                </>
              )}
            </p>
          </div>
        </div>

        <div className="absen-summary-box">
          <div className="absen-summary-row">
            <span>Nama Karyawan</span>
            <strong>{currentEmployee.name}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Perangkat Terdaftar</span>
            <strong>{currentEmployee.trustedDeviceId ? registeredLabel : 'Belum ada'}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Perangkat Saat Ini</span>
            <strong>{deviceLabel}</strong>
          </div>
        </div>

        {isPendingApproval ? (
          <div className="absen-summary-box">
            <div className="absen-stage-header" style={{ marginBottom: '4px' }}>
              <strong style={{ fontSize: '14px', color: 'var(--text-primary)' }}>
                Permintaan Izin Dikirim ke HR
              </strong>
              <StatusBadge status="Menunggu" />
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Alasan: &ldquo;{latestReq.reason}&rdquo;. Absensi akan otomatis terbuka setelah
              Manajer/HR menyetujui di menu <strong>HR</strong>.
            </p>
          </div>
        ) : (
          <form className="absen-form" onSubmit={handleSubmitDeviceRequest} noValidate>
            {isRejected && (
              <div className="absen-error-banner" style={{ marginBottom: '12px' }} role="alert">
                <AlertTriangleIcon />
                <div>
                  <h2>Pengajuan Sebelumnya Ditolak</h2>
                  <p>
                    {latestReq.decisionNote ||
                      'Manajer/HR menolak penggunaan perangkat ini. Hubungi atasan bila perlu.'}
                  </p>
                </div>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="absen-device-reason">
                Alasan Memakai Perangkat Ini (untuk Manajer/HR) *
              </label>
              <input
                id="absen-device-reason"
                type="text"
                placeholder="Contoh: Ganti HP baru / HP utama rusak"
                value={deviceReason}
                onChange={(e) => {
                  setDeviceReason(e.target.value);
                  setDeviceReqError('');
                }}
              />
              {deviceReqError && <div className="field-error">{deviceReqError}</div>}
            </div>

            <button
              type="submit"
              className={`btn btn-primary absen-submit-btn${submittingDeviceReq ? ' btn--loading' : ''}${
                !isOnline ? ' absen-submit-btn--locked' : ''
              }`}
              disabled={submittingDeviceReq || !isOnline}
            >
              {!isOnline
                ? 'Tidak Ada Koneksi'
                : submittingDeviceReq
                  ? 'Mengirim Izin...'
                  : 'Ajukan Izin ke Manajer/HR'}
            </button>
          </form>
        )}

        <p className="absen-device-note">
          Hubungi Manajer/HR jika Anda mengalami kendala perangkat saat absensi.
        </p>
      </div>
    );
  };

  const renderDeviceErrorStage = () => (
    <div className="absen-stage">
      <div className="absen-error-banner" role="alert">
        <AlertTriangleIcon />
        <div>
          <h2>Verifikasi Perangkat Gagal</h2>
          <p>
            {deviceState.errorMessage ||
              'Gagal memverifikasi perangkat. Periksa koneksi internet lalu coba lagi.'}
          </p>
        </div>
      </div>

      <div className="absen-summary-box">
        <div className="absen-summary-row">
          <span>Nama Karyawan</span>
          <strong>{currentEmployee.name}</strong>
        </div>
        <div className="absen-summary-row">
          <span>Perangkat Saat Ini</span>
          <strong>{deviceLabel}</strong>
        </div>
      </div>

      <button
        type="button"
        className="btn btn-primary absen-submit-btn"
        style={{ marginTop: '12px' }}
        onClick={handleRetryDeviceVerification}
      >
        Coba Lagi
      </button>

      <p className="absen-device-note">
        Jika kendala berlanjut, hubungi Manajer/HR untuk bantuan pengecekan perangkat.
      </p>
    </div>
  );

  const renderLoadErrorStage = () => (
    <div className="absen-stage">
      <div className="absen-error-banner" role="alert">
        <AlertTriangleIcon />
        <div>
          <h2>Gagal Memuat Data Absensi</h2>
          <p>
            {dataError
              ? mapUserError(dataError, dataError)
              : 'Terjadi kesalahan saat memuat data absensi. Periksa koneksi internet lalu coba lagi.'}
          </p>
        </div>
      </div>

      <button
        type="button"
        className="btn btn-primary absen-submit-btn"
        style={{ marginTop: '12px' }}
        onClick={onRetryLoad}
        disabled={!onRetryLoad}
      >
        Coba Lagi
      </button>

      <p className="absen-device-note">
        Jika kendala berlanjut, hubungi Manajer/HR untuk bantuan pengecekan data absensi.
      </p>
    </div>
  );

  const renderUnlinkedAccount = () => (
    <div className="absen-stage">
      <div className="absen-summary-box">
        <strong style={{ fontSize: '15px', color: 'var(--text-primary)' }}>
          Akun Belum Terhubung ke Profil Karyawan
        </strong>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          Akun <strong>{session?.user?.email || 'Anda'}</strong> belum terhubung ke profil
          karyawan di sistem. Hubungi Manajer/HR untuk menghubungkan profil karyawan Anda.
        </p>
      </div>
    </div>
  );

  const renderGeofenceStatus = () => {
    if (!isGeofenceRequired) return null;

    if (geoState.status === 'checking') {
      return (
        <div className="absen-geo-box absen-geo-box--checking" role="status" aria-live="polite">
          <div className="absen-geo-head">
            <span className="absen-geo-title">
              <MapPinIcon />
              <strong>Memeriksa Lokasi GPS...</strong>
            </span>
          </div>
          <span className="skeleton-bar" style={{ width: '78%', height: '12px' }} />
        </div>
      );
    }

    if (geoState.status === 'idle') {
      return (
        <div className="absen-geo-box absen-geo-box--checking" role="status" aria-live="polite">
          <div className="absen-geo-head">
            <span className="absen-geo-title">
              <MapPinIcon />
              <strong>Periksa Lokasi GPS</strong>
            </span>
          </div>
          <p className="absen-geo-meta">
            {geoState.message ||
              'Tekan tombol di bawah untuk memeriksa lokasi GPS perangkat Anda. Pastikan izin Lokasi aktif di browser.'}
          </p>
          <button
            type="button"
            className="btn btn-primary absen-geo-action-btn"
            onClick={checkOfficeLocation}
            disabled={submittingAction}
          >
            Periksa Lokasi Saya
          </button>
        </div>
      );
    }

    if (geoState.status === 'inside') {
      return (
        <div className="absen-geo-box absen-geo-box--ok" role="status" aria-live="polite">
          <div className="absen-geo-head">
            <span className="absen-geo-title">
              <MapPinIcon />
              <strong>Di Dalam Area Kantor</strong>
            </span>
            <button
              type="button"
              className="btn absen-geo-refresh-btn"
              onClick={checkOfficeLocation}
              disabled={submittingAction}
            >
              Perbarui Lokasi
            </button>
          </div>
          <p className="absen-geo-meta">
            Jarak {formatDistanceMeters(geoState.distanceMeters)} (batas {geoState.radiusMeters} m
            {geoState.accuracyMeters ? ` · akurasi GPS ±${geoState.accuracyMeters} m` : ''}).
          </p>
        </div>
      );
    }

    return (
      <div className="absen-error-banner absen-geo-error" role="alert">
        <MapPinIcon />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2>
            {geoState.reason === 'accuracy_too_low'
              ? 'Akurasi GPS Terlalu Rendah'
              : geoState.status === 'outside'
                ? 'Di Luar Radius Kantor'
                : 'Lokasi GPS Tidak Tersedia'}
          </h2>
          <p>
            {geoState.message}
            {geoState.status === 'outside' || geoState.reason === 'accuracy_too_low'
              ? ' Jika Anda sudah di area kantor, hubungi Manajer/HR.'
              : ''}
          </p>
          <button
            type="button"
            className="btn absen-geo-refresh-btn"
            style={{ marginTop: '10px' }}
            onClick={checkOfficeLocation}
            disabled={submittingAction}
          >
            Perbarui Lokasi
          </button>
        </div>
      </div>
    );
  };

  const renderCheckInForm = () => {
    const noActiveShifts = availableShifts.length === 0;
    const shiftAvailabilities = availableShifts.map((shift) => ({
      shift,
      availability: getCheckInAvailability(shift, now, office.id, officeShifts),
    }));
    const hasAnyOpenShift = shiftAvailabilities.some((item) => item.availability.canCheckIn);
    const allShiftsClosed = noActiveShifts || (availableShifts.length > 0 && !hasAnyOpenShift);

    const selectedShiftObj =
      office && shiftCode
        ? availableShifts.find((shift) => shift.id === shiftCode || shift.code === shiftCode) ||
          getShiftByCode(office.id, shiftCode, officeShifts, now)
        : null;
    const checkInAvailability = selectedShiftObj
      ? getCheckInAvailability(selectedShiftObj, now, office.id, officeShifts)
      : null;
    const isCheckInClosed = Boolean(checkInAvailability && !checkInAvailability.canCheckIn);
    const isWindowLocked = isCheckInClosed || allShiftsClosed;
    const isCheckInLocked =
      isWindowLocked ||
      !selectedShiftObj ||
      (isGeofenceRequired && geoState.status !== 'inside') ||
      !isOnline;
    const selectedCountdownMinutes =
      checkInAvailability?.reason === 'too_early'
        ? minutesUntilTime(now, checkInAvailability.openTime)
        : null;

    let officeClosedBanner = null;
    let officeClosedOpenTime = null;
    let officeClosedCountdownMinutes = null;
    if (noActiveShifts) {
      officeClosedBanner = {
        tone: 'waiting',
        title: 'Semua Shift Sedang Ditutup',
        message: `Saat ini tidak ada shift aktif yang dibuka di ${office.name}. Hubungi Manajer/HR bila ada perubahan jadwal.`,
      };
    } else if (allShiftsClosed && !selectedShiftObj) {
      const tooEarlyItems = shiftAvailabilities.filter(
        (item) => item.availability.reason === 'too_early' && item.availability.openTime
      );
      const nextOpenTimeRaw =
        tooEarlyItems.map((item) => item.availability.openTime).sort()[0] || null;
      const nextOpenTime = nextOpenTimeRaw?.replace(':', '.') || null;
      officeClosedOpenTime = nextOpenTimeRaw;
      officeClosedCountdownMinutes = minutesUntilTime(now, nextOpenTimeRaw);

      if (tooEarlyItems.length === shiftAvailabilities.length && nextOpenTime) {
        officeClosedBanner = {
          tone: 'waiting',
          title: 'Check-in Belum Dibuka',
          message: 'Shift paling awal belum memasuki jam check-in.',
        };
      } else if (tooEarlyItems.length > 0 && nextOpenTime) {
        officeClosedBanner = {
          tone: 'waiting',
          title: 'Di Luar Jam Check-in',
          message: 'Shift yang berjalan sudah tutup. Shift berikutnya segera dibuka.',
        };
      } else {
        officeClosedBanner = {
          tone: 'closed',
          title: 'Batas Waktu Check-in Sudah Tutup',
          message: `Semua shift di ${office.name} sudah melewati batas waktu check-in hari ini. Pilih shift Anda di bawah ini untuk mengajukan Izin Terlambat ke Manajer/HR.`,
        };
      }
    }

    const isClosedLate = checkInAvailability?.reason === 'closed';
    const isPendingLate = todayLateRequest?.status === 'Menunggu';
    const isRejectedLate = todayLateRequest?.status === 'Ditolak';
    const showLateSection = Boolean(onSubmitLateRequest && (isClosedLate || isPendingLate));

    return (
      <>
      <form className="absen-form" onSubmit={handleSubmitCheckIn} noValidate>
        <div className="absen-summary-box absen-summary-box--compact">
          <div className="absen-summary-row">
            <span>Nama Karyawan</span>
            <strong>{currentEmployee.name}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Divisi</span>
            <strong>{currentEmployee.division}</strong>
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="absen-shift-select">Shift ({office.name}) *</label>
          <select
            id="absen-shift-select"
            value={shiftCode}
            onChange={(e) => {
              setShiftCode(e.target.value);
              setErrors((prev) => ({ ...prev, shiftCode: undefined }));
              setActionError('');
            }}
          >
            <option value="">Pilih shift...</option>
            {shiftAvailabilities.map(({ shift, availability }) => {
              const statusSuffix = availability.canCheckIn
                ? ''
                : availability.reason === 'too_early'
                  ? ' · Belum buka'
                  : ' · Tutup';
              return (
                <option key={shift.id} value={shift.id}>
                  {`${shift.label}${statusSuffix}`}
                </option>
              );
            })}
          </select>
          <p className="absen-field-hint">
            Pilih shift kerja Anda. Label &ldquo;Belum buka&rdquo; atau &ldquo;Tutup&rdquo; menandakan di luar jam check-in.
          </p>
          {errors.shiftCode && (
            <div className="field-error" role="alert">
              {errors.shiftCode}
            </div>
          )}
        </div>

        {checkInAvailability ? (
          isCheckInClosed ? (
            <div
              className={
                checkInAvailability.reason === 'too_early' ||
                checkInAvailability.reason === 'inactive'
                  ? 'absen-warning-banner'
                  : 'absen-error-banner'
              }
              style={{ marginBottom: '12px' }}
              role="alert"
            >
              <ClockIcon />
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2>
                  {checkInAvailability.reason === 'too_early'
                    ? 'Waktu Check-in Belum Dibuka'
                    : checkInAvailability.reason === 'inactive'
                      ? 'Shift Sedang Ditutup'
                      : 'Batas Waktu Check-in Sudah Tutup'}
                </h2>
                <p>{checkInAvailability.message}</p>
                {selectedCountdownMinutes > 0 && (
                  <CountdownPill
                    text={`Dibuka dalam ${formatCountdownDuration(selectedCountdownMinutes)} · ${formatDisplayTime(checkInAvailability.openTime)} WITA`}
                  />
                )}
              </div>
            </div>
          ) : (
            <p
              className="absen-checkout-status"
              style={{ marginBottom: '12px' }}
              role="status"
              aria-live="polite"
            >
              {checkInAvailability.message}
            </p>
          )
        ) : (
          officeClosedBanner && (
            <div
              className={
                officeClosedBanner.tone === 'waiting'
                  ? 'absen-warning-banner'
                  : 'absen-error-banner'
              }
              style={{ marginBottom: '12px' }}
              role="alert"
            >
              <ClockIcon />
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2>{officeClosedBanner.title}</h2>
                <p>{officeClosedBanner.message}</p>
                {officeClosedCountdownMinutes > 0 && officeClosedOpenTime && (
                  <CountdownPill
                    text={`Dibuka dalam ${formatCountdownDuration(officeClosedCountdownMinutes)} · ${formatDisplayTime(officeClosedOpenTime)} WITA`}
                  />
                )}
              </div>
            </div>
          )
        )}

        {renderGeofenceStatus()}
        {renderGeoSyncError()}

        {actionError && (
          <div className="field-error" role="alert" style={{ marginTop: '10px', marginBottom: '4px' }}>
            {actionError}
          </div>
        )}

        <button
          type="submit"
          style={{ marginTop: '12px' }}
          className={`btn absen-submit-btn ${
            isCheckInLocked ? 'absen-submit-btn--locked' : 'btn-primary'
          }${submittingAction ? ' btn--loading' : ''}`}
          disabled={submittingAction || isCheckInLocked}
        >
          {!isOnline
            ? 'Tidak Ada Koneksi'
            : submittingAction
              ? 'Menyimpan...'
              : !selectedShiftObj && !allShiftsClosed
                ? 'Pilih shift terlebih dahulu'
                : isWindowLocked
                  ? 'Check-in (Terkunci)'
                  : isGeofenceRequired && geoState.status !== 'inside'
                    ? getGeoLockedButtonLabel(geoState)
                    : 'Check-in'}
        </button>
      </form>

      {showLateSection && (
        <div className="absen-late-box" role="region" aria-label="Pengajuan Izin Terlambat">
          {isPendingLate ? (
            <>
              <div className="absen-stage-header" style={{ marginBottom: '6px' }}>
                <strong style={{ fontSize: '14px', color: 'var(--text-primary)' }}>
                  Izin Terlambat Dikirim ke HR
                </strong>
                <StatusBadge status="Menunggu" />
              </div>
              <p className="absen-late-meta">
                <strong>{todayLateRequest.officeName || office.name}</strong> ·{' '}
                {todayLateRequest.shiftLabel || todayLateRequest.shiftCode} (ajuan{' '}
                {formatDisplayTime(todayLateRequest.requestedTime)} WITA)
              </p>
              <p className="absen-late-reason">Alasan: &ldquo;{todayLateRequest.reason}&rdquo;</p>
              <p className="absen-late-hint">
                Setelah disetujui Manajer/HR, absensi Anda otomatis tercatat{' '}
                <strong>Terlambat</strong> dan Anda dapat melakukan check-out dari halaman ini.
              </p>
              {onRetryLoad && (
                <button
                  type="button"
                  className="btn btn-sm absen-late-refresh-btn"
                  onClick={onRetryLoad}
                >
                  Muat Ulang Status
                </button>
              )}
            </>
          ) : (
            <form onSubmit={handleSubmitLateRequest} noValidate>
              <div className="absen-late-head">
                <strong>Ajukan Izin Terlambat</strong>
                <span className="absen-late-time">
                  Pengajuan {formatDisplayTime(formatTimeHHMM(now))} WITA
                </span>
              </div>
              <p className="absen-late-hint">
                Batas waktu check-in mandiri sudah lewat. Kirim pengajuan ini agar
                Manajer/HR dapat menyetujui dan mencatat status <strong>Terlambat</strong>.
              </p>

              {isRejectedLate && (
                <div className="absen-error-banner" style={{ marginBottom: '10px' }} role="alert">
                  <AlertTriangleIcon />
                  <div>
                    <h2>Pengajuan Sebelumnya Ditolak</h2>
                    <p>
                      {todayLateRequest.decisionNote ||
                        'Manajer/HR menolak pengajuan izin terlambat sebelumnya.'}
                    </p>
                  </div>
                </div>
              )}

              <div className="form-field" style={{ marginBottom: '10px' }}>
                <label htmlFor="absen-late-reason">Alasan Keterlambatan *</label>
                <textarea
                  id="absen-late-reason"
                  rows={2}
                  maxLength={300}
                  placeholder="Contoh: Ban bocor di jalan / macet parah"
                  value={lateReason}
                  onChange={(e) => {
                    setLateReason(e.target.value);
                    setLateReqError('');
                  }}
                />
                {lateReqError && <div className="field-error">{lateReqError}</div>}
              </div>

              <button
                type="submit"
                className={`btn btn-primary absen-submit-btn${submittingLateReq ? ' btn--loading' : ''}${
                  !isOnline ? ' absen-submit-btn--locked' : ''
                }`}
                disabled={submittingLateReq || !isOnline}
              >
                {!isOnline
                  ? 'Tidak Ada Koneksi'
                  : submittingLateReq
                    ? 'Mengirim Izin...'
                    : 'Ajukan Izin Terlambat'}
              </button>
            </form>
          )}
        </div>
      )}
      </>
    );
  };

  const renderCheckoutStage = () => {
    const targetOfficeId = todayRecord.officeId || office.id;
    const shiftObj = getShiftByCode(targetOfficeId, todayRecord.shiftId, officeShifts, now);
    const shiftDisplay = todayRecord.shiftLabel || shiftObj?.label || todayRecord.shiftId || '-';
    const availability = getCheckoutAvailability(
      shiftObj || todayRecord.shiftId,
      now,
      targetOfficeId,
      officeShifts
    );
    const checkoutCountdownMinutes =
      availability.reason === 'locked_until_time'
        ? minutesUntilTime(now, availability.unlockTime)
        : null;

    return (
      <div className="absen-stage">
        <div className="absen-success-banner" role="status" aria-live="polite">
          <CheckCircleIcon />
          <div>
            <h2>Check-in berhasil pukul {formatDisplayTime(todayRecord.checkInTime)}</h2>
            <p>Anda sudah tercatat hadir. Silakan check-out pada jam yang tersedia.</p>
          </div>
        </div>

        <div className="absen-stage-header">
          <div>
            <span className="absen-stage-eyebrow">Tahap Check-out</span>
            <h2 className="absen-stage-title">Anda Sudah Check-in</h2>
          </div>
          <StatusBadge status={todayRecord.status} text={todayRecord.status || 'Sudah Check-in'} />
        </div>

        <div className="absen-summary-box">
          <div className="absen-summary-row">
            <span>Nama Karyawan</span>
            <strong>{todayRecord.employeeName}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Lokasi Kantor</span>
            <strong>{todayRecord.office || office.name}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Tanggal</span>
            <strong>{formatFullDateId(todayRecord.date)}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Shift</span>
            <strong>{shiftDisplay}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Jam Check-in</span>
            <strong>{formatDisplayTime(todayRecord.checkInTime)}</strong>
          </div>
        </div>

        {renderGeofenceStatus()}
        {renderGeoSyncError()}

        {actionError && (
          <div className="field-error" role="alert">
            {actionError}
          </div>
        )}

        <div className="absen-checkout-actions">
          <button
            type="button"
            disabled={
              !isOnline ||
              !availability.canCheckout ||
              submittingAction ||
              (isGeofenceRequired && geoState.status !== 'inside')
            }
            className={`btn absen-checkout-btn ${
              isOnline &&
              availability.canCheckout &&
              (!isGeofenceRequired || geoState.status === 'inside')
                ? 'absen-checkout-btn--ready'
                : 'absen-checkout-btn--locked'
            }${submittingAction ? ' btn--loading' : ''}`}
            onClick={handleCheckOutClick}
          >
            {!isOnline
              ? 'Tidak Ada Koneksi'
              : submittingAction
                ? 'Menyimpan...'
                : !availability.canCheckout
                  ? availability.reason === 'closed'
                    ? 'Check-out (Sudah Tutup)'
                    : 'Check-out (Belum Dibuka)'
                  : isGeofenceRequired && geoState.status !== 'inside'
                    ? getGeoLockedButtonLabel(geoState)
                    : 'Check-out Sekarang'}
          </button>

          <p className="absen-checkout-status" role="status" aria-live="polite">
            {availability.message}
          </p>
          {checkoutCountdownMinutes > 0 && (
            <CountdownPill
              text={`Terbuka dalam ${formatCountdownDuration(checkoutCountdownMinutes)} · ${formatDisplayTime(availability.unlockTime)} WITA`}
            />
          )}
        </div>
      </div>
    );
  };

  const renderCompletedStage = () => {
    const targetOfficeId = todayRecord.officeId || office.id;
    const shiftObj = getShiftByCode(targetOfficeId, todayRecord.shiftId, officeShifts, now);
    const shiftDisplay = todayRecord.shiftLabel || shiftObj?.label || todayRecord.shiftId || '-';

    return (
      <div className="absen-stage">
        <div className="absen-success-banner" role="status" aria-live="polite">
          <CheckCircleIcon />
          <div>
            <h2>Check-out Berhasil Dicatat</h2>
            <p>Terima kasih, absensi hari ini telah lengkap.</p>
          </div>
        </div>

        <div className="absen-summary-box">
          <div className="absen-summary-row">
            <span>Nama Karyawan</span>
            <strong>{todayRecord.employeeName}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Kantor</span>
            <strong>{todayRecord.office || office.name}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Shift</span>
            <strong>{shiftDisplay}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Tanggal</span>
            <strong>{formatFullDateId(todayRecord.date)}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Waktu Check-in</span>
            <strong>{formatDisplayTime(todayRecord.checkInTime)}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Waktu Check-out</span>
            <strong>{formatDisplayTime(todayRecord.checkOutTime)}</strong>
          </div>
        </div>
      </div>
    );
  };

  const renderOfficeMismatchError = () => {
    const targetOfficeId = todayRecord.officeId || office.id;
    const shiftObj = getShiftByCode(targetOfficeId, todayRecord.shiftId, officeShifts, now);
    const shiftDisplay = todayRecord.shiftLabel || shiftObj?.label || todayRecord.shiftId || '-';

    return (
      <div className="absen-stage">
        <div className="absen-error-banner" role="alert">
          <AlertTriangleIcon />
          <div>
            <h2>Absensi Ditolak — Kantor Tidak Sesuai</h2>
            <p>
              {todayRecord.checkOutTime ? (
                <>
                  Absensi Anda hari ini sudah lengkap di <strong>{recordedOfficeName}</strong>.
                  Tidak dapat mencatat absensi lagi melalui QR <strong>{office.name}</strong> pada
                  tanggal yang sama.
                </>
              ) : (
                <>
                  Anda sudah check-in hari ini di <strong>{recordedOfficeName}</strong>. Tidak
                  dapat check-in ulang atau check-out melalui QR <strong>{office.name}</strong>.
                  Silakan scan QR di <strong>{recordedOfficeName}</strong> untuk check-out.
                </>
              )}
            </p>
          </div>
        </div>

        <div className="absen-summary-box">
          <div className="absen-summary-row">
            <span>Nama Karyawan</span>
            <strong>{todayRecord.employeeName}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Kantor Tercatat</span>
            <strong>{recordedOfficeName}</strong>
          </div>
          <div className="absen-summary-row">
            <span>QR Dipindai</span>
            <strong>{office.name}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Shift</span>
            <strong>{shiftDisplay}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Tanggal</span>
            <strong>{formatFullDateId(todayRecord.date)}</strong>
          </div>
          <div className="absen-summary-row">
            <span>Jam Check-in</span>
            <strong>{formatDisplayTime(todayRecord.checkInTime)}</strong>
          </div>
          {todayRecord.checkOutTime && (
            <div className="absen-summary-row">
              <span>Jam Check-out</span>
              <strong>{formatDisplayTime(todayRecord.checkOutTime)}</strong>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <main className="absen-shell">
      <section className="absen-card" aria-label="Halaman absensi karyawan">
        {inAppBrowserName && (
          <div className="inapp-browser-banner" role="status">
            <p>
              Anda membuka halaman ini dari {inAppBrowserName}. Agar izin lokasi dan sesi login
              tersimpan, buka link ini di{' '}
              {deviceOS === 'iPhone' || deviceOS === 'iPad' ? 'Safari' : 'Chrome'} melalui menu{' '}
              {deviceOS === 'iPhone' || deviceOS === 'iPad' ? 'Bagikan' : '⋮'} &gt; Buka di Browser.
            </p>
            <button type="button" className="btn btn-sm inapp-copy-btn" onClick={handleCopyAbsenLink}>
              {linkCopied ? 'Link Tersalin' : 'Salin Link Absensi'}
            </button>
          </div>
        )}

        {!isOnline && (
          <div className="offline-banner absen-offline-banner" role="status">
            Koneksi terputus. Sambungkan internet sebelum melanjutkan absensi.
          </div>
        )}

        <div className="absen-office-banner">
          <div className="absen-office-kicker">
            <span className="absen-office-dot" aria-hidden="true" />
            <span>Kantor Sesuai QR</span>
          </div>
          <h1>{office ? office.name : 'Lokasi Belum Terdeteksi'}</h1>
        </div>

        <div className="absen-meta-row">
          <span className="absen-meta-item absen-meta-date">
            <CalendarIcon />
            <span>{formatFullDateId(todayIso)}</span>
          </span>
          <span className="absen-meta-item absen-meta-clock absen-live-clock">
            <ClockIcon />
            <strong>{formatDisplayTime(formatTimeHHMM(now))} WITA</strong>
          </span>
        </div>

        {!office
          ? isLoading
            ? renderLoadingSkeleton()
            : renderUnknownOffice()
          : isLoading || (session && currentEmployee && deviceState.status === 'checking')
            ? renderLoadingSkeleton()
            : !session
              ? renderLoginPrompt()
              : !currentEmployee && dataError
                ? renderLoadErrorStage()
                : !currentEmployee
                  ? renderUnlinkedAccount()
                : deviceState.status === 'error'
                  ? renderDeviceErrorStage()
                  : isDeviceBlocked
                    ? renderDeviceBlockedStage()
                    : isDifferentOfficeToday
                      ? renderOfficeMismatchError()
                      : todayRecord && todayRecord.checkOutTime
                        ? renderCompletedStage()
                        : todayRecord
                          ? renderCheckoutStage()
                          : renderCheckInForm()}

        {session && !isLoading && deviceState.status !== 'checking' && (
          <footer className="absen-footer">
            <div style={{ display: 'flex', gap: '8px', width: '100%', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm absen-dashboard-btn"
                style={{ flex: 1 }}
                onClick={onOpenDashboard}
              >
                Buka Dashboard
              </button>
              {session && onSignOut && (
                <button
                  type="button"
                  className="btn btn-sm absen-dashboard-btn"
                  style={{ flex: 1 }}
                  onClick={onSignOut}
                >
                  Keluar
                </button>
              )}
            </div>
          </footer>
        )}
      </section>
    </main>
  );
}
