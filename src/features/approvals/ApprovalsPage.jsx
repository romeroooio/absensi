import { useMemo, useState } from 'react';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { ClockIcon, MapPinIcon, PlusIcon, SearchIcon } from '../../components/common/Icons.jsx';
import {
  countDurationDays,
  formatShortDateId,
  formatWorkTenure,
  getRecapPeriodDays,
  getRecapPeriodOptions,
  getRecapPeriodRange,
  getRecapPeriodStartIso,
  getTodayIso,
  parseIsoDate,
} from '../../services/attendanceService.js';
import { DEVICE_BINDING_ENABLED } from '../absen/deviceUtils.js';
import { mapUserError } from '../../utils/errorMessages.js';
import AnomalyPanel from '../dashboard/AnomalyPanel.jsx';
import EmployeeFormModal from '../employees/EmployeeFormModal.jsx';
import ApprovalDetailModal from './ApprovalDetailModal.jsx';
import OfficeLocationModal from './OfficeLocationModal.jsx';
import ShiftSettingsModal from './ShiftSettingsModal.jsx';

const TABS = ['Menunggu', 'Disetujui', 'Ditolak'];

export function requestMatchesSearch(req, searchQuery) {
  const q = String(searchQuery || '').trim().toLowerCase();
  if (!q) return true;
  return [
    req?.employeeName,
    req?.type,
    req?.division,
    req?.requestedDeviceLabel,
    req?.conflictEmployeeName,
    req?.officeName,
    req?.shiftLabel,
  ].some((value) => String(value || '').toLowerCase().includes(q));
}

const KIND_FILTERS = [
  { value: 'all', label: 'Semua' },
  { value: 'leave', label: 'Cuti & Izin' },
  { value: 'late', label: 'Izin Terlambat' },
  // Antrean perangkat dibekukan selama Device Binding nonaktif agar HR tidak
  // menyetujui/menolak izin yang tidak berpengaruh ke absensi QR.
  ...(DEVICE_BINDING_ENABLED ? [{ value: 'device', label: 'Perangkat' }] : []),
  { value: 'password', label: 'Ganti Password' },
];

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ID_MONTHS_UPPER = [
  'JANUARI',
  'FEBRUARI',
  'MARET',
  'APRIL',
  'MEI',
  'JUNI',
  'JULI',
  'AGUSTUS',
  'SEPTEMBER',
  'OKTOBER',
  'NOVEMBER',
  'DESEMBER',
];
const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function toExcelCol(colNum) {
  let num = colNum;
  let col = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    num = Math.floor((num - 1) / 26);
  }
  return col;
}

export function toExcelDateSerial(isoDate) {
  const dateObj = parseIsoDate(isoDate);
  if (Number.isNaN(dateObj.getTime())) return null;
  const utcMs = Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  const excelEpochMs = Date.UTC(1899, 11, 30);
  const serial = Math.round((utcMs - excelEpochMs) / 86400000);
  // Menyamakan sistem tanggal 1900 Excel (1900 dianggap tahun kabisat: 1900-02-29 = 60).
  return serial <= 60 ? serial - 1 : serial;
}

