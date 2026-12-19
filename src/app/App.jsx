import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '../components/layout/AppShell.jsx';
import { CheckCircleIcon } from '../components/common/Icons.jsx';
import {
  changeOwnPasswordInDb,
  createDeviceChangeRequestInDb,
  createEmployeeWithAccountInDb,
  createLeaveRequestInDb,
  createPasswordChangeRequestInDb,
  decideDeviceChangeRequestInDb,
  decideLeaveRequestInDb,
  decidePasswordChangeRequestInDb,
  fetchAttendanceRecords,
  fetchDeviceChangeRequests,
  fetchEmployees,
  fetchLeaveRequests,
  fetchOfficesAndShifts,
  fetchPasswordChangeRequests,
  fetchUserProfile,
  getSession,
  onAuthStateChange,
  recordQrCheckInToDb,
  recordQrCheckOutToDb,
  saveEmployeeToDb,
  signInWithPassword,
  signOut,
  subscribeToWorkspaceChanges,
  updateOfficeLocationInDb,
  upsertAttendanceRecordToDb,
  verifyOrRegisterTrustedDeviceInDb,
} from '../services/supabaseRepository.js';
import { getRecapPeriodRange, getTodayIso } from '../services/attendanceService.js';
import { isSupabaseConfigured, supabaseConfigError } from '../utils/supabase.js';
import DashboardPage from '../features/dashboard/DashboardPage.jsx';
import EmployeeDashboardPage from '../features/dashboard/EmployeeDashboardPage.jsx';
import EmployeePage from '../features/employees/EmployeePage.jsx';
import EmployeeProfile from '../features/employees/EmployeeProfile.jsx';
import LeaveRequestModal from '../features/employees/LeaveRequestModal.jsx';
import ApprovalsPage from '../features/approvals/ApprovalsPage.jsx';
import AbsenPage from '../features/absen/AbsenPage.jsx';
import { DEVICE_BINDING_ENABLED } from '../features/absen/deviceUtils.js';
import { OFFICE_LIST } from '../features/absen/shiftConfig.js';
import LoginPage from '../features/auth/LoginPage.jsx';

function belongsToScopedEmployee(profile, row, field) {
  if (profile?.role !== 'employee') return true;
  const ownId = profile.employeeId || null;
  if (!ownId) return false;
  return row?.[field] === ownId;
}

function removeById(prev, id) {
  if (!id) return prev;
  return prev.filter((item) => item.id !== id);
}

function upsertEmployeeRow(prev, row) {
  const exists = prev.some((emp) => emp.id === row.id);
  const next = exists ? prev.map((emp) => (emp.id === row.id ? row : emp)) : [...prev, row];
  return [...next].sort((a, b) => a.name.localeCompare(b.name));
}

function sortAttendanceDesc(rows) {
  return [...rows].sort((a, b) => {
    const dateCompare = String(b.date || '').localeCompare(String(a.date || ''));
    if (dateCompare !== 0) return dateCompare;
    return String(b.checkInTime || '').localeCompare(String(a.checkInTime || ''));
  });
}

function upsertAttendanceRow(prev, row) {
  const filtered = prev.filter(
    (item) =>
      item.id !== row.id && !(item.employeeId === row.employeeId && item.date === row.date)
  );
  return sortAttendanceDesc([row, ...filtered]);
}

function mergeAttendanceRows(prev, incoming) {
  if (!Array.isArray(incoming) || incoming.length === 0) return prev;
  const map = new Map();
  const makeKey = (item) =>
    item.employeeId && item.date ? `${item.employeeId}:${item.date}` : `id:${item.id}`;
  prev.forEach((item) => map.set(makeKey(item), item));
  incoming.forEach((item) => map.set(makeKey(item), item));
  return sortAttendanceDesc(Array.from(map.values()));
}

function upsertByIdSortedDesc(prev, row) {
  const filtered = prev.filter((item) => item.id !== row.id);
  return [row, ...filtered].sort((a, b) =>
    String(b.createdAt || b.submittedAt || '').localeCompare(
      String(a.createdAt || a.submittedAt || '')
    )
  );
}

function getStandaloneRoute(
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/'
) {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/absen') return 'absen';
  return null;
}

function scopeEmployeeRows(profile, rows, field) {
  if (profile?.role !== 'employee') return rows;
  const ownId = profile.employeeId || null;
  if (!ownId) return [];
  return rows.filter((row) => row?.[field] === ownId);
}

function scopeEmployeeWorkspace(profile, data) {
  return {
    employees: scopeEmployeeRows(profile, data.employees, 'id'),
    attendanceRecords: scopeEmployeeRows(profile, data.attendanceRecords, 'employeeId'),
    requests: scopeEmployeeRows(profile, data.requests, 'employeeId'),
    deviceRequests: scopeEmployeeRows(profile, data.deviceRequests, 'employeeId'),
    passwordRequests: scopeEmployeeRows(profile, data.passwordRequests, 'employeeId'),
  };
}

