import { useState } from 'react';
import DefaultAvatar from '../../components/common/DefaultAvatar.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { PlusIcon, SearchIcon } from '../../components/common/Icons.jsx';
import { getEmployeeDayStatus, getTodayIso } from '../../services/attendanceService.js';
import AttendanceRecordModal from '../dashboard/AttendanceRecordModal.jsx';
import EmployeeActivity from '../dashboard/EmployeeActivity.jsx';
import FutureEvents from '../dashboard/FutureEvents.jsx';
import EmployeeFormModal from './EmployeeFormModal.jsx';
import EmployeeProfile from './EmployeeProfile.jsx';
import LeaveRequestModal from './LeaveRequestModal.jsx';

export default function EmployeePage({
  employees,
  offices = [],
  officeShifts = [],
  attendanceRecords,
  requests,
  onSaveEmployee,
  onSaveAttendance,
  onSubmitRequest,
  onEnsurePeriodLoaded,
  onOpenApprovals,
  hasDataError = false,
}) {
  const todayIso = getTodayIso();
  const [searchQuery, setSearchQuery] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('Semua');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [modalEmployeeId, setModalEmployeeId] = useState('');
  const [isEmployeeFormOpen, setIsEmployeeFormOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [isAttendanceModalOpen, setIsAttendanceModalOpen] = useState(false);
  const [attendanceEmployeeId, setAttendanceEmployeeId] = useState('');

  const divisions = ['Semua', ...new Set(employees.map((e) => e.division))];

  const filteredEmployees = employees.filter((emp) => {
    const matchesDivision = divisionFilter === 'Semua' || emp.division === divisionFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      emp.name.toLowerCase().includes(q) ||
      emp.role.toLowerCase().includes(q) ||
      emp.division.toLowerCase().includes(q) ||
      (emp.email || '').toLowerCase().includes(q);
    return matchesDivision && matchesQuery;
  });

  const selectedEmployee = employees.find((emp) => emp.id === selectedEmployeeId) || null;

  const openLeaveModal = (empId = employees[0]?.id || '') => {
    setModalEmployeeId(empId);
    setIsLeaveModalOpen(true);
  };

  const openEditEmployeeModal = (emp) => {
    setEditingEmployee(emp);
    setIsEmployeeFormOpen(true);
  };

  const openAttendanceModal = (empId = employees[0]?.id || '') => {
    setAttendanceEmployeeId(empId);
    setIsAttendanceModalOpen(true);
  };

  const handleLeaveSubmit = async (payload) => {
    await onSubmitRequest(payload);
    setIsLeaveModalOpen(false);
  };

  const handleEmployeeSave = async (employeeData) => {
    await onSaveEmployee(employeeData);
    setIsEmployeeFormOpen(false);
    setEditingEmployee(null);
  };

  return (
    <>
      {selectedEmployee ? (
        <EmployeeProfile
          employee={selectedEmployee}
          attendanceRecords={attendanceRecords}
          requests={requests}
          onEnsurePeriodLoaded={onEnsurePeriodLoaded}
          onBack={() => setSelectedEmployeeId(null)}
          onEditProfile={() => openEditEmployeeModal(selectedEmployee)}
          onOpenAttendanceModal={(empId) => openAttendanceModal(empId)}
          onOpenRequestModal={(empId) => openLeaveModal(empId)}
        />
      ) : (
        <>
          <div className="page-header">
            <div>
              <h1>Karyawan</h1>
              <p>Direktori karyawan, jadwal kerja mingguan, dan rincian kehadiran</p>
            </div>
            <div className="page-header-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openLeaveModal(employees[0]?.id || '')}
              >
                <PlusIcon />
                <span>Ajukan Cuti</span>
              </button>
            </div>
          </div>

          <section className="panel" aria-label="Daftar karyawan">
            <div className="filter-bar">
              <div className="search-box">
                <SearchIcon />
                <input
                  type="search"
                  aria-label="Cari karyawan"
                  placeholder="Cari nama, jabatan, divisi, atau email..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="toolbar-controls">
                <label htmlFor="division-filter" className="filter-label">
                  Divisi:
                </label>
                <select
                  id="division-filter"
                  className="select-control"
                  value={divisionFilter}
                  onChange={(e) => setDivisionFilter(e.target.value)}
                >
                  {divisions.map((div) => (
                    <option key={div} value={div}>
                      {div}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div
              className="table-scroll employee-table-scroll"
              role="region"
              aria-label="Tabel daftar karyawan"
              tabIndex={0}
            >
              <table className="data-table employee-table">
                <thead>
                  <tr>
                    <th>Karyawan &amp; Divisi</th>
                    <th>Kontak</th>
                    <th>Jadwal Kerja</th>
                    <th>Sisa Cuti</th>
                    <th>Status Hari Ini</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-state">
                        {hasDataError ? (
                          'Data karyawan belum dapat dimuat. Periksa koneksi lalu gunakan tombol Coba Lagi di bagian atas.'
                        ) : (
                          <>
                            Belum ada karyawan. Tambahkan karyawan melalui tombol{' '}
                            <strong>Tambah Karyawan</strong> di menu HR.
                          </>
                        )}
                      </td>
                    </tr>
                  ) : filteredEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-state">
                        Tidak ada karyawan yang sesuai dengan pencarian atau filter.
                      </td>
                    </tr>
                  ) : (
                    filteredEmployees.map((emp) => {
                      const todayStatus = getEmployeeDayStatus(
                        emp,
                        todayIso,
                        requests,
                        attendanceRecords,
                        '09:00',
                        todayIso
                      );
                      const leaveQuota = Number(emp.leaveQuota) || 0;
                      const usedLeave = Number(emp.usedLeave) || 0;
                      const remainingLeave = Math.max(0, leaveQuota - usedLeave);

                      return (
                        <tr
                          key={emp.id}
                          className="clickable-row"
                          tabIndex={0}
                          onClick={() => setSelectedEmployeeId(emp.id)}
                          onKeyDown={(e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedEmployeeId(emp.id);
                            }
                          }}
                        >
                          <td>
                            <div className="emp-cell">
                              <div className="avatar-circle" aria-hidden="true">
                                <DefaultAvatar />
                              </div>
                              <div>
                                <strong>{emp.name}</strong>
                                <span>
                                  {emp.role} · {emp.division}
                                </span>
                              </div>
                            </div>
                            <div className="emp-mobile-status">
                              <StatusBadge status={todayStatus.code} text={todayStatus.label} />
                            </div>
                          </td>
                          <td>
                            <div>{emp.email || '-'}</div>
                            <div className="table-submeta">{emp.phone || '-'}</div>
                          </td>
                          <td>{emp.workSchedule}</td>
                          <td>
                            <strong>{remainingLeave} hari</strong>
                            <div className="table-submeta">dari {leaveQuota} hari</div>
                          </td>
                          <td>
                            <StatusBadge status={todayStatus.code} text={todayStatus.label} />
                          </td>
                          <td>
                            <div className="row-actions">
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedEmployeeId(emp.id);
                                }}
                              >
                                Lihat Profil
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditEmployeeModal(emp);
                                }}
                              >
                                Ubah
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="dashboard-columns">
            <EmployeeActivity attendanceRecords={attendanceRecords} />
            <FutureEvents requests={requests} onOpenApprovals={onOpenApprovals} />
          </div>
        </>
      )}

      {isEmployeeFormOpen && (
        <EmployeeFormModal
          key={editingEmployee?.id || 'new-employee'}
          isOpen={isEmployeeFormOpen}
          onClose={() => {
            setIsEmployeeFormOpen(false);
            setEditingEmployee(null);
          }}
          employee={editingEmployee}
          offices={offices}
          onSaveEmployee={handleEmployeeSave}
        />
      )}

      {isAttendanceModalOpen && (
        <AttendanceRecordModal
          key={attendanceEmployeeId || 'attendance'}
          isOpen={isAttendanceModalOpen}
          onClose={() => setIsAttendanceModalOpen(false)}
          employees={employees}
          offices={offices}
          officeShifts={officeShifts}
          attendanceRecords={attendanceRecords}
          defaultEmployeeId={attendanceEmployeeId}
          onSaveAttendance={async (record) => {
            await onSaveAttendance(record);
            setIsAttendanceModalOpen(false);
          }}
        />
      )}

      {isLeaveModalOpen && (
        <LeaveRequestModal
          key={modalEmployeeId || 'leave-request'}
          isOpen={isLeaveModalOpen}
          onClose={() => setIsLeaveModalOpen(false)}
          employees={employees}
          defaultEmployeeId={modalEmployeeId}
          onSubmitRequest={handleLeaveSubmit}
        />
      )}
    </>
  );
}
