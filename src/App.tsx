/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Camera, Calendar, FileText, CheckSquare, BarChart3, Settings,
  User, LogOut, MapPin, Clock, Shield, AlertCircle, CheckCircle2,
  XCircle, RefreshCw, Download, Plus, Eye, EyeOff, ChevronLeft,
  ChevronRight, Image as ImageIcon, Map, Search, Building2, Users,
  Lock, Check, X, Sparkles, Navigation, RotateCcw
} from 'lucide-react';
import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously, signInWithCustomToken } from "firebase/auth";
import { getFirestore, doc, setDoc, onSnapshot, collection } from "firebase/firestore";

// ==========================================
// CONSTANTS & DEFAULTS
// ==========================================
const SESSION_KEY = 'kdmp_absenku_redwhite_session_uid';
const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const DEFAULT_ACCOUNTS = [
  { id: 'BA', username: 'bait', pin: '123456', name: 'Bait Abilla', jabatan: 'Manajer KDMP', role: 'manager', offset: 0, annualLeave: 12, active: true },
  { id: 'IQ', username: 'irva', pin: '123456', name: 'Irva Nurul Qolbi', jabatan: 'Kasir', role: 'staff', offset: 2, annualLeave: 12, active: true },
  { id: 'AS', username: 'asep', pin: '123456', name: 'Asep Muhamad Sopandi', jabatan: 'Pramuniaga', role: 'staff', offset: 4, annualLeave: 12, active: true }
];

const DEFAULT_SETTINGS = {
  storeName: 'Toko Ritel KDMP Pusat',
  startTime: '08:00',
  endTime: '17:00',
  toleranceMinutes: 15,
  lat: -6.732023,
  lng: 108.552315,
  radiusMeters: 100,
  anchorDate: '2026-01-01'
};