export default function App() {
  const [standaloneRoute, setStandaloneRoute] = useState(() => getStandaloneRoute());
  const [activePage, setActivePage] = useState('dashboard');

  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(() => isSupabaseConfigured);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [userProfile, setUserProfile] = useState(null);
  const userProfileRef = useRef(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileLoadedForUserId, setProfileLoadedForUserId] = useState(null);
  const [workspaceLoadedKey, setWorkspaceLoadedKey] = useState(null);

  const loadedAttendancePeriodsRef = useRef(new Set());
  const loadingAttendancePeriodsRef = useRef(new Map());
  const attendanceRecordsRef = useRef([]);
  const officesLoadedAuthModeRef = useRef(null);

  const [offices, setOffices] = useState(OFFICE_LIST);
  const [officeShifts, setOfficeShifts] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [requests, setRequests] = useState([]);
  const [deviceRequests, setDeviceRequests] = useState([]);
  const [passwordRequests, setPasswordRequests] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [profileRetryToken, setProfileRetryToken] = useState(0);
  const [toastMessage, setToastMessage] = useState('');
  const [isMyLeaveModalOpen, setIsMyLeaveModalOpen] = useState(false);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const timer = setTimeout(() => setToastMessage(''), 3600);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    const handlePopState = () => {
      setStandaloneRoute(getStandaloneRoute());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateToPath = (path) => {
    window.history.pushState({}, '', path);
    setStandaloneRoute(getStandaloneRoute(path));
  };

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthLoading(false);
      return undefined;
    }

    let active = true;

    getSession()
      .then((initialSession) => {
        if (!active) return;
        setSession(initialSession);
        setAuthLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setAuthError(err?.message || 'Gagal memeriksa sesi login.');
        setAuthLoading(false);
      });

    fetchOfficesAndShifts()
      .then(({ offices: dbOffices, shifts: dbShifts, authMode }) => {
        if (!active) return;
        if (dbOffices.length > 0) setOffices(dbOffices);
        setOfficeShifts(dbShifts);
        officesLoadedAuthModeRef.current = authMode;
      })
      .catch(() => {
        // Fallback memakai OFFICE_LIST lokal hingga tabel offices tersedia di Supabase
      });

    const unsubscribe = onAuthStateChange((nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setAuthLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    attendanceRecordsRef.current = attendanceRecords;
  }, [attendanceRecords]);

  const loadAbsenData = useCallback(async (profile, targetUserId = null) => {
    setDataLoading(true);
    setDataError('');
    try {
      const todayIso = getTodayIso();
      const empId = profile?.employeeId || null;
      const needsCatalog = officesLoadedAuthModeRef.current !== 'auth';

      loadedAttendancePeriodsRef.current.clear();
      loadingAttendancePeriodsRef.current.clear();

      const [dbEmployees, dbAttendance, dbDeviceRequests, dbCatalog] = await Promise.all([
        empId ? fetchEmployees({ employeeId: empId }) : Promise.resolve([]),
        empId
          ? fetchAttendanceRecords({ startDate: todayIso, endDate: todayIso, employeeId: empId })
          : Promise.resolve([]),
        empId ? fetchDeviceChangeRequests({ employeeId: empId }) : Promise.resolve([]),
        needsCatalog ? fetchOfficesAndShifts() : Promise.resolve(null),
      ]);

      setEmployees(dbEmployees);
      attendanceRecordsRef.current = dbAttendance;
      setAttendanceRecords(dbAttendance);
      setRequests([]);
      setDeviceRequests(dbDeviceRequests);
      setPasswordRequests([]);
      if (dbCatalog) {
        if (dbCatalog.offices.length > 0) setOffices(dbCatalog.offices);
        setOfficeShifts(dbCatalog.shifts);
        officesLoadedAuthModeRef.current = dbCatalog.authMode;
      }
    } catch (err) {
      setDataError(err?.message || 'Gagal memuat data absensi dari Supabase.');
    } finally {
      setDataLoading(false);
      if (targetUserId) {
        setWorkspaceLoadedKey(`${targetUserId}:absen`);
      }
    }
  }, []);

  const loadWorkspaceData = useCallback(
    async (profile = userProfileRef.current, targetUserId = null) => {
      setDataLoading(true);
      setDataError('');
      try {
        const currentRange = getRecapPeriodRange(getTodayIso());
        const isEmployee = profile?.role === 'employee';
        const scopedEmployeeId = isEmployee ? profile.employeeId : undefined;
        const canFetchAttendance = !isEmployee || Boolean(scopedEmployeeId);
        const needsCatalog = officesLoadedAuthModeRef.current !== 'auth';

        loadedAttendancePeriodsRef.current.clear();
        loadingAttendancePeriodsRef.current.clear();

        const [
          dbEmployees,
          dbAttendance,
          dbRequests,
          dbDeviceRequests,
          dbPasswordRequests,
          dbCatalog,
        ] = await Promise.all([
          fetchEmployees(),
          canFetchAttendance
            ? fetchAttendanceRecords({
                startDate: currentRange.startIso,
                endDate: currentRange.endIso,
                employeeId: scopedEmployeeId,
              })
            : Promise.resolve([]),
          fetchLeaveRequests(),
          fetchDeviceChangeRequests(),
          fetchPasswordChangeRequests(),
          needsCatalog ? fetchOfficesAndShifts() : Promise.resolve(null),
        ]);

        const scoped = scopeEmployeeWorkspace(profile, {
          employees: dbEmployees,
          attendanceRecords: dbAttendance,
          requests: dbRequests,
          deviceRequests: dbDeviceRequests,
          passwordRequests: dbPasswordRequests,
        });

        setEmployees(scoped.employees);
        attendanceRecordsRef.current = scoped.attendanceRecords;
        setAttendanceRecords(scoped.attendanceRecords);
        loadedAttendancePeriodsRef.current.add(currentRange.startIso);
        setRequests(scoped.requests);
        setDeviceRequests(scoped.deviceRequests);
        setPasswordRequests(scoped.passwordRequests);
        if (dbCatalog) {
          if (dbCatalog.offices.length > 0) setOffices(dbCatalog.offices);
          setOfficeShifts(dbCatalog.shifts);
          officesLoadedAuthModeRef.current = dbCatalog.authMode;
        }
      } catch (err) {
        setDataError(err?.message || 'Gagal memuat data dari Supabase.');
      } finally {
        setDataLoading(false);
        if (targetUserId) {
          setWorkspaceLoadedKey(`${targetUserId}:full`);
        }
      }
    },
    []
  );

  const ensureAttendancePeriodLoaded = useCallback(async (periodStartIso) => {
    if (!periodStartIso) return attendanceRecordsRef.current;
    const { startIso, endIso } = getRecapPeriodRange(periodStartIso);
    if (loadedAttendancePeriodsRef.current.has(startIso)) {
      return attendanceRecordsRef.current;
    }
    if (loadingAttendancePeriodsRef.current.has(startIso)) {
      return loadingAttendancePeriodsRef.current.get(startIso);
    }

    const profile = userProfileRef.current;
    if (!profile) return attendanceRecordsRef.current;
    if (profile.role === 'employee' && !profile.employeeId) {
      loadedAttendancePeriodsRef.current.add(startIso);
      return attendanceRecordsRef.current;
    }

    const scopedEmployeeId = profile.role === 'employee' ? profile.employeeId : undefined;
    const promise = fetchAttendanceRecords({
      startDate: startIso,
      endDate: endIso,
      employeeId: scopedEmployeeId,
    })
      .then((rows) => {
        const scopedRows = scopeEmployeeRows(profile, rows, 'employeeId');
        const nextMerged = mergeAttendanceRows(attendanceRecordsRef.current, scopedRows);
        attendanceRecordsRef.current = nextMerged;
        setAttendanceRecords((prev) => {
          const merged = mergeAttendanceRows(prev, scopedRows);
          attendanceRecordsRef.current = merged;
          return merged;
        });
        loadedAttendancePeriodsRef.current.add(startIso);
        return nextMerged;
      })
      .finally(() => {
        loadingAttendancePeriodsRef.current.delete(startIso);
      });

    loadingAttendancePeriodsRef.current.set(startIso, promise);
    return promise;
  }, []);

  useEffect(() => {
    const userId = session?.user?.id || null;
    const isAbsenRoute = standaloneRoute === 'absen';
    const expectedKey = userId ? `${userId}:${isAbsenRoute ? 'absen' : 'full'}` : null;

    if (!isSupabaseConfigured || !userId) {
      userProfileRef.current = null;
      loadedAttendancePeriodsRef.current.clear();
      loadingAttendancePeriodsRef.current.clear();
      attendanceRecordsRef.current = [];
      officesLoadedAuthModeRef.current = null;
      setUserProfile(null);
      setEmployees([]);
      setAttendanceRecords([]);
      setRequests([]);
      setDeviceRequests([]);
      setPasswordRequests([]);
      setProfileLoading(false);
      setProfileLoadedForUserId(null);
      setWorkspaceLoadedKey(null);
      return undefined;
    }

    let active = true;
    setProfileLoading(true);
    setDataError('');

    fetchUserProfile(userId)
      .then((profile) => {
        if (!active) return;
        userProfileRef.current = profile;
        setUserProfile(profile);
        setProfileLoadedForUserId(userId);
        if (profile) {
          if (isAbsenRoute) {
            loadAbsenData(profile, userId);
          } else {
            loadWorkspaceData(profile, userId);
          }
        } else {
          setWorkspaceLoadedKey(expectedKey);
        }
        setProfileLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        userProfileRef.current = null;
        setProfileLoadedForUserId(userId);
        setWorkspaceLoadedKey(expectedKey);
        setProfileLoading(false);
        setDataError(err?.message || 'Gagal memuat profil akun.');
      });

    if (isAbsenRoute) {
      return () => {
        active = false;
      };
    }

    const fallbackTimers = new Map();
    const pendingHiddenFallbacks = new Map();

    const scheduleTableFallback = (tableKey, fetcher) => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        pendingHiddenFallbacks.set(tableKey, fetcher);
        return;
      }
      if (fallbackTimers.has(tableKey)) {
        clearTimeout(fallbackTimers.get(tableKey));
      }
      const timer = setTimeout(() => {
        fallbackTimers.delete(tableKey);
        if (!active) return;
        fetcher().catch(() => {});
      }, 1200);
      fallbackTimers.set(tableKey, timer);
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      if (pendingHiddenFallbacks.size === 0) return;
      const entries = Array.from(pendingHiddenFallbacks.entries());
      pendingHiddenFallbacks.clear();
      entries.forEach(([key, fetcher]) => scheduleTableFallback(key, fetcher));
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    const unsubscribeRealtime = subscribeToWorkspaceChanges({
      onEmployeesChange: (event) => {
        if (event?.eventType === 'DELETE' && event.oldId) {
          setEmployees((prev) => removeById(prev, event.oldId));
          return;
        }
        if (event?.record) {
          if (!belongsToScopedEmployee(userProfileRef.current, event.record, 'id')) return;
          setEmployees((prev) => upsertEmployeeRow(prev, event.record));
          return;
        }
        scheduleTableFallback('employees', () =>
          fetchEmployees().then((rows) =>
            setEmployees(scopeEmployeeRows(userProfileRef.current, rows, 'id'))
          )
        );
      },
      onAttendanceChange: (event) => {
        if (event?.eventType === 'DELETE' && event.oldId) {
          setAttendanceRecords((prev) => removeById(prev, event.oldId));
          return;
        }
        if (event?.record) {
          if (!belongsToScopedEmployee(userProfileRef.current, event.record, 'employeeId')) return;
          setAttendanceRecords((prev) => upsertAttendanceRow(prev, event.record));
          return;
        }
        scheduleTableFallback('attendance_records', () => {
          const profile = userProfileRef.current;
          if (profile?.role === 'employee' && !profile.employeeId) return Promise.resolve();
          const currentRange = getRecapPeriodRange(getTodayIso());
          return fetchAttendanceRecords({
            startDate: currentRange.startIso,
            endDate: currentRange.endIso,
            employeeId: profile?.role === 'employee' ? profile.employeeId : undefined,
          }).then((rows) => {
            const scopedRows = scopeEmployeeRows(profile, rows, 'employeeId');
            setAttendanceRecords((prev) => mergeAttendanceRows(prev, scopedRows));
          });
        });
      },
      onRequestsChange: (event) => {
        if (event?.eventType === 'DELETE' && event.oldId) {
          setRequests((prev) => removeById(prev, event.oldId));
          return;
        }
        if (event?.record) {
          if (!belongsToScopedEmployee(userProfileRef.current, event.record, 'employeeId')) return;
          setRequests((prev) => upsertByIdSortedDesc(prev, event.record));
          return;
        }
        scheduleTableFallback('leave_requests', () =>
          fetchLeaveRequests().then((rows) =>
            setRequests(scopeEmployeeRows(userProfileRef.current, rows, 'employeeId'))
          )
        );
      },
      onDeviceRequestsChange: (event) => {
        if (event?.eventType === 'DELETE' && event.oldId) {
          setDeviceRequests((prev) => removeById(prev, event.oldId));
          return;
        }
        if (event?.record) {
          if (!belongsToScopedEmployee(userProfileRef.current, event.record, 'employeeId')) return;
          setDeviceRequests((prev) => upsertByIdSortedDesc(prev, event.record));
          return;
        }
        scheduleTableFallback('device_change_requests', () =>
          fetchDeviceChangeRequests().then((rows) =>
            setDeviceRequests(scopeEmployeeRows(userProfileRef.current, rows, 'employeeId'))
          )
        );
      },
      onPasswordRequestsChange: (event) => {
        if (event?.eventType === 'DELETE' && event.oldId) {
          setPasswordRequests((prev) => removeById(prev, event.oldId));
          return;
        }
        if (event?.record) {
          if (!belongsToScopedEmployee(userProfileRef.current, event.record, 'employeeId')) return;
          setPasswordRequests((prev) => upsertByIdSortedDesc(prev, event.record));
          return;
        }
        scheduleTableFallback('password_change_requests', () =>
          fetchPasswordChangeRequests().then((rows) =>
            setPasswordRequests(scopeEmployeeRows(userProfileRef.current, rows, 'employeeId'))
          )
        );
      },
    });

    return () => {
      active = false;
      unsubscribeRealtime();
      fallbackTimers.forEach((timer) => clearTimeout(timer));
      fallbackTimers.clear();
      pendingHiddenFallbacks.clear();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [session?.user?.id, standaloneRoute, loadAbsenData, loadWorkspaceData, profileRetryToken]);

  useEffect(() => {
    if (
      session &&
      typeof window !== 'undefined' &&
      /^\/login\/?$/.test(window.location.pathname)
    ) {
      window.history.replaceState({}, '', '/');
    }
  }, [session]);

  const handleLogin = async ({ email, password }) => {
    setAuthSubmitting(true);
    setAuthError('');
    try {
      await signInWithPassword(email, password);
      setActivePage('dashboard');
    } catch (err) {
      setAuthError(err?.message || 'Email atau password tidak valid.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleRetryAbsenLoad = useCallback(() => {
    setProfileRetryToken((n) => n + 1);
  }, []);

  const handleSignOut = async () => {
    try {
      await signOut();
      setUserProfile(null);
      setActivePage('dashboard');
    } catch (err) {
      showToast(err?.message || 'Gagal keluar dari sesi.');
    }
  };

  const handleSaveEmployee = async (employeeData) => {
    try {
      let savedEmployee;
      let createdAccount = null;

      if (!employeeData.id && employeeData.createAccount) {
        const result = await createEmployeeWithAccountInDb(employeeData);
        savedEmployee = result.employee;
        createdAccount = result.account;
      } else {
        savedEmployee = await saveEmployeeToDb(employeeData);
      }

      setEmployees((prev) => {
        const exists = prev.some((emp) => emp.id === savedEmployee.id);
        if (exists) {
          return prev.map((emp) => (emp.id === savedEmployee.id ? savedEmployee : emp));
        }
        return [...prev, savedEmployee].sort((a, b) => a.name.localeCompare(b.name));
      });

      if (createdAccount) {
        showToast(
          `Karyawan ${savedEmployee.name} & akun login (${createdAccount.email}) berhasil dibuat.`
        );
      } else {
        showToast(
          employeeData.id
            ? `Profil ${savedEmployee.name} berhasil diperbarui.`
            : `Karyawan ${savedEmployee.name} berhasil ditambahkan.`
        );
      }
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan data karyawan.');
      throw err;
    }
  };

  const handleSaveAttendance = async (record) => {
    try {
      const saved = await upsertAttendanceRecordToDb({
        ...record,
        source: record.source || 'manual',
      });
      setAttendanceRecords((prev) => {
        const filtered = prev.filter(
          (item) => !(item.employeeId === saved.employeeId && item.date === saved.date)
        );
        return [saved, ...filtered];
      });
      showToast(`Absensi ${saved.employeeName} (${saved.status}) berhasil disimpan.`);
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan catatan absensi.');
    }
  };

  const handleQrCheckIn = async ({ officeId, shiftCode, coords, deviceId }) => {
    try {
      const saved = await recordQrCheckInToDb({
        officeId,
        shiftId: shiftCode,
        coords,
        deviceId,
      });

      setAttendanceRecords((prev) => {
        const filtered = prev.filter(
          (item) => !(item.employeeId === saved.employeeId && item.date === saved.date)
        );
        return [saved, ...filtered];
      });
    } catch (err) {
      if (standaloneRoute === 'absen') {
        loadAbsenData(userProfileRef.current).catch(() => {});
      } else {
        loadWorkspaceData(userProfileRef.current).catch(() => {});
      }
      throw err;
    }
  };

  const handleQrCheckOut = async ({ officeId, coords, deviceId }) => {
    try {
      const saved = await recordQrCheckOutToDb({
        officeId,
        coords,
        deviceId,
      });

      setAttendanceRecords((prev) =>
        prev.map((item) =>
          item.id === saved.id ||
          (item.employeeId === saved.employeeId && item.date === saved.date)
            ? saved
            : item
        )
      );
    } catch (err) {
      if (standaloneRoute === 'absen') {
        loadAbsenData(userProfileRef.current).catch(() => {});
      } else {
        loadWorkspaceData(userProfileRef.current).catch(() => {});
      }
      throw err;
    }
  };

  const handleVerifyOrRegisterDevice = useCallback(
    async ({ deviceId, deviceLabel }) => {
      const result = await verifyOrRegisterTrustedDeviceInDb({ deviceId, deviceLabel });
      if (result.status === 'registered' && userProfile?.employeeId) {
        setEmployees((prev) =>
          prev.map((emp) =>
            emp.id === userProfile.employeeId
              ? {
                  ...emp,
                  trustedDeviceId: result.trustedDeviceId || deviceId,
                  trustedDeviceLabel: result.trustedDeviceLabel || deviceLabel,
                }
              : emp
          )
        );
      }
      return result;
    },
    [userProfile?.employeeId]
  );

  const handleCreateDeviceChangeRequest = async (payload) => {
    try {
      const created = await createDeviceChangeRequestInDb(payload);
      setDeviceRequests((prev) => {
        const exists = prev.some((item) => item.id === created.id);
        return exists ? prev : [created, ...prev];
      });
      showToast('Permintaan izin perangkat baru dikirim ke Manajer/HR.');
      return created;
    } catch (err) {
      showToast(err?.message || 'Gagal mengirim izin perangkat baru.');
      throw err;
    }
  };

  const handleDeviceRequestDecision = async (requestId, nextStatus, decisionNote) => {
    // Jangan mutasi trusted_device_* selagi Device Binding nonaktif.
    if (!DEVICE_BINDING_ENABLED) return;
    try {
      const { request: updatedReq, updatedEmployee, clearedEmployeeId } =
        await decideDeviceChangeRequestInDb({
          requestId,
          nextStatus,
          decisionNote,
        });

      setDeviceRequests((prev) => prev.map((req) => (req.id === requestId ? updatedReq : req)));

      if (updatedEmployee || clearedEmployeeId) {
        setEmployees((prev) =>
          prev.map((emp) => {
            if (updatedEmployee && emp.id === updatedEmployee.id) return updatedEmployee;
            if (clearedEmployeeId && emp.id === clearedEmployeeId) {
              return {
                ...emp,
                trustedDeviceId: null,
                trustedDeviceLabel: '',
                trustedDeviceBoundAt: null,
              };
            }
            return emp;
          })
        );
      }

      showToast(`Izin perangkat diperbarui menjadi ${nextStatus}.`);
    } catch (err) {
      showToast(err?.message || 'Gagal memperbarui izin perangkat.');
    }
  };

  const handleCreatePasswordChangeRequest = async (payload) => {
    try {
      const created = await createPasswordChangeRequestInDb(payload);
      setPasswordRequests((prev) => {
        const exists = prev.some((item) => item.id === created.id);
        return exists ? prev : [created, ...prev];
      });
      showToast('Permintaan izin ganti password dikirim ke Manajer/HR.');
      return created;
    } catch (err) {
      showToast(err?.message || 'Gagal mengirim izin ganti password.');
      throw err;
    }
  };

  const handlePasswordRequestDecision = async (requestId, nextStatus, decisionNote) => {
    try {
      const { request: updatedReq } = await decidePasswordChangeRequestInDb({
        requestId,
        nextStatus,
        decisionNote,
      });
      setPasswordRequests((prev) => prev.map((req) => (req.id === requestId ? updatedReq : req)));
      showToast(`Izin ganti password diperbarui menjadi ${nextStatus}.`);
    } catch (err) {
      showToast(err?.message || 'Gagal memperbarui izin ganti password.');
      throw err;
    }
  };

  const handleChangeOwnPassword = async ({ requestId, currentPassword, newPassword }) => {
    const email = session?.user?.email || currentEmployee?.email || '';
    const updatedReq = await changeOwnPasswordInDb({
      requestId,
      email,
      currentPassword,
      newPassword,
    });
    setPasswordRequests((prev) =>
      prev.map((req) => (req.id === requestId ? updatedReq : req))
    );
    showToast('Password akun Anda berhasil diperbarui.');
    return updatedReq;
  };

  const handleUpdateOfficeLocation = async (payload) => {
    try {
      const updated = await updateOfficeLocationInDb(payload);
      setOffices((prev) =>
        prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
      );
      if (updated.radiusMeters) {
        showToast(`Lokasi GPS ${updated.name} (${updated.radiusMeters} m) disimpan.`);
      } else {
        showToast(`Radius GPS untuk ${updated.name} dinonaktifkan.`);
      }
      return updated;
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan lokasi kantor.');
      throw err;
    }
  };

  const handleCreateLeaveRequest = async (payload) => {
    try {
      const created = await createLeaveRequestInDb(payload);
      setRequests((prev) => [created, ...prev]);
      showToast(`Pengajuan ${created.type} untuk ${created.employeeName} dikirim (Menunggu).`);
    } catch (err) {
      showToast(err?.message || 'Gagal mengirim pengajuan cuti.');
    }
  };

  const handleApprovalDecision = async (requestId, nextStatus, decisionNote) => {
    try {
      const { request: updated, quotaDeductedDays } = await decideLeaveRequestInDb({
        requestId,
        nextStatus,
        decisionNote,
      });

      setRequests((prev) => prev.map((req) => (req.id === requestId ? updated : req)));

      if (quotaDeductedDays > 0) {
        setEmployees((prev) =>
          prev.map((emp) =>
            emp.id === updated.employeeId
              ? { ...emp, usedLeave: (Number(emp.usedLeave) || 0) + quotaDeductedDays }
              : emp
          )
        );
      }

      showToast(`Pengajuan diperbarui menjadi ${nextStatus}.`);
    } catch (err) {
      showToast(err?.message || 'Gagal memperbarui status pengajuan.');
    }
  };

  if (!isSupabaseConfigured) {
    return (
      <main className="absen-shell">
        <section className="absen-card" aria-label="Konfigurasi Supabase belum lengkap">
          <div className="absen-office-banner">
            <div className="absen-office-kicker">
              <span className="absen-office-dot" aria-hidden="true" />
              <span>Setup Database Diperlukan</span>
            </div>
            <h1>GSU Absensi</h1>
          </div>

          <div className="absen-summary-box">
            <p style={{ fontSize: '13.5px', color: 'var(--text-primary)', fontWeight: 600 }}>
              Variabel lingkungan Supabase belum diisi atau tidak valid
            </p>
            {supabaseConfigError && (
              <p style={{ fontSize: '13px', color: 'var(--status-absent-text)', lineHeight: 1.5 }}>
                {supabaseConfigError}
              </p>
            )}
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Buat file <code>.env.local</code> di root proyek (acuan: <code>.env.example</code>)
              dengan <code>VITE_SUPABASE_URL</code> dan{' '}
              <code>VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY</code>, lalu jalankan{' '}
              <code>supabase/schema.sql</code> di Supabase SQL Editor. Lihat{' '}
              <code>docs/SUPABASE_SETUP.md</code> untuk panduan lengkap.
            </p>
          </div>
        </section>
      </main>
    );
  }

  const activeUserId = session?.user?.id || null;
  const isAbsenRoute = standaloneRoute === 'absen';
  const expectedWorkspaceKey = activeUserId
    ? `${activeUserId}:${isAbsenRoute ? 'absen' : 'full'}`
    : null;
  const isProfilePending =
    Boolean(activeUserId) && (profileLoading || profileLoadedForUserId !== activeUserId);
  const isWorkspacePending =
    Boolean(activeUserId && userProfile) &&
    (dataLoading || workspaceLoadedKey !== expectedWorkspaceKey);
  const isAbsenLoading = authLoading || isProfilePending || isWorkspacePending;

  const currentEmployee = userProfile?.employeeId
    ? employees.find((emp) => emp.id === userProfile.employeeId) || null
    : null;

  if (standaloneRoute === 'absen') {
    return (
      <AbsenPage
        session={session}
        userProfile={userProfile}
        currentEmployee={currentEmployee}
        isLoading={isAbsenLoading}
        offices={offices}
        officeShifts={officeShifts}
        attendanceRecords={attendanceRecords}
        deviceRequests={deviceRequests}
        onLogin={handleLogin}
        authSubmitting={authSubmitting}
        authError={authError}
        onVerifyDevice={handleVerifyOrRegisterDevice}
        onSubmitDeviceRequest={handleCreateDeviceChangeRequest}
        onCheckIn={handleQrCheckIn}
        onCheckOut={handleQrCheckOut}
        onOpenDashboard={() => {
          navigateToPath('/');
          setActivePage('dashboard');
        }}
        onSignOut={handleSignOut}
        dataError={dataError}
        onRetryLoad={handleRetryAbsenLoad}
      />
    );
  }

  if (authLoading || isProfilePending) {
    return (
      <main className="absen-shell">
        <section
          className="absen-card auth-skeleton-card"
          aria-label="Memuat sesi akun"
          aria-busy="true"
        >
          <div className="absen-office-banner auth-skeleton-banner">
            <span className="skeleton-bar skeleton-bar--brick" style={{ width: '42%', height: '12px' }} />
            <span className="skeleton-bar skeleton-bar--brick" style={{ width: '64%', height: '22px', marginTop: '10px' }} />
          </div>

          <div className="absen-skeleton">
            <div className="absen-summary-box">
              <div className="absen-skeleton-row">
                <span className="skeleton-bar" style={{ width: '34%', height: '13px' }} />
                <span className="skeleton-bar" style={{ width: '46%', height: '13px' }} />
              </div>
              <div className="absen-skeleton-row">
                <span className="skeleton-bar" style={{ width: '28%', height: '13px' }} />
                <span className="skeleton-bar" style={{ width: '52%', height: '13px' }} />
              </div>
            </div>
            <div className="skeleton-bar absen-skeleton-btn" />
            <p className="absen-skeleton-caption" role="status" aria-live="polite">
              Memuat sesi &amp; profil akun...
            </p>
          </div>
        </section>
      </main>
    );
  }

  if (!session) {
    return (
      <LoginPage onLogin={handleLogin} isSubmitting={authSubmitting} errorMessage={authError} />
    );
  }

  if (!userProfile) {
    return (
      <main className="absen-shell">
        <section className="absen-card" aria-label="Profil akun belum diaktifkan">
          <div className="absen-office-banner">
            <div className="absen-office-kicker">
              <span className="absen-office-dot" aria-hidden="true" />
              <span>Akun Menunggu Aktivasi Peran</span>
            </div>
            <h1>{session.user.email}</h1>
          </div>

          <div className="absen-summary-box">
            {dataError ? (
              <p style={{ fontSize: '13px', color: 'var(--status-absent-text)', lineHeight: 1.55 }}>
                <strong>Gagal membaca profil akun:</strong> {dataError}
                <br />
                Pastikan skema SQL <code>supabase/schema.sql</code> sudah dijalankan dan key pada{' '}
                <code>.env.local</code> benar.
              </p>
            ) : (
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                Akun ini sudah login, tetapi belum memiliki baris pada tabel{' '}
                <code>public.user_profiles</code>. Tambahkan peran <code>manager</code> atau{' '}
                <code>employee</code> di Supabase SQL Editor (lihat{' '}
                <code>docs/SUPABASE_SETUP.md</code>).
              </p>
            )}
            <div className="absen-summary-row">
              <span>User UID</span>
              <strong style={{ fontSize: '12px' }}>{session.user.id}</strong>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              style={{ flex: 1 }}
              onClick={() => setProfileRetryToken((n) => n + 1)}
            >
              Coba Lagi
            </button>
            <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={handleSignOut}>
              Keluar
            </button>
          </div>
        </section>
      </main>
    );
  }

  const isManager = userProfile.role === 'manager';
  const userDisplayName =
    userProfile.displayName || currentEmployee?.name || session.user.email || 'Pengguna';
  const userRoleLabel = isManager ? 'Manajer / HR' : currentEmployee?.division || 'Karyawan';
  const pendingCount =
    requests.filter((r) => r.status === 'Menunggu').length +
    (DEVICE_BINDING_ENABLED
      ? deviceRequests.filter((r) => r.status === 'Menunggu').length
      : 0) +
    passwordRequests.filter((r) => r.status === 'Menunggu').length;
  const effectiveActivePage =
    !isManager && activePage !== 'dashboard' && activePage !== 'my-profile'
      ? 'dashboard'
      : activePage;

  return (
    <AppShell
      activePage={effectiveActivePage}
      onNavigate={setActivePage}
      pendingCount={pendingCount}
      userRole={userProfile.role}
      userDisplayName={userDisplayName}
      userRoleLabel={userRoleLabel}
      onSignOut={handleSignOut}
    >
      {dataError && (
        <div
          role="alert"
          className="panel"
          style={{
            borderColor: 'var(--status-absent-border)',
            background: 'var(--status-absent-bg)',
            color: 'var(--status-absent-text)',
            fontSize: '13px',
          }}
        >
          {dataError}
        </div>
      )}

      {isWorkspacePending && employees.length === 0 ? (
        <div className="workspace-skeleton" aria-label="Memuat data workspace" aria-busy="true">
          <div className="workspace-skeleton-header">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: '1 1 240px' }}>
              <span className="skeleton-bar" style={{ width: '180px', height: '24px' }} />
              <span className="skeleton-bar" style={{ width: '260px', maxWidth: '80%', height: '14px' }} />
            </div>
            <span className="skeleton-bar" style={{ width: '132px', height: '38px', borderRadius: '12px' }} />
          </div>

          <div className="kpi-grid">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="kpi-card workspace-skeleton-kpi">
                <span className="skeleton-bar" style={{ width: '58%', height: '13px' }} />
                <span className="skeleton-bar" style={{ width: '36%', height: '28px' }} />
                <span className="skeleton-bar" style={{ width: '72%', height: '12px' }} />
              </div>
            ))}
          </div>

          <section className="panel workspace-skeleton-table">
            <div className="absen-skeleton-head">
              <span className="skeleton-bar" style={{ width: '210px', height: '18px' }} />
              <span className="skeleton-bar" style={{ width: '140px', height: '30px', borderRadius: '10px' }} />
            </div>
            {[0, 1, 2, 3].map((rowIdx) => (
              <div key={rowIdx} className="workspace-skeleton-row">
                <span className="skeleton-bar" style={{ width: '78%', height: '14px' }} />
                <span className="skeleton-bar" style={{ width: '64%', height: '14px' }} />
                <span className="skeleton-bar" style={{ width: '68%', height: '22px', borderRadius: '999px' }} />
              </div>
            ))}
            <p className="absen-skeleton-caption" role="status" aria-live="polite">
              Menyiapkan data...
            </p>
          </section>
        </div>
      ) : (
        <div className="page-transition" key={effectiveActivePage}>
          {isManager ? (
            <>
              {effectiveActivePage === 'dashboard' && (
                <DashboardPage
                  employees={employees}
                  attendanceRecords={attendanceRecords}
                  requests={requests}
                  onSaveAttendance={handleSaveAttendance}
                  onEnsurePeriodLoaded={ensureAttendancePeriodLoaded}
                  onNavigate={setActivePage}
                />
              )}

              {effectiveActivePage === 'employees' && (
                <EmployeePage
                  employees={employees}
                  offices={offices}
                  attendanceRecords={attendanceRecords}
                  requests={requests}
                  onSaveEmployee={handleSaveEmployee}
                  onSaveAttendance={handleSaveAttendance}
                  onSubmitRequest={handleCreateLeaveRequest}
                  onEnsurePeriodLoaded={ensureAttendancePeriodLoaded}
                  onOpenApprovals={() => setActivePage('approvals')}
                />
              )}

              {effectiveActivePage === 'approvals' && (
                <ApprovalsPage
                  requests={requests}
                  deviceRequests={deviceRequests}
                  passwordRequests={passwordRequests}
                  employees={employees}
                  attendanceRecords={attendanceRecords}
                  offices={offices}
                  onDecision={handleApprovalDecision}
                  onDeviceDecision={handleDeviceRequestDecision}
                  onPasswordDecision={handlePasswordRequestDecision}
                  onSaveEmployee={handleSaveEmployee}
                  onUpdateOfficeLocation={handleUpdateOfficeLocation}
                  onEnsurePeriodLoaded={ensureAttendancePeriodLoaded}
                />
              )}
            </>
          ) : (
            <>
              {effectiveActivePage === 'dashboard' && (
                <EmployeeDashboardPage
                  currentEmployee={currentEmployee}
                  employees={employees}
                  attendanceRecords={attendanceRecords}
                  requests={requests}
                  onSubmitRequest={handleCreateLeaveRequest}
                  onEnsurePeriodLoaded={ensureAttendancePeriodLoaded}
                />
              )}

              {effectiveActivePage === 'my-profile' &&
                (currentEmployee ? (
                  <>
                    <EmployeeProfile
                      employee={currentEmployee}
                      attendanceRecords={attendanceRecords}
                      requests={requests}
                      isSelfView
                      userId={session?.user?.id || null}
                      userEmail={session?.user?.email || currentEmployee.email || ''}
                      passwordRequests={passwordRequests.filter(
                        (item) => item.employeeId === currentEmployee.id
                      )}
                      onRequestPasswordChange={handleCreatePasswordChangeRequest}
                      onChangeOwnPassword={handleChangeOwnPassword}
                      onEnsurePeriodLoaded={ensureAttendancePeriodLoaded}
                      onOpenRequestModal={() => setIsMyLeaveModalOpen(true)}
                    />
                    {isMyLeaveModalOpen && (
                      <LeaveRequestModal
                        key={currentEmployee.id}
                        isOpen={isMyLeaveModalOpen}
                        onClose={() => setIsMyLeaveModalOpen(false)}
                        employees={[currentEmployee]}
                        defaultEmployeeId={currentEmployee.id}
                        onSubmitRequest={async (payload) => {
                          await handleCreateLeaveRequest(payload);
                          setIsMyLeaveModalOpen(false);
                        }}
                      />
                    )}
                  </>
                ) : (
                  <div className="panel">
                    <div className="empty-state">
                      Akun karyawan ini belum dihubungkan ke profil di tabel{' '}
                      <code>public.employees</code>. Hubungi Manajer/HR.
                    </div>
                  </div>
                ))}
            </>
          )}
        </div>
      )}

      {toastMessage && (
        <div className="toast" role="status" aria-live="polite">
          <CheckCircleIcon />
          <span>{toastMessage}</span>
        </div>
      )}
    </AppShell>
  );
}