function formatExcelDate(isoDate) {
  const dateObj = parseIsoDate(isoDate);
  if (Number.isNaN(dateObj.getTime())) return '';
  const day = String(dateObj.getDate()).padStart(2, '0');
  const month = EN_MONTHS[dateObj.getMonth()];
  const year = dateObj.getFullYear();
  return `${day}-${month}-${year}`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Netralkan teks agar Excel tidak menafsirkannya sebagai formula saat membuka .xls HTML. */
export function sanitizeSpreadsheetText(value) {
  const text = String(value ?? '');
  // "-" tunggal adalah sel kosong/placeholder yang sah, bukan formula.
  if (text === '-') return text;
  return /^[=+\-@\t\r\n]/.test(text) ? `'${text}` : text;
}

function resolveExportCell(employee, day, requests, attendanceRecords) {
  const record = attendanceRecords.find(
    (item) => item.date === day.iso && item.employeeId === employee.id
  );

  if (record) {
    if (record.status === 'Cuti') return { text: 'CUTI', bg: '#F8CBAD', color: '#000000', metric: 'cuti' };
    if (record.status === 'Sakit') return { text: 'SAKIT', bg: '#BED7EE', color: '#000000', metric: 'sakit' };
    if (record.status === 'Izin') return { text: 'IJIN', bg: '#BED7EE', color: '#000000', metric: 'ijin' };
    if (record.status === 'Tidak Hadir') return { text: 'ALPHA', bg: '#FF0000', color: '#000000', metric: null };
    if (record.status === 'OFF') return { text: 'OFF', bg: '#FF0000', color: '#000000', metric: 'off' };

    const rawShift = String(record.shiftId || record.shiftLabel || '').trim().toLowerCase();
    if (rawShift) {
      if (rawShift === 'pagi-sore' || (rawShift.includes('pagi') && rawShift.includes('sore'))) {
        return { text: 'PAGI-SORE', bg: '#FFC000', color: '#000000', metric: 'pagiSore' };
      }
      if (rawShift.includes('mid')) {
        return { text: 'MID', bg: '#FFFFFF', color: '#000000', metric: 'mid' };
      }
      if (rawShift.includes('sore')) {
        return { text: 'SORE', bg: '#FFFFFF', color: '#000000', metric: 'sore' };
      }
      if (rawShift.includes('pagi')) {
        return { text: 'PAGI', bg: '#FFFFFF', color: '#000000', metric: 'pagi' };
      }
    }

    if (record.status === 'Terlambat') {
      // Tetap dihitung sebagai kehadiran masuk (subtotal MASUK).
      return { text: 'TERLAMBAT', bg: '#FFF2CC', color: '#000000', metric: 'terlambat' };
    }
    if (record.status === 'Hadir') return { text: 'HADIR', bg: '#E2EFDA', color: '#000000', metric: null };
  }

  const approvedReq = requests.find(
    (req) =>
      req.status === 'Disetujui' &&
      day.iso >= req.startDate &&
      day.iso <= req.endDate &&
      req.employeeId === employee.id
  );

  if (approvedReq) {
    if (approvedReq.type === 'Izin Sakit') {
      return { text: 'SAKIT', bg: '#BED7EE', color: '#000000', metric: 'sakit' };
    }
    return { text: 'CUTI', bg: '#F8CBAD', color: '#000000', metric: 'cuti' };
  }

  if (Array.isArray(employee.offWeekdays) && employee.offWeekdays.includes(day.weekdayIndex)) {
    return { text: 'OFF', bg: '#FF0000', color: '#000000', metric: 'off' };
  }

  return { text: '', bg: '#FFFFFF', color: '#000000', metric: null };
}

export function buildExcelHtml(days, employees, requests, attendanceRecords) {
  const endDateIso = days[days.length - 1].iso;
  const endDateObj = parseIsoDate(endDateIso);
  const sheetName = `${ID_MONTHS_UPPER[endDateObj.getMonth()]} ${endDateObj.getFullYear()}`;
  const periodEndLabel = formatExcelDate(endDateIso);
  const periodEndSerial = toExcelDateSerial(endDateIso);
  const periodEndNumAttr = periodEndSerial !== null ? ` x:num="${periodEndSerial}"` : '';

  const hasEmployees = employees.length > 0;
  const empCols = hasEmployees
    ? employees
    : [{ id: '', nip: '', name: '', joinDate: null, offWeekdays: [] }];
  const empColCount = empCols.length;
  const titleSpan = Math.max(12, 3 + empColCount);
  const lastDataRow = 4 + days.length;
  const joinRow = lastDataRow + 3;
  const tenureRow = lastDataRow + 4;
  const summaryStartCol = 5 + empColCount; // 1 blank spacer col after last employee column
  const summaryRows = empCols.length;
  const totalTableRows = Math.max(tenureRow, 10 + summaryRows);

  const fontBase = 'font-family:Calibri, Arial, sans-serif; vertical-align:middle;';
  const borderCell = `border:1px solid #000000; padding:4px 8px; font-size:11pt; text-align:center; ${fontBase}`;
  const plainCell = `border:none; padding:4px 8px; font-size:11pt; ${fontBase}`;

  const matrix = days.map((day) =>
    empCols.map((emp) =>
      hasEmployees
        ? resolveExportCell(emp, day, requests, attendanceRecords)
        : { text: '', bg: '#FFFFFF', color: '#000000', metric: null }
    )
  );

  const summaries = empCols.map((emp, empIdx) => {
    const counts = {
      pagi: 0,
      mid: 0,
      sore: 0,
      pagiSore: 0,
      ijin: 0,
      sakit: 0,
      cuti: 0,
      off: 0,
      terlambat: 0,
    };

    if (hasEmployees) {
      for (let d = 0; d < days.length; d += 1) {
        const m = matrix[d][empIdx].metric;
        if (m && Object.prototype.hasOwnProperty.call(counts, m)) {
          counts[m] += 1;
        }
      }
    }

    const lembur = counts.pagiSore;
    const masuk = counts.pagi + counts.mid + counts.sore + counts.pagiSore + counts.terlambat;
    const total = masuk + lembur;

    return {
      nip: emp.nip || '',
      name: emp.name ? String(emp.name).toUpperCase() : '',
      ...counts,
      lembur,
      masuk,
      total,
    };
  });

  const pagiCol = toExcelCol(summaryStartCol + 2);
  const pagiSoreCol = toExcelCol(summaryStartCol + 5);
  const lemburCol = toExcelCol(summaryStartCol + 10);
  const masukCol = toExcelCol(summaryStartCol + 11);

  const renderRightSectionCells = (rowNum) => {
    if (rowNum === 8) {
      return (
        `<td style="${plainCell}"></td>` +
        `<td colspan="12" style="${plainCell} text-align:center; font-size:12pt; font-weight:700; color:#000000;">JUMLAH KEHADIRAN</td>`
      );
    }

    if (rowNum === 10) {
      const headers = [
        { label: 'NIP', bg: '#C5E0B3' },
        { label: 'NAMA PEGAWAI', bg: '#C5E0B3' },
        { label: 'PAGI', bg: '#FFFFFF' },
        { label: 'MID', bg: '#FFFFFF' },
        { label: 'SORE', bg: '#FFFFFF' },
        { label: 'PAGI-SORE', bg: '#FFC000' },
        { label: 'IJIN', bg: '#BED7EE' },
        { label: 'SAKIT', bg: '#BED7EE' },
        { label: 'CUTI', bg: '#F8CBAD' },
        { label: 'OFF', bg: '#FF0000' },
        { label: 'LEMBUR', bg: '#C5E0B3' },
        { label: 'MASUK', bg: '#C5E0B3' },
        { label: 'TOTAL', bg: '#C5E0B3' },
      ];
      return headers
        .map(
          (h) =>
            `<td style="${borderCell} background-color:${h.bg}; color:#000000; font-weight:700;">${h.label}</td>`
        )
        .join('');
    }

    if (rowNum >= 11 && rowNum <= 10 + summaryRows) {
      const empIdx = rowNum - 11;
      const summary = summaries[empIdx];
      const empCol = toExcelCol(4 + empIdx);
      const range = `$${empCol}$5:$${empCol}$${lastDataRow}`;

      const numCell = (val, bg, fmla) =>
        `<td style="${borderCell} background-color:${bg}; color:#000000; font-weight:600;" x:num="${val}" x:fmla="${escapeHtml(
          fmla
        )}">${val}</td>`;

      return (
        `<td style="${borderCell} background-color:#C5E0B3; color:#000000; text-align:left; font-weight:600; mso-number-format:'\\@';">${escapeHtml(
          sanitizeSpreadsheetText(summary.nip)
        )}</td>` +
        `<td style="${borderCell} background-color:#C5E0B3; color:#000000; text-align:left; font-weight:600;">${escapeHtml(
          sanitizeSpreadsheetText(summary.name)
        )}</td>` +
        numCell(summary.pagi, '#FFFFFF', `=COUNTIF(${range},"PAGI")`) +
        numCell(summary.mid, '#FFFFFF', `=COUNTIF(${range},"MID")`) +
        numCell(summary.sore, '#FFFFFF', `=COUNTIF(${range},"SORE")`) +
        numCell(summary.pagiSore, '#FFC000', `=COUNTIF(${range},"PAGI-SORE")`) +
        numCell(summary.ijin, '#BED7EE', `=COUNTIF(${range},"IJIN")`) +
        numCell(summary.sakit, '#BED7EE', `=COUNTIF(${range},"SAKIT")`) +
        numCell(summary.cuti, '#F7CAAC', `=COUNTIF(${range},"CUTI")`) +
        numCell(summary.off, '#FF0000', `=COUNTIF(${range},"OFF")`) +
        numCell(summary.lembur, '#C5E0B3', `=${pagiSoreCol}${rowNum}`) +
        numCell(
          summary.masuk,
          '#C5E0B3',
          `=SUM(${pagiCol}${rowNum}:${pagiSoreCol}${rowNum})+COUNTIF(${range},"TERLAMBAT")`
        ) +
        numCell(summary.total, '#C5E0B3', `=${masukCol}${rowNum}+${lemburCol}${rowNum}`)
      );
    }

    return Array.from({ length: 13 }, () => `<td style="${plainCell}"></td>`).join('');
  };

  const rowsHtml = [];
  for (let rowNum = 1; rowNum <= totalTableRows; rowNum += 1) {
    if (rowNum === 1) {
      rowsHtml.push(
        `<tr><td colspan="${titleSpan}" style="${plainCell} text-align:left; font-size:14pt; font-weight:700; color:#000000;">GS - Currency Exchange</td></tr>`
      );
      continue;
    }

    if (rowNum === 2) {
      rowsHtml.push(
        `<tr><td colspan="${titleSpan}" style="${plainCell} text-align:left; font-size:12pt; font-weight:700; color:#000000;">ABSENSI KEHADIRAN KARYAWAN</td></tr>`
      );
      continue;
    }

    let leftHtml;
    if (rowNum === 3) {
      leftHtml =
        `<td style="${borderCell} background-color:#FFFF00; color:#000000; font-weight:700;">Date :</td>` +
        `<td style="${borderCell} background-color:#FFFF00; color:#000000; font-weight:700; mso-number-format:'dd-mmm-yyyy';"${periodEndNumAttr}>${escapeHtml(
          periodEndLabel
        )}</td>` +
        Array.from({ length: 1 + empColCount }, () => `<td style="${plainCell}"></td>`).join('');
    } else if (rowNum === 4) {
      const empHeaderCells = empCols
        .map(
          (emp) =>
            `<td style="${borderCell} background-color:#C5E0B4; color:#000000; font-weight:700; min-width:96px;">${escapeHtml(
              sanitizeSpreadsheetText(hasEmployees ? String(emp.name || '').toUpperCase() : '')
            )}</td>`
        )
        .join('');
      leftHtml =
        `<td style="${borderCell} background-color:#C5E0B3; color:#000000; font-weight:700; min-width:44px;">NO</td>` +
        `<td style="${borderCell} background-color:#C5E0B3; color:#000000; font-weight:700; min-width:110px;">DATE</td>` +
        `<td style="${borderCell} background-color:#C5E0B3; color:#000000; font-weight:700; min-width:110px;">DAY</td>` +
        empHeaderCells;
    } else if (rowNum >= 5 && rowNum <= lastDataRow) {
      const dayIdx = rowNum - 5;
      const day = days[dayIdx];
      const dateStr = formatExcelDate(day.iso);
      const dateSerial = toExcelDateSerial(day.iso);
      const dateNumAttr = dateSerial !== null ? ` x:num="${dateSerial}"` : '';
      const dayName = EN_WEEKDAYS[day.weekdayIndex] || '';
      const empCells = matrix[dayIdx]
        .map((cell) => {
          const weight = cell.text ? 'font-weight:600;' : '';
          return `<td style="${borderCell} background-color:${cell.bg}; color:${cell.color}; ${weight}">${escapeHtml(
            sanitizeSpreadsheetText(cell.text)
          )}</td>`;
        })
        .join('');
      leftHtml =
        `<td style="${borderCell} background-color:#FFFFFF; color:#000000;" x:num="${
          dayIdx + 1
        }">${dayIdx + 1}</td>` +
        `<td style="${borderCell} background-color:#FFFFFF; color:#000000; mso-number-format:'dd-mmm-yyyy';"${dateNumAttr}>${escapeHtml(
          dateStr
        )}</td>` +
        `<td style="${borderCell} background-color:#FFFFFF; color:#000000;">${escapeHtml(
          dayName
        )}</td>` +
        empCells;
    } else if (rowNum === joinRow) {
      const joinCells = empCols
        .map((emp) => {
          const joinLabel = emp.joinDate ? formatExcelDate(emp.joinDate) : '';
          const joinSerial = emp.joinDate ? toExcelDateSerial(emp.joinDate) : null;
          const joinNumAttr = joinSerial !== null ? ` x:num="${joinSerial}"` : '';
          return `<td style="${borderCell} background-color:#FFFF00; color:#000000; mso-number-format:'dd-mmm-yyyy';"${joinNumAttr}>${escapeHtml(
            sanitizeSpreadsheetText(joinLabel)
          )}</td>`;
        })
        .join('');
      leftHtml =
        `<td style="${plainCell}"></td>` +
        `<td style="${plainCell}"></td>` +
        `<td style="${borderCell} background-color:#FFFF00; color:#000000; font-weight:700;">Mulai Kerja</td>` +
        joinCells;
    } else if (rowNum === tenureRow) {
      const tenureCells = empCols
        .map((emp, empIdx) => {
          const empCol = toExcelCol(4 + empIdx);
          const fmla = `=IF(OR(${empCol}${joinRow}="",${empCol}${joinRow}>$B$3),"",DATEDIF(${empCol}${joinRow},$B$3,"Y")&" Tahun, "&DATEDIF(${empCol}${joinRow},$B$3,"YM")&" Bulan, "&DATEDIF(${empCol}${joinRow},$B$3,"MD")&" Hari")`;
          const tenureFallback = emp.joinDate ? formatWorkTenure(emp.joinDate, endDateIso) : '';
          return `<td style="${borderCell} background-color:#C5E0B3; color:#000000;" x:fmla="${escapeHtml(
            fmla
          )}">${escapeHtml(sanitizeSpreadsheetText(tenureFallback))}</td>`;
        })
        .join('');
      leftHtml =
        `<td style="${plainCell}"></td>` +
        `<td style="${plainCell}"></td>` +
        `<td style="${borderCell} background-color:#C5E0B3; color:#000000; font-weight:700;">MASA KERJA</td>` +
        tenureCells;
    } else {
      leftHtml = Array.from({ length: 3 + empColCount }, () => `<td style="${plainCell}"></td>`).join('');
    }

    const spacerHtml = `<td style="${plainCell} min-width:24px;"></td>`;
    const rightHtml = renderRightSectionCells(rowNum);
    rowsHtml.push(`<tr>${leftHtml}${spacerHtml}${rightHtml}</tr>`);
  }

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="UTF-8" />
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>${escapeHtml(
    sheetName
  )}</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
</head>
<body>
<table style="border-collapse:collapse;">
  <tbody>
    ${rowsHtml.join('\n    ')}
  </tbody>
</table>
</body>
</html>`;
}

export default function ApprovalsPage({
  requests,
  deviceRequests = [],
  passwordRequests = [],
  lateRequests = [],
  employees = [],
  attendanceRecords = [],
  offices = [],
  officeShifts = [],
  onDecision,
  onDeviceDecision,
  onPasswordDecision,
  onLateDecision,
  onSaveEmployee,
  onUpdateOfficeLocation,
  onSaveOfficeShift,
  onEnsurePeriodLoaded,
}) {
  const [activeTab, setActiveTab] = useState('Menunggu');
  const [kindFilter, setKindFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRequestId, setSelectedRequestId] = useState(null);
  const [isEmployeeFormOpen, setIsEmployeeFormOpen] = useState(false);
  const [isOfficeLocationOpen, setIsOfficeLocationOpen] = useState(false);
  const [isShiftSettingsOpen, setIsShiftSettingsOpen] = useState(false);
  const [exportingXls, setExportingXls] = useState(false);
  const [exportError, setExportError] = useState('');
  const [showIosExportHint, setShowIosExportHint] = useState(false);
  const todayIso = getTodayIso();
  const [selectedExportStart, setSelectedExportStart] = useState(() =>
    getRecapPeriodStartIso(todayIso)
  );
  const currentPeriodRange = useMemo(() => getRecapPeriodRange(todayIso), [todayIso]);
  const currentPeriodAttendance = useMemo(
    () =>
      attendanceRecords.filter(
        (rec) => rec.date >= currentPeriodRange.startIso && rec.date <= currentPeriodRange.endIso
      ),
    [attendanceRecords, currentPeriodRange.startIso, currentPeriodRange.endIso]
  );

  const allRequests = [
    ...requests.map((req) => ({ ...req, kind: 'leave' })),
    ...lateRequests.map((req) => ({
      ...req,
      kind: 'late',
      type: req.type || 'Izin Terlambat',
      startDate: req.attendanceDate || req.startDate,
      endDate: req.attendanceDate || req.endDate,
      submittedAt: req.attendanceDate || req.submittedAt,
    })),
    ...(DEVICE_BINDING_ENABLED
      ? deviceRequests.map((req) => ({ ...req, kind: 'device' }))
      : []),
    ...passwordRequests.map((req) => ({ ...req, kind: 'password' })),
  ].sort((a, b) =>
    String(b.createdAt || b.submittedAt || '').localeCompare(
      String(a.createdAt || a.submittedAt || '')
    )
  );

  const counts = TABS.reduce((acc, tab) => {
    acc[tab] = allRequests.filter((r) => r.status === tab).length;
    return acc;
  }, {});

  const filteredRequests = allRequests.filter((req) => {
    const matchesTab = req.status === activeTab;
    const matchesKind = kindFilter === 'all' || req.kind === kindFilter;
    const matchesSearch = requestMatchesSearch(req, searchQuery);
    return matchesTab && matchesKind && matchesSearch;
  });

  const emptyRequestMessage =
    allRequests.length === 0
      ? DEVICE_BINDING_ENABLED
        ? 'Belum ada pengajuan cuti, izin sakit, izin terlambat, izin perangkat, atau ganti password.'
        : 'Belum ada pengajuan cuti, izin sakit, izin terlambat, atau ganti password.'
      : searchQuery.trim() || kindFilter !== 'all'
        ? 'Tidak ada pengajuan yang sesuai dengan filter.'
        : `Belum ada pengajuan dengan status ${activeTab}.`;

  const selectedRequest = allRequests.find((r) => r.id === selectedRequestId) || null;

  const exportPeriodOptions = getRecapPeriodOptions(getTodayIso(), 5, 1);
  const selectedExportOption =
    exportPeriodOptions.find((option) => option.startIso === selectedExportStart) ||
    exportPeriodOptions.find((option) => option.isCurrent) ||
    exportPeriodOptions[0] ||
    null;
  const fallbackExportDays = selectedExportOption ? null : getRecapPeriodDays(getTodayIso());
  const exportPeriodLabel = selectedExportOption
    ? `${formatShortDateId(selectedExportOption.startIso)} – ${formatShortDateId(
        selectedExportOption.endIso
      )} ${selectedExportOption.endIso.slice(0, 4)}`
    : `${formatShortDateId(fallbackExportDays[0].iso)} – ${formatShortDateId(
        fallbackExportDays[fallbackExportDays.length - 1].iso
      )} ${fallbackExportDays[fallbackExportDays.length - 1].iso.slice(0, 4)}`;

  const handleDecision = async (requestId, nextStatus, note) => {
    if (selectedRequest?.kind === 'device' && !DEVICE_BINDING_ENABLED) return;
    if (selectedRequest?.kind === 'device') {
      await onDeviceDecision?.(requestId, nextStatus, note);
    } else if (selectedRequest?.kind === 'password') {
      await onPasswordDecision?.(requestId, nextStatus, note);
    } else if (selectedRequest?.kind === 'late') {
      await onLateDecision?.(requestId, nextStatus, note);
    } else {
      await onDecision(requestId, nextStatus, note);
    }
    setSelectedRequestId(null);
  };

  const handleEmployeeSave = async (employeeData) => {
    await onSaveEmployee(employeeData);
    setIsEmployeeFormOpen(false);
  };

  const handleExportXls = async () => {
    if (exportingXls) return;
    setExportingXls(true);
    setExportError('');
    setShowIosExportHint(false);
    try {
      const selectedOption = exportPeriodOptions.find(
        (option) => option.startIso === selectedExportStart
      );
      const days = getRecapPeriodDays(selectedOption ? selectedExportStart : getTodayIso());
      const exportAttendance = onEnsurePeriodLoaded
        ? (await onEnsurePeriodLoaded(days[0].iso)) || attendanceRecords
        : attendanceRecords;

      const employeeMap = new Map();
      employees.forEach((emp) => {
        if (emp.id) employeeMap.set(emp.id, emp);
      });

      requests.forEach((req) => {
        if (!req.employeeId || employeeMap.has(req.employeeId) || !req.employeeName) return;
        employeeMap.set(req.employeeId, {
          id: req.employeeId,
          name: req.employeeName,
          offWeekdays: [],
        });
      });

      const exportEmployees = Array.from(employeeMap.values());
      const html = buildExcelHtml(days, exportEmployees, requests, exportAttendance);
      const blob = new Blob(['\uFEFF' + html], {
        type: 'application/vnd.ms-excel;charset=utf-8;',
      });

      const endDateIso = days[days.length - 1].iso;
      const endDateObj = parseIsoDate(endDateIso);
      const endMonthSlug = ID_MONTHS_UPPER[endDateObj.getMonth()].toLowerCase();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `absensi-kehadiran-${endMonthSlug}-${endDateObj.getFullYear()}.xls`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      if (/iPhone|iPad|iPod/.test(navigator.userAgent)) {
        setShowIosExportHint(true);
      }
    } catch (err) {
      setExportError(
        mapUserError(err, 'Gagal mengekspor laporan .xls. Periksa koneksi lalu coba lagi.')
      );
    } finally {
      setExportingXls(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Persetujuan HR</h1>
          <p>
            Tinjau pengajuan cuti, izin sakit, izin terlambat
            {DEVICE_BINDING_ENABLED ? ', izin perangkat baru' : ''}, dan ganti password karyawan.
          </p>
        </div>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn"
            onClick={() => setIsShiftSettingsOpen(true)}
          >
            <ClockIcon />
            <span>Jadwal Shift</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setIsOfficeLocationOpen(true)}
          >
            <MapPinIcon />
            <span>Lokasi Kantor</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setIsEmployeeFormOpen(true)}
          >
            <PlusIcon />
            <span>Tambah Karyawan</span>
          </button>
          <select
            className="select-control"
            aria-label="Periode ekspor .xls"
            value={selectedExportOption ? selectedExportOption.startIso : selectedExportStart}
            onChange={(e) => setSelectedExportStart(e.target.value)}
            disabled={exportingXls}
          >
            {exportPeriodOptions.map((option) => (
              <option key={option.startIso} value={option.startIso}>
                {option.shortLabel}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`btn btn-primary${exportingXls ? ' btn--loading' : ''}`}
            onClick={handleExportXls}
            disabled={exportingXls}
          >
            Ekspor .xls ({exportPeriodLabel})
          </button>
        </div>
      </div>

      {exportError && (
        <div className="field-error" role="alert" style={{ marginBottom: '12px' }}>
          {exportError}
        </div>
      )}

      {showIosExportHint && !exportError && (
        <p className="modal-info-meta" role="status" style={{ marginBottom: '12px' }}>
          Jika file terbuka di Safari, ketuk Bagikan → Simpan ke File.
        </p>
      )}

      <section className="panel" aria-label="Daftar pengajuan persetujuan HR">
        <div className="filter-bar approvals-filter-bar">
          <div className="approvals-filter-group">
            <div className="tabs-bar" role="tablist" aria-label="Filter status pengajuan">
              {TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab}
                  className={`tab-btn ${activeTab === tab ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab)}
                >
                  <span>{tab}</span>
                  <span className="nav-pill-count">{counts[tab]}</span>
                </button>
              ))}
            </div>

            <div className="kind-tabs" role="group" aria-label="Filter jenis pengajuan">
              {KIND_FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={`kind-tab${kindFilter === item.value ? ' active' : ''}`}
                  aria-pressed={kindFilter === item.value}
                  onClick={() => setKindFilter(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="search-box">
            <SearchIcon />
            <input
              type="search"
              aria-label="Cari pengajuan"
              placeholder="Cari nama atau jenis pengajuan..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div
          className={`table-scroll approvals-table-wrap${filteredRequests.length > 3 ? ' is-scrollable' : ''}`}
          role="region"
          aria-label="Tabel daftar pengajuan"
          tabIndex={0}
        >
          <table className="data-table">
            <thead>
              <tr>
                <th>Nama Karyawan</th>
                <th>Jenis Pengajuan</th>
                <th>Tanggal / Durasi</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="empty-state">
                    {emptyRequestMessage}
                  </td>
                </tr>
              ) : (
                filteredRequests.map((req) => {
                  const isDevice = req.kind === 'device';
                  const isPassword = req.kind === 'password';
                  const isLate = req.kind === 'late';
                  const duration =
                    isDevice || isPassword || isLate
                      ? 0
                      : countDurationDays(req.startDate, req.endDate);
                  const dateLabel =
                    isDevice || isPassword
                      ? formatShortDateId(req.submittedAt)
                      : isLate
                        ? formatShortDateId(req.attendanceDate)
                        : req.startDate === req.endDate
                          ? formatShortDateId(req.startDate)
                          : `${formatShortDateId(req.startDate)} – ${formatShortDateId(req.endDate)}`;
                  const lateSubmeta = [
                    req.officeName,
                    req.shiftLabel,
                    req.requestedTime ? `${String(req.requestedTime).replace(':', '.')} WITA` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  const passwordSubmeta =
                    req.status === 'Menunggu'
                      ? 'Menunggu izin HR'
                      : req.status === 'Ditolak'
                        ? 'Ditolak HR'
                        : req.usedAt
                          ? 'Sudah dipakai'
                          : req.expiresAt && Date.parse(req.expiresAt) <= Date.now()
                            ? 'Kedaluwarsa'
                            : 'Aktif (24 jam)';

                  return (
                    <tr key={`${req.kind}-${req.id}`}>
                      <td data-label="Nama Karyawan">
                        <div className="emp-cell">
                          <div>
                            <strong>{req.employeeName}</strong>
                            <span>{req.division}</span>
                          </div>
                        </div>
                      </td>
                      <td data-label="Jenis Pengajuan">
                        <div>{req.type}</div>
                        {isDevice && req.conflictEmployeeName && (
                          <span className="device-conflict-tag">
                            HP milik {req.conflictEmployeeName}
                          </span>
                        )}
                      </td>
                      <td data-label="Tanggal">
                        <div>{dateLabel}</div>
                        <div className="table-submeta">
                          {isDevice
                            ? req.requestedDeviceLabel
                            : isPassword
                              ? passwordSubmeta
                              : isLate
                                ? lateSubmeta || 'Pengajuan terlambat'
                                : `${duration} hari`}
                        </div>
                      </td>
                      <td data-label="Status">
                        <StatusBadge status={req.status} />
                      </td>
                      <td data-label="Aksi">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          aria-label={`Tinjau pengajuan ${req.employeeName}`}
                          onClick={() => setSelectedRequestId(req.id)}
                        >
                          Tinjau
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AnomalyPanel
        records={currentPeriodAttendance}
        employees={employees}
        todayIso={todayIso}
      />

      {isEmployeeFormOpen && (
        <EmployeeFormModal
          key="new-employee-approvals"
          isOpen={isEmployeeFormOpen}
          onClose={() => setIsEmployeeFormOpen(false)}
          employee={null}
          offices={offices}
          onSaveEmployee={handleEmployeeSave}
        />
      )}

      {isShiftSettingsOpen && (
        <ShiftSettingsModal
          isOpen={isShiftSettingsOpen}
          onClose={() => setIsShiftSettingsOpen(false)}
          offices={offices}
          officeShifts={officeShifts}
          onSaveOfficeShift={onSaveOfficeShift}
        />
      )}

      {isOfficeLocationOpen && (
        <OfficeLocationModal
          isOpen={isOfficeLocationOpen}
          onClose={() => setIsOfficeLocationOpen(false)}
          offices={offices}
          onSaveOfficeLocation={onUpdateOfficeLocation}
        />
      )}

      {selectedRequest && (
        <ApprovalDetailModal
          key={selectedRequest.id}
          request={selectedRequest}
          isOpen={Boolean(selectedRequest)}
          onClose={() => setSelectedRequestId(null)}
          onDecision={handleDecision}
          attendanceRecords={attendanceRecords}
          requests={requests}
        />
      )}
    </>
  );
}