export default function App() {
  // Firebase & Sync State
  const [db, setDb] = useState<any>(null);
  const [fbUser, setFbUser] = useState<any>(null);
  const [isCloudSync, setIsCloudSync] = useState<boolean>(false);

  // App State
  const [loggedInUserId, setLoggedInUserId] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<any[]>(DEFAULT_ACCOUNTS);
  const [settings, setSettings] = useState<any>(DEFAULT_SETTINGS);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);

  // Navigation & UI State
  const [activeTab, setActiveTab] = useState<string>('absen');
  const [loginUsername, setLoginUsername] = useState<string>('');
  const [loginPin, setLoginPin] = useState<string>('');
  const [showLoginPassword, setShowLoginPassword] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Clock
  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  // Camera & GPS State
  const [videoStream, setVideoStream] = useState<MediaStream | null>(null);
  const [currentFacingMode, setCurrentFacingMode] = useState<'user' | 'environment'>('user');
  const [currentGPS, setCurrentGPS] = useState<any>(null);
  const [gpsStatus, setGpsStatus] = useState<string>('Belum Aktif');
  const [permissionGuideMsg, setPermissionGuideMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (videoRef.current && videoStream) {
      videoRef.current.srcObject = videoStream;
      videoRef.current.play().catch(() => {});
    }
  }, [videoStream]);

  // Calendar State
  const [calendarDate, setCalendarDate] = useState<Date>(new Date());
  const [calendarFilter, setCalendarFilter] = useState<string>('all');

  // Request State
  const [selectedRequestType, setSelectedRequestType] = useState<string>('ganti_libur');
  const [reqOrigOff, setReqOrigOff] = useState<string>('');
  const [reqNewOff, setReqNewOff] = useState<string>('');
  const [reqStartDate, setReqStartDate] = useState<string>('');
  const [reqEndDate, setReqEndDate] = useState<string>('');
  const [reqReason, setReqReason] = useState<string>('');
  const [pendingDoctorFile, setPendingDoctorFile] = useState<any>(null);
  const [reqFormError, setReqFormError] = useState<string | null>(null);

  // Manager Approval & Rekap
  const [approvalStatusFilter, setApprovalStatusFilter] = useState<string>('menunggu');
  const [rekapMonth, setRekapMonth] = useState<string>(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  });

  // Modal State
  const [modalData, setModalData] = useState<{ title: string; content: React.ReactNode } | null>(null);

  // Toast Notifications
  const [toasts, setToasts] = useState<Array<{ id: number; msg: string; type: 'success' | 'error' }>>([]);

  const appId = (typeof window !== 'undefined' && (window as any).__app_id) || 'kdmp-absenku-redwhite';

  // ==========================================
  // TOAST HELPER
  // ==========================================
  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, msg, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3500);
  };

  // ==========================================
  // LIVE CLOCK
  // ==========================================
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // ==========================================
  // FIREBASE INITIALIZATION & SYNC
  // ==========================================
  useEffect(() => {
    async function initFirebaseApp() {
      try {
        const win = window as any;
        if (!win.__firebase_config) {
          setIsCloudSync(false);
          loadLocalStorageFallback();
          return;
        }
        const firebaseConfig = JSON.parse(win.__firebase_config);
        const app = initializeApp(firebaseConfig);
        const auth = getAuth(app);
        const firestore = getFirestore(app);
        setDb(firestore);

        let user = null;
        if (win.__initial_auth_token) {
          const cred = await signInWithCustomToken(auth, win.__initial_auth_token);
          user = cred.user;
        } else {
          const cred = await signInAnonymously(auth);
          user = cred.user;
        }
        setFbUser(user);
        setIsCloudSync(true);

        // Firestore Realtime Subscriptions
        const accountsCol = collection(firestore, 'artifacts', appId, 'public', 'data', 'accounts');
        onSnapshot(accountsCol, async (snap: any) => {
          if (snap.empty) {
            for (const acc of DEFAULT_ACCOUNTS) {
              await setDoc(doc(firestore, 'artifacts', appId, 'public', 'data', 'accounts', acc.id), acc);
            }
          } else {
            setAccounts(snap.docs.map((d: any) => d.data()));
          }
        }, (err: any) => console.warn('Accounts snapshot error:', err));

        const settingsRef = doc(firestore, 'artifacts', appId, 'public', 'data', 'settings', 'store_config');
        onSnapshot(settingsRef, async (snap: any) => {
          if (!snap.exists()) {
            await setDoc(settingsRef, DEFAULT_SETTINGS);
          } else {
            setSettings({ ...DEFAULT_SETTINGS, ...snap.data() });
          }
        }, (err: any) => console.warn('Settings snapshot error:', err));

        const attendanceCol = collection(firestore, 'artifacts', appId, 'public', 'data', 'attendance');
        onSnapshot(attendanceCol, (snap: any) => {
          const list = snap.docs.map((d: any) => d.data()).sort((a: any, b: any) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setAttendance(list);
        }, (err: any) => console.warn('Attendance snapshot error:', err));

        const requestsCol = collection(firestore, 'artifacts', appId, 'public', 'data', 'requests');
        onSnapshot(requestsCol, (snap: any) => {
          const list = snap.docs.map((d: any) => d.data()).sort((a: any, b: any) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setRequests(list);
        }, (err: any) => console.warn('Requests snapshot error:', err));

      } catch (err) {
        console.warn('Firebase error, fallback to local:', err);
        setIsCloudSync(false);
        loadLocalStorageFallback();
      }
    }

    initFirebaseApp();
  }, [appId]);

  function loadLocalStorageFallback() {
    try {
      const localAcc = localStorage.getItem('kdmp_accounts');
      if (localAcc) setAccounts(JSON.parse(localAcc));
      const localSet = localStorage.getItem('kdmp_settings');
      if (localSet) setSettings(JSON.parse(localSet));
      const localAtt = localStorage.getItem('kdmp_attendance');
      if (localAtt) setAttendance(JSON.parse(localAtt));
      const localReq = localStorage.getItem('kdmp_requests');
      if (localReq) setRequests(JSON.parse(localReq));
    } catch (_) {}
  }

  // Session Restore
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_KEY);
      if (saved && accounts.some(a => a.id === saved)) {
        setLoggedInUserId(saved);
      }
    } catch (_) {}
  }, [accounts]);

  // Write Helpers
  const saveAccountData = async (acc: any) => {
    const updated = accounts.map(a => a.id === acc.id ? acc : a);
    if (!accounts.some(a => a.id === acc.id)) updated.push(acc);
    setAccounts(updated);
    try { localStorage.setItem('kdmp_accounts', JSON.stringify(updated)); } catch (_) {}
    if (db && fbUser) {
      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'accounts', acc.id), acc);
    }
  };

  const saveSettingsData = async (newSet: any) => {
    setSettings(newSet);
    try { localStorage.setItem('kdmp_settings', JSON.stringify(newSet)); } catch (_) {}
    if (db && fbUser) {
      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'settings', 'store_config'), newSet);
    }
  };

  const saveAttendanceData = async (rec: any) => {
    const updated = [rec, ...attendance];
    setAttendance(updated);
    try { localStorage.setItem('kdmp_attendance', JSON.stringify(updated)); } catch (_) {}
    if (db && fbUser) {
      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'attendance', rec.id), rec);
    }
  };

  const saveRequestData = async (req: any) => {
    const idx = requests.findIndex(r => r.id === req.id);
    const updated = idx >= 0 ? requests.map(r => r.id === req.id ? req : r) : [req, ...requests];
    setRequests(updated);
    try { localStorage.setItem('kdmp_requests', JSON.stringify(updated)); } catch (_) {}
    if (db && fbUser) {
      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'requests', req.id), req);
    }
  };

  // ==========================================
  // AUTHENTICATION
  // ==========================================
  const getCurrentUser = () => accounts.find(a => a.id === loggedInUserId) || null;

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const uname = loginUsername.trim().toLowerCase();
    const pin = loginPin.trim();

    const found = accounts.find(a => a.username.toLowerCase() === uname && a.pin === pin);
    if (!found) {
      setLoginError('Username atau PIN salah.');
      return;
    }
    if (found.active === false) {
      setLoginError('Akun Anda sedang dinonaktifkan. Hubungi Manajer.');
      return;
    }

    setLoginError(null);
    setLoggedInUserId(found.id);
    try { sessionStorage.setItem(SESSION_KEY, found.id); } catch (_) {}
    setLoginUsername('');
    setLoginPin('');
    setActiveTab('absen');
    showToast(`Selamat datang, ${found.name}!`, 'success');
  };

  const confirmLogout = () => {
    stopCamera();
    setLoggedInUserId(null);
    try { sessionStorage.removeItem(SESSION_KEY); } catch (_) {}
    setModalData(null);
    showToast('Anda telah keluar dari akun.', 'success');
  };

  const openLogoutModal = () => {
    const user = getCurrentUser();
    setModalData({
      title: '🚪 Konfirmasi Keluar',
      content: (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Apakah Anda yakin ingin keluar dari akun <strong>{user?.name}</strong>?</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => setModalData(null)} className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Batal</button>
            <button onClick={confirmLogout} className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold">Ya, Keluar</button>
          </div>
        </div>
      )
    });
  };

  // ==========================================
  // DATE & 5-1 SHIFT SCHEDULE LOGIC
  // ==========================================
  const formatDateStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const parseDateStr = (str: string) => {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const formatIndoDate = (d: Date) => `${HARI_ID[d.getDay()]}, ${d.getDate()} ${BULAN_ID[d.getMonth()]} ${d.getFullYear()}`;
  const getTodayStr = () => formatDateStr(new Date());

  const isRoutineOffDay = (empId: string, dateStr: string) => {
    const emp = accounts.find(a => a.id === empId);
    if (!emp) return false;
    const epoch = parseDateStr(settings.anchorDate || '2026-01-01');
    const target = parseDateStr(dateStr);
    const diffDays = Math.floor((target.getTime() - epoch.getTime()) / (1000 * 60 * 60 * 24));
    const offset = Number(emp.offset) || 0;
    const cycleIndex = (((diffDays + offset) % 6) + 6) % 6;
    return cycleIndex === 5; // 5 hari kerja (0..4), 1 hari libur (5)
  };

  const checkWorkAttendance = (empId: string, dateStr: string, isSwapped: boolean) => {
    const masuk = attendance.find(a => a.empId === empId && a.dateStr === dateStr && a.type === 'masuk');
    if (masuk) {
      if (masuk.status === 'terlambat') {
        return { code: 'terlambat', label: `Terlambat ${masuk.lateMinutes}m`, emoji: '⏰', dot: '🟡', pillClass: 'bg-amber-100 text-amber-800 border-amber-200' };
      }
      return { code: 'hadir', label: 'Hadir Tepat', emoji: '✅', dot: '🟢', pillClass: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
    }
    return {
      code: 'kerja',
      label: isSwapped ? 'Kerja (Tukar)' : 'Jadwal Kerja',
      emoji: '✅',
      dot: '🟢',
      pillClass: 'bg-red-50 text-red-700 border-red-200'
    };
  };

  const getEmployeeDayStatus = (empId: string, dateStr: string) => {
    const approved = requests.filter(r => r.empId === empId && r.status === 'disetujui');
    for (const req of approved) {
      if (req.type === 'sakit' && dateStr >= req.startDate && dateStr <= req.endDate) {
        return { code: 'sakit', label: 'Sakit', emoji: '🔴', dot: '🔴', pillClass: 'bg-rose-100 text-rose-800 border-rose-200' };
      }
      if (req.type === 'cuti' && dateStr >= req.startDate && dateStr <= req.endDate) {
        return { code: 'cuti', label: 'Cuti', emoji: '🟠', dot: '🟠', pillClass: 'bg-orange-100 text-orange-800 border-orange-200' };
      }
      if (req.type === 'izin' && dateStr >= req.startDate && dateStr <= req.endDate) {
        return { code: 'izin', label: 'Izin', emoji: '🟣', dot: '🟣', pillClass: 'bg-purple-100 text-purple-800 border-purple-200' };
      }
      if (req.type === 'ganti_libur') {
        if (dateStr === req.newOffDate) {
          return { code: 'ganti_libur', label: 'Ganti Libur', emoji: '🔄', dot: '🔄', pillClass: 'bg-sky-100 text-sky-800 border-sky-200' };
        }
        if (dateStr === req.origOffDate) {
          return checkWorkAttendance(empId, dateStr, true);
        }
      }
    }

    if (isRoutineOffDay(empId, dateStr)) {
      return { code: 'libur', label: 'Libur 5-1', emoji: '🔵', dot: '🔵', pillClass: 'bg-blue-100 text-blue-800 border-blue-200' };
    }
    return checkWorkAttendance(empId, dateStr, false);
  };

  const getRemainingCuti = (empId: string) => {
    const emp = accounts.find(a => a.id === empId);
    if (!emp) return 0;
    let used = 0;
    requests
      .filter(r => r.empId === empId && r.type === 'cuti' && r.status === 'disetujui')
      .forEach(r => {
        const days = Math.max(1, Math.floor((parseDateStr(r.endDate).getTime() - parseDateStr(r.startDate).getTime()) / 86400000) + 1);
        used += days;
      });
    return Math.max(0, (emp.annualLeave || 12) - used);
  };

  // ==========================================
  // CAMERA, GPS & WATERMARK
  // ==========================================
  const calcDistanceMeters = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371e3;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  };

  const refreshGPS = () => {
    if (!navigator.geolocation) {
      setPermissionGuideMsg('Perangkat atau browser Anda tidak mendukung fitur GPS.');
      showToast('Browser tidak mendukung GPS.', 'error');
      return;
    }
    setGpsStatus('Mencari GPS...');
    navigator.geolocation.getCurrentPosition(
      pos => {
        setPermissionGuideMsg(null);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const distanceM = calcDistanceMeters(lat, lng, Number(settings.lat), Number(settings.lng));
        setCurrentGPS({ lat, lng, accuracy: pos.coords.accuracy, distanceM });
        setGpsStatus(distanceM <= Number(settings.radiusMeters) ? 'Dalam Radius ✓' : 'Di Luar Radius ⚠️');
      },
      () => {
        setGpsStatus('GPS Ditolak');
        setPermissionGuideMsg('Akses Lokasi GPS ditolak atau tidak tersedia. Izinkan akses lokasi di browser Anda.');
        showToast('Gagal mendeteksi lokasi GPS.', 'error');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const startCameraAndGPS = async () => {
    stopCamera();
    setPermissionGuideMsg(null);
    refreshGPS();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPermissionGuideMsg('Browser Anda tidak mendukung akses kamera langsung melalui HTTPS.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: currentFacingMode, width: { ideal: 720 }, height: { ideal: 540 } },
        audio: false
      });
      setVideoStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      showToast('Kamera & GPS aktif!', 'success');
    } catch {
      setPermissionGuideMsg('Izin Kamera ditolak atau kamera tidak ditemukan. Pastikan memberikan izin akses.');
      showToast('Kamera tidak dapat diakses.', 'error');
    }
  };

  const switchCameraFacing = () => {
    setCurrentFacingMode(prev => (prev === 'user' ? 'environment' : 'user'));
    startCameraAndGPS();
  };

  const stopCamera = () => {
    if (videoStream) {
      videoStream.getTracks().forEach(t => t.stop());
      setVideoStream(null);
    }
  };

  const captureAttendance = async (type: 'masuk' | 'pulang') => {
    const emp = getCurrentUser();
    if (!emp || !videoRef.current || !canvasRef.current) return;
    if (!currentGPS) {
      showToast('Lokasi GPS belum terdeteksi. Perbarui GPS terlebih dahulu.', 'error');
      refreshGPS();
      return;
    }
    const now = new Date();
    const dateStr = formatDateStr(now);
    const timeStr = now.toTimeString().slice(0, 8);

    if (attendance.some(a => a.empId === emp.id && a.dateStr === dateStr && a.type === type)) {
      showToast(`Anda sudah melakukan Absen ${type === 'masuk' ? 'Masuk' : 'Pulang'} hari ini.`, 'error');
      return;
    }

    let status = type === 'masuk' ? 'tepat' : 'pulang';
    let lateMinutes = 0;
    if (type === 'masuk') {
      const [sh, sm] = settings.startTime.split(':').map(Number);
      const diff = (now.getHours() * 60 + now.getMinutes()) - (sh * 60 + sm);
      if (diff > Number(settings.toleranceMinutes)) {
        status = 'terlambat';
        lateMinutes = diff;
      }
    }

    const outOfArea = currentGPS.distanceM > Number(settings.radiusMeters);
    let statusLabel = type === 'pulang'
      ? 'ABSEN PULANG'
      : (status === 'terlambat' ? `TERLAMBAT ${lateMinutes}M` : 'TEPAT WAKTU');
    statusLabel += outOfArea ? ' • DI LUAR RADIUS' : ' • DALAM RADIUS';

    const canvas = canvasRef.current;
    canvas.width = 720;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (currentFacingMode === 'user') {
      ctx.save();
      ctx.scale(-1, 1);
      ctx.drawImage(videoRef.current, -720, 0, 720, 540);
      ctx.restore();
    } else {
      ctx.drawImage(videoRef.current, 0, 0, 720, 540);
    }

    // Watermark Overlay
    const grad = ctx.createLinearGradient(0, 540 - 135, 0, 540);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.35, 'rgba(15,23,42,0.85)');
    grad.addColorStop(1, 'rgba(15,23,42,0.98)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 540 - 135, 720, 135);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f87171'; // red accent
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`📍 ${settings.storeName.toUpperCase()}`, 16, 540 - 76);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 19px sans-serif';
    ctx.fillText(emp.name, 16, 540 - 48);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '13px sans-serif';
    ctx.fillText(`${emp.jabatan} • ${statusLabel}`, 16, 540 - 22);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#fcd34d';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(`${timeStr} WIB`, 720 - 16, 540 - 68);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '12px sans-serif';
    ctx.fillText(formatIndoDate(now), 720 - 16, 540 - 44);

    ctx.fillStyle = '#fca5a5';
    ctx.font = '11px monospace';
    const gpsTxt = `${currentGPS.lat.toFixed(5)}, ${currentGPS.lng.toFixed(5)} (${currentGPS.distanceM}m)`;
    ctx.fillText(gpsTxt, 720 - 16, 540 - 22);

    const photoDataUrl = canvas.toDataURL('image/jpeg', 0.75);
    const record = {
      id: `att-${emp.id}-${Date.now()}`,
      empId: emp.id,
      dateStr,
      type,
      timeStr,
      status,
      lateMinutes,
      outOfArea,
      lat: currentGPS.lat,
      lng: currentGPS.lng,
      distanceM: currentGPS.distanceM,
      photoDataUrl,
      createdAt: now.toISOString()
    };

    await saveAttendanceData(record);
    showToast(`Absen ${type === 'masuk' ? 'Masuk' : 'Pulang'} berhasil pukul ${timeStr} WIB!`, 'success');
  };

  // ==========================================
  // REQUEST SUBMISSION
  // ==========================================
  const handleDoctorFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) { setPendingDoctorFile(null); return; }
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new window.Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const maxW = 600;
        const scale = Math.min(1, maxW / img.width);
        c.width = img.width * scale;
        c.height = img.height * scale;
        const cx = c.getContext('2d');
        cx?.drawImage(img, 0, 0, c.width, c.height);
        setPendingDoctorFile({ name: file.name, dataUrl: c.toDataURL('image/jpeg', 0.65) });
      };
      img.src = ev.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = getCurrentUser();
    if (!user) return;
    setReqFormError(null);

    const req = {
      id: `req-${user.id}-${Date.now()}`,
      empId: user.id,
      type: selectedRequestType,
      reason: reqReason.trim(),
      status: 'menunggu',
      managerNote: '',
      createdAt: new Date().toISOString()
    } as any;

    if (selectedRequestType === 'ganti_libur') {
      if (!reqOrigOff || !reqNewOff || reqOrigOff === reqNewOff) {
        setReqFormError('Pilih tanggal libur asal dan pengganti yang berbeda.');
        return;
      }
      req.origOffDate = reqOrigOff;
      req.newOffDate = reqNewOff;
    } else {
      if (!reqStartDate || !reqEndDate || reqEndDate < reqStartDate) {
        setReqFormError('Rentang tanggal pengajuan tidak valid.');
        return;
      }
      req.startDate = reqStartDate;
      req.endDate = reqEndDate;
      if (selectedRequestType === 'sakit') {
        if (!pendingDoctorFile) {
          setReqFormError('Surat Dokter WAJIB diunggah untuk pengajuan sakit.');
          return;
        }
        req.doctorFileName = pendingDoctorFile.name;
        req.doctorFileData = pendingDoctorFile.dataUrl;
      }
    }

    await saveRequestData(req);
    setReqReason('');
    setReqOrigOff('');
    setReqNewOff('');
    setReqStartDate('');
    setReqEndDate('');
    setPendingDoctorFile(null);
    showToast('Pengajuan berhasil dikirim!', 'success');
  };

  // ==========================================
  // RENDER HELPERS
  // ==========================================
  const user = getCurrentUser();
  const isManager = user?.role === 'manager';
  const pendingRequestsCount = requests.filter(r => r.status === 'menunggu').length;

  const navItems = isManager ? [
    { id: 'absen', icon: <Camera className="w-4 h-4" />, label: 'Absen' },
    { id: 'kalender', icon: <Calendar className="w-4 h-4" />, label: 'Kalender' },
    { id: 'pengajuan', icon: <FileText className="w-4 h-4" />, label: 'Ajukan' },
    { id: 'persetujuan', icon: <CheckSquare className="w-4 h-4" />, label: 'Persetujuan', badge: pendingRequestsCount },
    { id: 'rekap', icon: <BarChart3 className="w-4 h-4" />, label: 'Rekap' },
    { id: 'pengaturan', icon: <Settings className="w-4 h-4" />, label: 'Pengaturan' }
  ] : [
    { id: 'absen', icon: <Camera className="w-4 h-4" />, label: 'Absen' },
    { id: 'kalender', icon: <Calendar className="w-4 h-4" />, label: 'Kalender' },
    { id: 'pengajuan', icon: <FileText className="w-4 h-4" />, label: 'Pengajuan' },
    { id: 'profil', icon: <User className="w-4 h-4" />, label: 'Profil' }
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 font-sans selection:bg-red-500 selection:text-white">
      {/* Toast Container */}
      <div className="fixed bottom-20 md:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`pointer-events-auto px-4 py-3 rounded-2xl shadow-xl text-xs font-bold flex items-center gap-2 animate-fade-in ${t.type === 'error' ? 'bg-rose-600 text-white' : 'bg-slate-900 text-white border border-slate-700'}`}>
            <span>{t.type === 'error' ? '⚠️' : '✅'}</span>
            <span>{t.msg}</span>
          </div>
        ))}
      </div>

      {/* Modal */}
      {modalData && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setModalData(null)}>
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200 animate-fade-in" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-slate-100 sticky top-0 bg-white z-10">
              <h3 className="text-base font-extrabold text-slate-900">{modalData.title}</h3>
              <button onClick={() => setModalData(null)} className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 font-bold">✕</button>
            </div>
            <div className="p-4 sm:p-5">{modalData.content}</div>
          </div>
        </div>
      )}

      {/* ==================== LOGIN SCREEN ==================== */}
      {!loggedInUserId ? (
        <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-red-950 via-slate-900 to-rose-950">
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-red-100 overflow-hidden">
            <div className="bg-gradient-to-r from-red-600 to-rose-700 p-6 text-center text-white relative">
              <div className="absolute top-3 right-3">
                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${isCloudSync ? 'bg-emerald-500/30 text-emerald-100 border border-emerald-400/40' : 'bg-amber-500/30 text-amber-100 border border-amber-400/40'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${isCloudSync ? 'bg-emerald-300' : 'bg-amber-300'} animate-pulse`}></span>
                  {isCloudSync ? 'Cloud Sync' : 'Mode Lokal'}
                </span>
              </div>
              <div className="w-16 h-16 mx-auto rounded-2xl bg-white/25 backdrop-blur-md flex items-center justify-center text-3xl font-extrabold shadow-inner mb-3 border border-white/40">
                🇮🇩
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight">KDMP AbsenKu</h1>
              <p className="text-xs text-red-100 mt-1 font-medium">Sistem Absensi & Jadwal Kerja Ritel (Tema Merah Putih)</p>
            </div>

            <div className="p-6 sm:p-7 space-y-5">
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider mb-1.5">Username</label>
                  <input
                    type="text"
                    required
                    value={loginUsername}
                    onChange={e => setLoginUsername(e.target.value)}
                    placeholder="Masukkan username (cth: bait)"
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider mb-1.5">Password / PIN</label>
                  <div className="relative">
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      required
                      value={loginPin}
                      onChange={e => setLoginPin(e.target.value)}
                      placeholder="Masukkan PIN / Password (cth: 123456)"
                      className="w-full rounded-xl border border-slate-300 pl-4 pr-12 py-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                      className="absolute inset-y-0 right-0 px-3.5 flex items-center text-slate-400 hover:text-slate-700 transition"
                    >
                      {showLoginPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                {loginError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" /> <span>{loginError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-sm shadow-lg shadow-red-600/25 transition active:scale-[0.99]"
                >
                  🔐 Masuk ke Akun
                </button>
              </form>


            </div>
          </div>
        </div>
      ) : (
        /* ==================== MAIN APP SHELL ==================== */
        <div className="min-h-screen flex flex-col pb-20 md:pb-6">
          {/* HEADER */}
          <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-sm">
            <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-red-600 to-rose-700 text-white flex items-center justify-center shadow-md font-extrabold text-lg shrink-0">
                  KD
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 truncate">
                      KDMP <span className="text-red-600">AbsenKu</span>
                    </h1>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${isCloudSync ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'} shrink-0`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${isCloudSync ? 'bg-emerald-500' : 'bg-amber-500'}`}></span>
                      {isCloudSync ? 'Cloud Sync' : 'Lokal'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-medium truncate">{settings.storeName}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <div className="text-right hidden sm:block">
                  <div className="text-xs sm:text-sm font-extrabold text-slate-900 leading-tight">{user.name}</div>
                  <div className="text-[11px] font-semibold text-red-600">{user.jabatan}</div>
                </div>
                <button
                  onClick={() => setActiveTab('profil')}
                  className="w-9 h-9 rounded-xl bg-slate-900 text-white font-extrabold text-xs flex items-center justify-center shadow-sm hover:bg-red-600 transition"
                  title="Profil & Ganti PIN"
                >
                  {user.id}
                </button>
                <button
                  onClick={openLogoutModal}
                  className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition flex items-center gap-1"
                  title="Keluar"
                >
                  <LogOut className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Keluar</span>
                </button>
              </div>
            </div>

            {/* Desktop Navigation */}
            <nav className="hidden md:block max-w-6xl mx-auto px-6 pb-2.5 pt-1">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                {navItems.map(it => {
                  const isActive = activeTab === it.id;
                  return (
                    <button
                      key={it.id}
                      onClick={() => setActiveTab(it.id)}
                      className={`relative flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition whitespace-nowrap ${isActive ? 'bg-red-600 text-white border-red-600 shadow-sm' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                    >
                      {it.icon} <span>{it.label}</span>
                      {it.badge ? (
                        <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-rose-500 text-white font-extrabold">{it.badge}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </nav>
          </header>

          {/* MAIN CONTENT AREA */}
          <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-5 space-y-6">

            {/* ==================== TAB: ABSEN ==================== */}
            {activeTab === 'absen' && (
              <div className="space-y-5 animate-fade-in">
                {/* Top Row: Live Clock + Schedule */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="bg-gradient-to-br from-red-950 via-slate-900 to-rose-950 text-white rounded-2xl p-5 shadow-md flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold uppercase tracking-wider text-red-300">Waktu Real-Time (WIB)</span>
                        <span className="inline-flex items-center gap-1.5 text-xs bg-white/10 px-2.5 py-1 rounded-full">
                          <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse"></span> Live
                        </span>
                      </div>
                      <div className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums">
                        {currentTime.toTimeString().slice(0, 8)}
                      </div>
                      <div className="text-sm text-slate-300 mt-1 font-medium">{formatIndoDate(currentTime)}</div>
                    </div>
                    <div className="mt-4 pt-4 border-t border-white/15">
                      {(() => {
                        const todayStr = getTodayStr();
                        const st = getEmployeeDayStatus(user.id, todayStr);
                        const masuk = attendance.find(a => a.empId === user.id && a.dateStr === todayStr && a.type === 'masuk');
                        const pulang = attendance.find(a => a.empId === user.id && a.dateStr === todayStr && a.type === 'pulang');
                        const isOff = ['libur', 'ganti_libur', 'izin', 'sakit', 'cuti'].includes(st.code);
                        return (
                          <div className="flex items-center justify-between">
                            <div>
                              <div className="text-[11px] text-slate-300 font-semibold">Jadwal Anda Hari Ini</div>
                              <div className="text-sm font-extrabold mt-0.5">{st.dot} {isOff ? st.label : `${settings.startTime} - ${settings.endTime} WIB`}</div>
                            </div>
                            <div className="text-right text-[11px]">
                              <div className={masuk ? 'text-emerald-300 font-bold' : 'text-slate-400'}>Masuk: {masuk ? masuk.timeStr.slice(0, 5) : '--:--'}</div>
                              <div className={pulang ? 'text-sky-300 font-bold' : 'text-slate-400'}>Pulang: {pulang ? pulang.timeStr.slice(0, 5) : '--:--'}</div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Manager Team Today Summary / Staff Quick Info */}
                  <div className="lg:col-span-2 bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between">
                    {isManager ? (
                      <div>
                        <h2 className="text-base font-extrabold text-slate-900 mb-1">👑 Ringkasan Tim Hari Ini</h2>
                        <p className="text-xs text-slate-500 mb-3">Pantau kehadiran seluruh karyawan secara real-time</p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          {accounts.map(emp => {
                            const todayStr = getTodayStr();
                            const st = getEmployeeDayStatus(emp.id, todayStr);
                            const masuk = attendance.find(a => a.empId === emp.id && a.dateStr === todayStr && a.type === 'masuk');
                            const pulang = attendance.find(a => a.empId === emp.id && a.dateStr === todayStr && a.type === 'pulang');
                            return (
                              <div key={emp.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-2">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div className="w-8 h-8 rounded-lg bg-slate-800 text-white font-extrabold text-xs flex items-center justify-center shrink-0">{emp.id}</div>
                                    <div className="min-w-0">
                                      <div className="text-xs font-extrabold text-slate-900 truncate">{emp.name}</div>
                                      <div className="text-[10px] text-slate-500">{emp.jabatan}</div>
                                    </div>
                                  </div>
                                  {masuk && (
                                    <button
                                      onClick={() => setModalData({
                                        title: `📸 Foto Absen — ${emp.name}`,
                                        content: (
                                          <div>
                                            <img src={masuk.photoDataUrl} alt="Foto Absen" className="w-full rounded-xl border border-slate-200 mb-3" />
                                            <div className="text-xs bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                                              <div>Jam: <strong>{masuk.timeStr} WIB</strong></div>
                                              <div>Jarak: <strong>{masuk.distanceM} m</strong></div>
                                              <a href={`https://www.google.com/maps?q=${masuk.lat},${masuk.lng}`} target="_blank" rel="noopener noreferrer" className="text-red-600 font-bold underline inline-block pt-1">🗺️ Buka Google Maps</a>
                                            </div>
                                          </div>
                                        )
                                      })}
                                      className="px-2 py-1 rounded-lg bg-red-100 hover:bg-red-200 text-red-800 text-[10px] font-bold"
                                    >
                                      Foto
                                    </button>
                                  )}
                                </div>
                                <div className="flex items-center justify-between pt-1 border-t border-slate-200/70">
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.pillClass}`}>{st.dot} {st.label}</span>
                                  <span className="text-[10px] font-mono font-bold text-slate-500">
                                    {masuk ? masuk.timeStr.slice(0, 5) : (st.code === 'kerja' ? 'Belum' : '-')}
                                    {pulang ? ' - ' + pulang.timeStr.slice(0, 5) : ''}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col justify-center h-full space-y-3">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-700 flex items-center justify-center text-2xl font-bold">👋</div>
                          <div>
                            <h2 className="text-base font-extrabold text-slate-900">Halo, {user.name}!</h2>
                            <p className="text-xs text-slate-500">Jabatan: <strong>{user.jabatan}</strong> • Sisa Cuti: <strong>{getRemainingCuti(user.id)} Hari</strong></p>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3 pt-2">
                          {(() => {
                            const todayStr = getTodayStr();
                            const m = attendance.find(a => a.empId === user.id && a.dateStr === todayStr && a.type === 'masuk');
                            const p = attendance.find(a => a.empId === user.id && a.dateStr === todayStr && a.type === 'pulang');
                            return (
                              <>
                                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                                  <div className="text-[11px] font-bold text-emerald-700">Absen Masuk Hari Ini</div>
                                  <div className="text-lg font-extrabold text-emerald-900 mt-0.5">{m ? m.timeStr + ' WIB' : 'Belum Absen'}</div>
                                </div>
                                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200">
                                  <div className="text-[11px] font-bold text-blue-700">Absen Pulang Hari Ini</div>
                                  <div className="text-lg font-extrabold text-blue-900 mt-0.5">{p ? p.timeStr + ' WIB' : 'Belum Absen'}</div>
                                </div>
                              </>
                            );
                          })()}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Camera & GPS Attendance Card */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                        <Camera className="w-5 h-5 text-red-600" /> Kamera Absen Real-Time & Tag Lokasi
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-500">Foto otomatis diberi watermark permanen nama, jabatan, waktu WIB, koordinat GPS & jarak toko.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={startCameraAndGPS}
                        className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold shadow-sm transition flex items-center gap-2"
                      >
                        <Camera className="w-4 h-4" /> Buka Kamera & GPS
                      </button>
                      <button
                        onClick={switchCameraFacing}
                        disabled={!videoStream}
                        className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 border border-slate-200 text-xs sm:text-sm font-bold transition flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-4 h-4" /> Putar
                      </button>
                    </div>
                  </div>

                  {permissionGuideMsg && (
                    <div className="mx-4 sm:mx-5 mt-4 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-1.5">
                      <div className="font-extrabold flex items-center gap-1.5 text-sm">⚠️ Izin Kamera atau Lokasi GPS Dibutuhkan</div>
                      <p className="text-rose-700">{permissionGuideMsg}</p>
                    </div>
                  )}

                  <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Camera Viewport */}
                    <div className="lg:col-span-7">
                      <div className="relative w-full aspect-[4/3] bg-slate-900 rounded-2xl overflow-hidden shadow-inner border border-slate-200 flex items-center justify-center">
                        <div className={`absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-slate-400 z-10 bg-slate-900 ${videoStream ? 'hidden' : 'block'}`}>
                          <Camera className="w-12 h-12 mx-auto mb-3 opacity-50 text-red-500" />
                          <p className="text-sm font-bold text-slate-200">Kamera Belum Aktif</p>
                          <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                            Klik <strong>"Buka Kamera & GPS"</strong> untuk memulai absensi real-time.
                          </p>
                        </div>
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className={`w-full h-full object-cover ${currentFacingMode === 'user' ? 'scale-x-[-1]' : ''}`}
                        />
                        {videoStream && (
                          <>
                            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/55 to-transparent p-3.5 sm:p-4 text-white pointer-events-none z-20">
                              <div className="flex items-end justify-between gap-2">
                                <div className="space-y-0.5">
                                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-600 text-[10px] sm:text-xs font-extrabold uppercase">
                                    📍 {settings.storeName.toUpperCase()}
                                  </div>
                                  <div className="text-sm sm:text-base font-extrabold leading-tight">{user.name}</div>
                                  <div className="text-[11px] sm:text-xs text-slate-200">{user.jabatan}</div>
                                </div>
                                <div className="text-right space-y-0.5">
                                  <div className="text-sm sm:text-base font-extrabold tabular-nums text-amber-300">
                                    {currentTime.toTimeString().slice(0, 8)} WIB
                                  </div>
                                  <div className="text-[10px] sm:text-xs text-slate-200">{formatIndoDate(currentTime)}</div>
                                  <div className="text-[10px] font-mono text-red-300">
                                    {currentGPS ? `${currentGPS.lat.toFixed(5)}, ${currentGPS.lng.toFixed(5)} (${currentGPS.distanceM}m)` : 'GPS Mencari...'}
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-sm text-white text-xs font-bold flex items-center gap-1.5 z-20">
                              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span>
                              <span>LIVE {currentFacingMode === 'user' ? 'DEPAN' : 'BELAKANG'}</span>
                            </div>
                          </>
                        )}
                      </div>
                      <canvas ref={canvasRef} className="hidden" />
                    </div>

                    {/* GPS Info & Actions */}
                    <div className="lg:col-span-5 space-y-4">
                      <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">📍 Status Lokasi GPS</h3>
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${currentGPS ? (currentGPS.distanceM <= Number(settings.radiusMeters) ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800') : 'bg-slate-200 text-slate-600'}`}>
                            {gpsStatus}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                            <div className="text-slate-400 text-[10px] font-semibold">Koordinat</div>
                            <div className="font-mono font-bold text-slate-800 truncate">{currentGPS ? `${currentGPS.lat.toFixed(5)}, ${currentGPS.lng.toFixed(5)}` : '-'}</div>
                          </div>
                          <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                            <div className="text-slate-400 text-[10px] font-semibold">Jarak & Akurasi</div>
                            <div className="font-bold text-slate-800 truncate">{currentGPS ? `${currentGPS.distanceM} m` : '-'}</div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          {currentGPS && (
                            <a href={`https://www.google.com/maps?q=${currentGPS.lat},${currentGPS.lng}`} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-red-600 hover:text-red-700 underline flex items-center gap-1">
                              🗺️ Buka Google Maps
                            </a>
                          )}
                          <button onClick={refreshGPS} className="text-xs font-bold text-slate-600 hover:text-red-600 ml-auto flex items-center gap-1">
                            <RefreshCw className="w-3.5 h-3.5" /> Perbarui GPS
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <button
                            onClick={() => captureAttendance('masuk')}
                            disabled={!videoStream}
                            className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-extrabold text-sm shadow-md transition flex items-center justify-center gap-2"
                          >
                            <span>🟢</span> Absen Masuk
                          </button>
                          <button
                            onClick={() => captureAttendance('pulang')}
                            disabled={!videoStream}
                            className="w-full py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-extrabold text-sm shadow-md transition flex items-center justify-center gap-2"
                          >
                            <span>🔵</span> Absen Pulang
                          </button>
                        </div>
                        <div className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
                          💡 Jam kerja: <strong className="text-slate-700">{settings.startTime} - {settings.endTime}</strong> • Toleransi: <strong className="text-slate-700">{settings.toleranceMinutes}</strong> mnt • Radius: <strong className="text-slate-700">{settings.radiusMeters}</strong> m.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Attendance Gallery */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                        {isManager ? '🖼️ Riwayat Foto Absensi Tim' : '🖼️ Riwayat Foto Absensi Saya'}
                      </h2>
                      <p className="text-xs text-slate-500">Klik foto untuk memperbesar dan melihat detail watermark lokasi</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {attendance
                      .filter((a: any) => isManager || a.empId === user.id)
                      .map((rec: any) => {
                        const emp = accounts.find((a: any) => a.id === rec.empId) || { name: rec.empId };
                        return (
                          <div key={rec.id} className="bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden hover:shadow-md transition">
                            <div className="aspect-[4/3] bg-slate-900 cursor-pointer" onClick={() => setModalData({
                              title: `📸 Foto Absen — ${emp.name}`,
                              content: (
                                <div>
                                  <img src={rec.photoDataUrl} className="w-full rounded-xl border border-slate-200 mb-3" />
                                  <div className="text-xs bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                                    <div>Tanggal & Jam: <strong>{rec.dateStr} • {rec.timeStr} WIB</strong></div>
                                    <div>Jarak: <strong>{rec.distanceM} m</strong></div>
                                    <a href={`https://www.google.com/maps?q=${rec.lat},${rec.lng}`} target="_blank" rel="noopener noreferrer" className="text-red-600 font-bold underline inline-block pt-1">🗺️ Buka Google Maps</a>
                                  </div>
                                </div>
                              )
                            })}>
                              <img src={rec.photoDataUrl} className="w-full h-full object-cover" />
                            </div>
                            <div className="p-3 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="font-extrabold text-xs text-slate-900 truncate">{emp.name}</div>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${rec.type === 'pulang' ? 'bg-blue-100 text-blue-800' : (rec.status === 'terlambat' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}`}>
                                  {rec.type === 'pulang' ? 'Pulang' : (rec.status === 'terlambat' ? `Terlambat ${rec.lateMinutes}m` : 'Tepat Waktu')}
                                </span>
                              </div>
                              <div className="flex justify-between text-[11px] text-slate-500">
                                <span>📅 {rec.dateStr}</span>
                                <span className="font-mono font-bold text-slate-700">{rec.timeStr} WIB</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    {attendance.filter((a: any) => isManager || a.empId === user.id).length === 0 && (
                      <div className="col-span-full text-center py-8 text-slate-400 text-xs bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                        Belum ada foto absensi yang tercatat.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB: KALENDER ==================== */}
            {activeTab === 'kalender' && (
              <div className="space-y-4 animate-fade-in">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-2">
                      <button onClick={() => setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1))} className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold">
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900 min-w-[160px] text-center">
                        {BULAN_ID[calendarDate.getMonth()]} {calendarDate.getFullYear()}
                      </h2>
                      <button onClick={() => setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1))} className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold">
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      <button onClick={() => setCalendarDate(new Date())} className="ml-1 px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold border border-red-200">
                        Bulan Ini
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 md:pb-0">
                      <button onClick={() => setCalendarFilter('all')} className={`px-3 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap ${calendarFilter === 'all' ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                        Semua Tim
                      </button>
                      {accounts.map((acc: any) => (
                        <button key={acc.id} onClick={() => setCalendarFilter(acc.id)} className={`px-3 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap ${calendarFilter === acc.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                          {acc.name.split(' ')[0]} ({acc.id})
                        </button>
                      ))}
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 mb-3">
                    💡 Rotasi otomatis <strong>5 hari kerja, 1 hari libur bergantian</strong>. Klik tanggal untuk detail petugas.
                  </p>

                  <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-xs font-extrabold text-slate-500 mb-2">
                    <div className="py-1.5">Min</div><div className="py-1.5">Sen</div><div className="py-1.5">Sel</div><div className="py-1.5">Rab</div><div className="py-1.5">Kam</div><div className="py-1.5">Jum</div><div className="py-1.5">Sab</div>
                  </div>

                  <div className="grid grid-cols-7 gap-1 sm:gap-2">
                    {(() => {
                      const year = calendarDate.getFullYear();
                      const month = calendarDate.getMonth();
                      const firstDay = new Date(year, month, 1).getDay();
                      const daysInMonth = new Date(year, month + 1, 0).getDate();
                      const todayStr = getTodayStr();
                      const emps = calendarFilter === 'all' ? accounts : accounts.filter((a: any) => a.id === calendarFilter);
                      const cells = [];

                      for (let i = 0; i < firstDay; i++) {
                        cells.push(<div key={`empty-${i}`} className="min-h-[78px] sm:min-h-[96px] rounded-xl bg-slate-50/50 border border-slate-100" />);
                      }

                      for (let d = 1; d <= daysInMonth; d++) {
                        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                        const isToday = dateStr === todayStr;

                        cells.push(
                          <button
                            key={dateStr}
                            onClick={() => {
                              const rows = accounts.map((emp: any) => {
                                const st = getEmployeeDayStatus(emp.id, dateStr);
                                const masuk = attendance.find((a: any) => a.empId === emp.id && a.dateStr === dateStr && a.type === 'masuk');
                                const pulang = attendance.find((a: any) => a.empId === emp.id && a.dateStr === dateStr && a.type === 'pulang');
                                return (
                                  <div key={emp.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                                    <div>
                                      <div className="font-extrabold text-sm text-slate-900">{emp.name}</div>
                                      <div className="text-xs text-slate-500">Masuk: <strong>{masuk ? masuk.timeStr : '-'}</strong> • Pulang: <strong>{pulang ? pulang.timeStr : '-'}</strong></div>
                                    </div>
                                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${st.pillClass}`}>{st.dot} {st.label}</span>
                                  </div>
                                );
                              });
                              setModalData({ title: `📅 ${formatIndoDate(parseDateStr(dateStr))}`, content: <div className="space-y-2.5">{rows}</div> });
                            }}
                            className={`min-h-[78px] sm:min-h-[96px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition hover:border-red-400 ${isToday ? 'bg-red-50/60 border-red-500 ring-1 ring-red-400' : 'bg-white border-slate-200'}`}
                          >
                            <div className="flex items-center justify-between w-full mb-1">
                              <span className={`text-xs font-extrabold ${isToday ? 'text-red-700' : 'text-slate-700'}`}>{d}</span>
                            </div>
                            <div className="w-full space-y-1">
                              {emps.map((emp: any) => {
                                const st = getEmployeeDayStatus(emp.id, dateStr);
                                return (
                                  <div key={emp.id} className={`flex items-center justify-between px-1.5 py-0.5 rounded-md text-[10px] font-bold border truncate ${st.pillClass}`}>
                                    <span>{emp.id}</span><span>{st.emoji}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </button>
                        );
                      }
                      return cells;
                    })()}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2.5">🎨 Legenda Warna & Simbol</div>
                  <div className="flex flex-wrap gap-2 text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">🟢 Hadir / Kerja</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200">🟡 Terlambat</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 border border-blue-200">🔵 Libur Rutin (5-1)</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-100 text-sky-800 border border-sky-200">🔄 Ganti Libur</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-100 text-purple-800 border border-purple-200">🟣 Izin</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-200">🔴 Sakit</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-100 text-orange-800 border border-orange-200">🟠 Cuti</span>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB: PENGAJUAN ==================== */}
            {activeTab === 'pengajuan' && (
              <div className="space-y-5 animate-fade-in">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900">📝 Form Pengajuan Karyawan</h2>
                      <p className="text-xs text-slate-500">Ajukan pertukaran libur, izin, sakit dengan surat dokter, atau cuti tahunan.</p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-red-100 text-red-800 text-xs font-extrabold border border-red-200">
                      Sisa Cuti: {getRemainingCuti(user.id)} Hari
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
                    {[
                      { id: 'ganti_libur', icon: <RotateCcw className="w-4 h-4" />, label: 'Ganti Libur' },
                      { id: 'izin', icon: <FileText className="w-4 h-4" />, label: 'Izin' },
                      { id: 'sakit', icon: <AlertCircle className="w-4 h-4" />, label: 'Sakit' },
                      { id: 'cuti', icon: <Calendar className="w-4 h-4" />, label: 'Cuti Tahunan' }
                    ].map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedRequestType(t.id)}
                        className={`p-3 rounded-2xl border text-left flex flex-col gap-1.5 transition ${selectedRequestType === t.id ? 'bg-red-50 border-red-500 ring-2 ring-red-500 text-red-950 font-extrabold' : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 font-semibold'}`}
                      >
                        <div className="text-red-600">{t.icon}</div>
                        <div className="text-xs">{t.label}</div>
                      </button>
                    ))}
                  </div>

                  <form onSubmit={submitRequest} className="space-y-4">
                    {selectedRequestType === 'ganti_libur' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal Libur Asal (Masuk Kerja)</label>
                          <input type="date" required value={reqOrigOff} onChange={e => setReqOrigOff(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal Pengganti Libur</label>
                          <input type="date" required value={reqNewOff} onChange={e => setReqNewOff(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal Mulai</label>
                          <input type="date" required value={reqStartDate} onChange={e => setReqStartDate(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal Selesai</label>
                          <input type="date" required value={reqEndDate} onChange={e => setReqEndDate(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                        </div>
                      </div>
                    )}

                    {selectedRequestType === 'sakit' && (
                      <div>
                        <label className="block text-xs font-bold text-rose-700 mb-1">Surat Dokter (Wajib Diunggah)</label>
                        <input type="file" accept="image/*" onChange={handleDoctorFileChange} required className="w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-rose-50 file:text-rose-700 hover:file:bg-rose-100" />
                        {pendingDoctorFile && (
                          <div className="mt-2 p-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-700">{pendingDoctorFile.name}</span>
                            <button type="button" onClick={() => setPendingDoctorFile(null)} className="text-rose-600 font-bold">Hapus</button>
                          </div>
                        )}
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Alasan / Keterangan</label>
                      <textarea required rows={3} value={reqReason} onChange={e => setReqReason(e.target.value)} placeholder="Tuliskan alasan pengajuan secara jelas..." className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                    </div>

                    {reqFormError && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                        <AlertCircle className="w-4 h-4" /> <span>{reqFormError}</span>
                      </div>
                    )}

                    <button type="submit" className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-extrabold shadow-sm transition">
                      🚀 Kirim Pengajuan
                    </button>
                  </form>
                </div>

                {/* My Requests History */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
                  <h2 className="text-base font-extrabold text-slate-900">📦 Riwayat Pengajuan Saya</h2>
                  <div className="space-y-2.5">
                    {requests.filter((r: any) => r.empId === user.id).map((req: any) => {
                      const typeMap: Record<string, { l: string; c: string }> = { ganti_libur: { l: 'Ganti Libur', c: 'bg-purple-100 text-purple-800' }, izin: { l: 'Izin', c: 'bg-orange-100 text-orange-800' }, sakit: { l: 'Sakit', c: 'bg-rose-100 text-rose-800' }, cuti: { l: 'Cuti', c: 'bg-cyan-100 text-cyan-800' } };
                      const statusMap: Record<string, { l: string; c: string }> = { menunggu: { l: '⏳ Menunggu', c: 'bg-amber-100 text-amber-800' }, disetujui: { l: '✅ Disetujui', c: 'bg-emerald-100 text-emerald-800' }, ditolak: { l: '❌ Ditolak', c: 'bg-rose-100 text-rose-800' } };
                      const tm = typeMap[req.type] || { l: req.type, c: 'bg-slate-100 text-slate-800' };
                      const sm = statusMap[req.status] || { l: req.status, c: 'bg-slate-100 text-slate-800' };

                      return (
                        <div key={req.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${tm.c}`}>{tm.l}</span>
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${sm.c}`}>{sm.l}</span>
                            </div>
                            <div className="text-xs text-slate-600">
                              {req.type === 'ganti_libur' ? `Asal: ${req.origOffDate} ➔ Pengganti: ${req.newOffDate}` : `${req.startDate} s/d ${req.endDate}`}
                            </div>
                            <div className="text-xs text-slate-500 italic">"{req.reason}"</div>
                            {req.managerNote && <div className="text-[11px] text-red-700 font-semibold">Catatan Manajer: {req.managerNote}</div>}
                          </div>
                          {req.doctorFileData && (
                            <button onClick={() => setModalData({ title: '🏥 Surat Dokter', content: <img src={req.doctorFileData} className="w-full rounded-xl" /> })} className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 text-xs font-bold">
                              Lihat Surat
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {requests.filter((r: any) => r.empId === user.id).length === 0 && (
                      <div className="text-center py-6 text-slate-400 text-xs">Belum ada pengajuan.</div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB: PERSETUJUAN (MANAGER ONLY) ==================== */}
            {activeTab === 'persetujuan' && isManager && (
              <div className="space-y-4 animate-fade-in">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900">✅ Persetujuan Pengajuan Tim</h2>
                      <p className="text-xs text-slate-500">Setujui atau tolak pengajuan cuti, izin, sakit, atau ganti libur karyawan.</p>
                    </div>
                    <select value={approvalStatusFilter} onChange={e => setApprovalStatusFilter(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold">
                      <option value="menunggu">Menunggu Review</option>
                      <option value="disetujui">Disetujui</option>
                      <option value="ditolak">Ditolak</option>
                      <option value="all">Semua Pengajuan</option>
                    </select>
                  </div>

                  <div className="space-y-3">
                    {requests.filter((r: any) => approvalStatusFilter === 'all' || r.status === approvalStatusFilter).map((req: any) => {
                      const emp = accounts.find((a: any) => a.id === req.empId) || { name: req.empId };
                      const typeMap: Record<string, { l: string; c: string }> = { ganti_libur: { l: 'Ganti Libur', c: 'bg-purple-100 text-purple-800' }, izin: { l: 'Izin', c: 'bg-orange-100 text-orange-800' }, sakit: { l: 'Sakit', c: 'bg-rose-100 text-rose-800' }, cuti: { l: 'Cuti', c: 'bg-cyan-100 text-cyan-800' } };
                      const statusMap: Record<string, { l: string; c: string }> = { menunggu: { l: '⏳ Menunggu', c: 'bg-amber-100 text-amber-800' }, disetujui: { l: '✅ Disetujui', c: 'bg-emerald-100 text-emerald-800' }, ditolak: { l: '❌ Ditolak', c: 'bg-rose-100 text-rose-800' } };
                      const tm = typeMap[req.type] || { l: req.type, c: 'bg-slate-100 text-slate-800' };
                      const sm = statusMap[req.status] || { l: req.status, c: 'bg-slate-100 text-slate-800' };

                      return (
                        <div key={req.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${tm.c}`}>{tm.l}</span>
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${sm.c}`}>{sm.l}</span>
                              <span className="font-extrabold text-sm text-slate-900">{emp.name}</span>
                            </div>
                            <div className="text-xs text-slate-600">
                              {req.type === 'ganti_libur' ? `Asal: ${req.origOffDate} ➔ Pengganti: ${req.newOffDate}` : `${req.startDate} s/d ${req.endDate}`}
                            </div>
                            <div className="text-xs text-slate-500 italic">"{req.reason}"</div>
                            {req.managerNote && <div className="text-[11px] text-red-700 font-semibold">Catatan: {req.managerNote}</div>}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {req.doctorFileData && (
                              <button onClick={() => setModalData({ title: '🏥 Surat Dokter', content: <img src={req.doctorFileData} className="w-full rounded-xl" /> })} className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 text-xs font-bold">
                                Surat
                              </button>
                            )}
                            {req.status === 'menunggu' && (
                              <>
                                <button
                                  onClick={() => {
                                    setModalData({
                                      title: '✅ Setujui Pengajuan',
                                      content: (
                                        <div className="space-y-3">
                                          <label className="block text-xs font-bold text-slate-700">Catatan Manajer (Opsional)</label>
                                          <input type="text" id="modal-note" placeholder="Contoh: Disetujui..." className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                                          <button onClick={async () => {
                                            const val = (document.getElementById('modal-note') as HTMLInputElement)?.value || '';
                                            req.status = 'disetujui';
                                            req.managerNote = val;
                                            await saveRequestData(req);
                                            setModalData(null);
                                            showToast('Pengajuan disetujui!', 'success');
                                          }} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs">Konfirmasi Setuju</button>
                                        </div>
                                      )
                                    });
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                                >
                                  Setujui
                                </button>
                                <button
                                  onClick={async () => {
                                    req.status = 'ditolak';
                                    req.managerNote = 'Ditolak oleh manajer';
                                    await saveRequestData(req);
                                    showToast('Pengajuan ditolak.', 'error');
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                                >
                                  Tolak
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB: REKAP (MANAGER ONLY) ==================== */}
            {activeTab === 'rekap' && isManager && (
              <div className="space-y-4 animate-fade-in">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900">📊 Rekapitulasi Kehadiran Bulanan</h2>
                      <p className="text-xs text-slate-500">Laporan kehadiran seluruh karyawan berdasarkan bulan.</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input type="month" value={rekapMonth} onChange={e => setRekapMonth(e.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold" />
                      <button
                        onClick={() => {
                          const [year, month] = rekapMonth.split('-').map(Number);
                          const days = new Date(year, month, 0).getDate();
                          let csv = 'Karyawan,Jabatan,Hadir,Terlambat,Izin,Sakit,Cuti,Libur\n';
                          accounts.forEach((emp: any) => {
                            let hadir = 0, terlambat = 0, izin = 0, sakit = 0, cuti = 0, libur = 0;
                            for (let d = 1; d <= days; d++) {
                              const st = getEmployeeDayStatus(emp.id, `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
                              if (st.code === 'hadir') hadir++;
                              else if (st.code === 'terlambat') terlambat++;
                              else if (st.code === 'izin') izin++;
                              else if (st.code === 'sakit') sakit++;
                              else if (st.code === 'cuti') cuti++;
                              else if (['libur', 'ganti_libur'].includes(st.code)) libur++;
                            }
                            csv += `"${emp.name}","${emp.jabatan}",${hadir},${terlambat},${izin},${sakit},${cuti},${libur}\n`;
                          });
                          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `Rekap_KDMP_${rekapMonth}.csv`;
                          a.click();
                          showToast('CSV berhasil diunduh!', 'success');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                      >
                        <Download className="w-3.5 h-3.5" /> Unduh CSV
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-slate-700 uppercase font-extrabold border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-3">Karyawan</th>
                          <th className="py-3 px-2 text-center">Hadir</th>
                          <th className="py-3 px-2 text-center">Terlambat</th>
                          <th className="py-3 px-2 text-center">Izin</th>
                          <th className="py-3 px-2 text-center">Sakit</th>
                          <th className="py-3 px-2 text-center">Cuti</th>
                          <th className="py-3 px-2 text-center">Libur</th>
                          <th className="py-3 px-3 text-right">Persentase</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(() => {
                          const [year, month] = rekapMonth.split('-').map(Number);
                          const days = new Date(year, month, 0).getDate();
                          return accounts.map((emp: any) => {
                            let hadir = 0, terlambat = 0, izin = 0, sakit = 0, cuti = 0, libur = 0;
                            for (let d = 1; d <= days; d++) {
                              const st = getEmployeeDayStatus(emp.id, `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
                              if (st.code === 'hadir') hadir++;
                              else if (st.code === 'terlambat') terlambat++;
                              else if (st.code === 'izin') izin++;
                              else if (st.code === 'sakit') sakit++;
                              else if (st.code === 'cuti') cuti++;
                              else if (['libur', 'ganti_libur'].includes(st.code)) libur++;
                            }
                            const tot = hadir + terlambat;
                            const pct = tot > 0 ? Math.round((hadir / tot) * 100) : 100;
                            return (
                              <tr key={emp.id} className="hover:bg-slate-50">
                                <td className="py-3 px-3">
                                  <div className="font-extrabold text-slate-900">{emp.name}</div>
                                  <div className="text-[11px] text-slate-500">{emp.jabatan}</div>
                                </td>
                                <td className="py-3 px-2 text-center font-bold text-emerald-700">{hadir}</td>
                                <td className="py-3 px-2 text-center font-bold text-amber-700">{terlambat}</td>
                                <td className="py-3 px-2 text-center font-bold text-orange-700">{izin}</td>
                                <td className="py-3 px-2 text-center font-bold text-rose-700">{sakit}</td>
                                <td className="py-3 px-2 text-center font-bold text-cyan-700">{cuti}</td>
                                <td className="py-3 px-2 text-center font-bold text-blue-700">{libur}</td>
                                <td className="py-3 px-3 text-right">
                                  <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold ${pct >= 90 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{pct}%</span>
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB: PENGATURAN (MANAGER ONLY) ==================== */}
            {activeTab === 'pengaturan' && isManager && (
              <div className="space-y-5 animate-fade-in">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mb-1">⚙️ Pengaturan Toko & Lokasi GPS</h2>
                  <p className="text-xs text-slate-500 mb-4">Atur parameter operasional toko dan titik geofence absensi.</p>

                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    await saveSettingsData({
                      storeName: (form.elements.namedItem('storeName') as HTMLInputElement).value.trim(),
                      startTime: (form.elements.namedItem('startTime') as HTMLInputElement).value,
                      endTime: (form.elements.namedItem('endTime') as HTMLInputElement).value,
                      toleranceMinutes: Number((form.elements.namedItem('toleranceMinutes') as HTMLInputElement).value),
                      radiusMeters: Number((form.elements.namedItem('radiusMeters') as HTMLInputElement).value),
                      anchorDate: (form.elements.namedItem('anchorDate') as HTMLInputElement).value,
                      lat: Number((form.elements.namedItem('lat') as HTMLInputElement).value),
                      lng: Number((form.elements.namedItem('lng') as HTMLInputElement).value)
                    });
                    showToast('Pengaturan berhasil disimpan!', 'success');
                  }} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Nama Toko</label>
                      <input type="text" name="storeName" defaultValue={settings.storeName} required className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Jam Masuk</label>
                      <input type="time" name="startTime" defaultValue={settings.startTime} required className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Jam Pulang</label>
                      <input type="time" name="endTime" defaultValue={settings.endTime} required className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Toleransi (Menit)</label>
                      <input type="number" name="toleranceMinutes" defaultValue={settings.toleranceMinutes} required className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Radius Geofence (Meter)</label>
                      <input type="number" name="radiusMeters" defaultValue={settings.radiusMeters} required className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Anchor Siklus 5-1</label>
                      <input type="date" name="anchorDate" defaultValue={settings.anchorDate} required className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">Latitude Toko</label>
                        <input type="number" step="any" name="lat" defaultValue={settings.lat} required className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-mono" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">Longitude Toko</label>
                        <input type="number" step="any" name="lng" defaultValue={settings.lng} required className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-mono" />
                      </div>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 flex justify-between items-center pt-2 border-t border-slate-100">
                      <button type="button" onClick={() => {
                        if (!navigator.geolocation) { showToast('GPS tidak didukung', 'error'); return; }
                        navigator.geolocation.getCurrentPosition(p => {
                          (document.querySelector('input[name="lat"]') as HTMLInputElement).value = p.coords.latitude.toFixed(6);
                          (document.querySelector('input[name="lng"]') as HTMLInputElement).value = p.coords.longitude.toFixed(6);
                          showToast('Lokasi GPS diambil!', 'success');
                        });
                      }} className="px-4 py-2.5 rounded-xl bg-sky-50 text-sky-700 border border-sky-200 text-xs font-bold">
                        📍 Gunakan Lokasi Saya
                      </button>
                      <button type="submit" className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-extrabold">
                        💾 Simpan Pengaturan
                      </button>
                    </div>
                  </form>
                </div>

                {/* Manage Accounts */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900">👥 Kelola Akun Karyawan</h2>
                      <p className="text-xs text-slate-500">Tambah akun baru atau reset PIN ke <code className="font-bold">123456</code>.</p>
                    </div>
                    <button onClick={() => {
                      setModalData({
                        title: '➕ Tambah Karyawan Baru',
                        content: (
                          <form onSubmit={async (e) => {
                            e.preventDefault();
                            const f = e.currentTarget;
                            const id = (f.elements.namedItem('id') as HTMLInputElement).value.toUpperCase();
                            const username = (f.elements.namedItem('username') as HTMLInputElement).value.toLowerCase();
                            if (accounts.some((a: any) => a.id === id || a.username === username)) {
                              showToast('ID atau username sudah digunakan.', 'error');
                              return;
                            }
                            await saveAccountData({
                              id,
                              username,
                              pin: '123456',
                              name: (f.elements.namedItem('name') as HTMLInputElement).value,
                              jabatan: (f.elements.namedItem('jabatan') as HTMLInputElement).value,
                              role: 'staff',
                              offset: Number((f.elements.namedItem('offset') as HTMLInputElement).value),
                              annualLeave: 12,
                              active: true
                            });
                            setModalData(null);
                            showToast('Karyawan baru ditambahkan!', 'success');
                          }} className="space-y-3">
                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1">Nama Lengkap</label>
                              <input type="text" name="name" required className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Username</label>
                                <input type="text" name="username" required className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Inisial ID (2 huruf)</label>
                                <input type="text" name="id" required maxLength={3} className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm uppercase" />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Jabatan</label>
                                <input type="text" name="jabatan" required placeholder="Kasir" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Offset 5-1 (0-5)</label>
                                <input type="number" name="offset" min={0} max={5} defaultValue={1} required className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                              </div>
                            </div>
                            <button type="submit" className="w-full py-2.5 rounded-xl bg-red-600 text-white font-bold text-xs mt-2">Simpan Akun</button>
                          </form>
                        )
                      });
                    }} className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm">
                      ➕ Tambah Karyawan
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {accounts.map((acc: any) => {
                      const active = acc.active !== false;
                      return (
                        <div key={acc.id} className={`p-4 rounded-2xl border ${active ? 'border-slate-200 bg-slate-50' : 'border-rose-200 bg-rose-50/40'} space-y-2.5`}>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              <div className="w-9 h-9 rounded-xl bg-slate-900 text-white font-extrabold text-xs flex items-center justify-center">{acc.id}</div>
                              <div>
                                <div className="font-extrabold text-sm text-slate-900">{acc.name}</div>
                                <div className="text-[11px] text-slate-500">{acc.jabatan} • @{acc.username}</div>
                              </div>
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${active ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                              {active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-xs">
                            <span className="text-slate-600">Offset: <strong>{acc.offset}</strong></span>
                            <div className="flex gap-1.5">
                              <button onClick={async () => {
                                acc.pin = '123456';
                                await saveAccountData(acc);
                                showToast(`PIN ${acc.name} direset ke 123456`, 'success');
                              }} className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-bold text-[11px]">Reset PIN</button>
                              {acc.role !== 'manager' && (
                                <button onClick={async () => {
                                  acc.active = !active;
                                  await saveAccountData(acc);
                                  showToast(`Akun ${acc.name} ${acc.active ? 'diaktifkan' : 'dinonaktifkan'}`, 'success');
                                }} className={`px-2.5 py-1 rounded-lg font-bold text-[11px] ${active ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}`}>
                                  {active ? 'Nonaktif' : 'Aktifkan'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB: PROFIL ==================== */}
            {activeTab === 'profil' && (
              <div className="space-y-5 animate-fade-in">
                {user.pin === '123456' && (
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
                    <div>
                      <div className="font-extrabold text-sm">Keamanan Akun: PIN Bawaan</div>
                      <p className="text-amber-800 mt-0.5">Anda masih menggunakan PIN bawaan (123456). Segera ubah melalui form di bawah.</p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-red-600 to-rose-700 text-white font-extrabold text-xl flex items-center justify-center shadow-md">
                        {user.id}
                      </div>
                      <div>
                        <h2 className="text-lg font-extrabold text-slate-900">{user.name}</h2>
                        <p className="text-xs font-semibold text-red-600">{user.jabatan}</p>
                        <p className="text-xs text-slate-400 mt-0.5">Username: <strong className="text-slate-700">{user.username}</strong></p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3">📊 Ringkasan Kehadiran Saya Bulan Ini</h3>
                      <div className="grid grid-cols-3 gap-2.5 text-center">
                        {(() => {
                          const now = new Date();
                          const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
                          let h = 0, t = 0;
                          for (let d = 1; d <= days; d++) {
                            const st = getEmployeeDayStatus(user.id, `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
                            if (st.code === 'hadir') h++;
                            else if (st.code === 'terlambat') t++;
                          }
                          return (
                            <>
                              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                                <div className="text-xl font-extrabold text-emerald-700">{h}</div>
                                <div className="text-[11px] font-bold text-emerald-800">Tepat Waktu</div>
                              </div>
                              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                                <div className="text-xl font-extrabold text-amber-700">{t}</div>
                                <div className="text-[11px] font-bold text-amber-800">Terlambat</div>
                              </div>
                              <div className="p-3 rounded-xl bg-cyan-50 border border-cyan-200">
                                <div className="text-xl font-extrabold text-cyan-700">{getRemainingCuti(user.id)}</div>
                                <div className="text-[11px] font-bold text-cyan-800">Sisa Cuti</div>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    </div>

                    <button onClick={openLogoutModal} className="w-full py-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-sm font-extrabold transition">
                      🚪 Keluar dari Akun
                    </button>
                  </div>

                  {/* Change PIN Form */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
                    <h2 className="text-base font-extrabold text-slate-900 mb-1">🔑 Ganti Password / PIN</h2>
                    <p className="text-xs text-slate-500 mb-4">Ubah PIN login akun Anda untuk keamanan privasi.</p>
                    <form onSubmit={async (e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const oldP = (form.elements.namedItem('oldPin') as HTMLInputElement).value.trim();
                      const newP = (form.elements.namedItem('newPin') as HTMLInputElement).value.trim();
                      const confP = (form.elements.namedItem('confirmPin') as HTMLInputElement).value.trim();

                      if (oldP !== user.pin) { showToast('PIN lama salah.', 'error'); return; }
                      if (newP !== confP) { showToast('Konfirmasi PIN baru tidak cocok.', 'error'); return; }

                      user.pin = newP;
                      await saveAccountData(user);
                      form.reset();
                      showToast('PIN berhasil diperbarui!', 'success');
                    }} className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">PIN Lama</label>
                        <input type="password" name="oldPin" required className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">PIN Baru (min. 4 karakter)</label>
                        <input type="password" name="newPin" required minLength={4} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Konfirmasi PIN Baru</label>
                        <input type="password" name="confirmPin" required minLength={4} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
                      </div>
                      <button type="submit" className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-extrabold shadow-sm transition">
                        💾 Simpan PIN Baru
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            )}

          </main>

          {/* MOBILE BOTTOM NAVIGATION */}
          <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1 py-1.5 shadow-[0_-4px_12px_rgba(0,0,0,0.05)]">
            <div className="flex items-center justify-around gap-1">
              {navItems.map(it => {
                const isActive = activeTab === it.id;
                return (
                  <button
                    key={it.id}
                    onClick={() => setActiveTab(it.id)}
                    className={`relative flex-1 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition ${isActive ? 'text-red-600 bg-red-50/80 font-extrabold' : 'text-slate-500 font-medium'}`}
                  >
                    <span className="text-lg leading-none">{it.icon}</span>
                    <span className="text-[10px] mt-1 truncate max-w-full">{it.label}</span>
                    {it.badge ? (
                      <span className="absolute top-0.5 right-1/4 px-1.5 py-0.2 text-[9px] rounded-full bg-rose-500 text-white font-extrabold">{it.badge}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      )}
    </div>
  );
}
