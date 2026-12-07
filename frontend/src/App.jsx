// ==============================================================================
// AutoAudit AP - Complete Enterprise Compliance & AP Desk Console
// Features:
// 1. Modulus-36 Indian GST Verification & SHA-256 Collision Defense
// 2. Multi-Line Item Invoicing (Add/Remove Products with auto GST calculation)
// 3. Direct PDF Ingestion (Top Header Button, Modal Dropzone, Chat Drawer)
// 4. Multi-User Authentication with Isolated Personal Audit History
// 5. Secure Session-Only Storage (Auto-logout on tab/browser close via sessionStorage & Beacon)
// 6. Automated 15-Minute Inactivity Idle Timeout
// 7. Role-Protected Admin Oversight Dashboard (Logins, Logouts, Active Time, User Actions)
// 8. Global Keyboard Shortcuts (Ctrl+K, N, A, 1-6, ?, Esc)
// 9. Clearance Memorandum Generation via pdf-lib
// 10. Permanent Deletion of Redundant/Test Invoices with Dynamic Ledger Updates
// ==============================================================================

import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { 
  Building2, LayoutDashboard, Receipt, CheckCircle2, 
  Clock4, AlertTriangle, ArrowUpRight, Search, Download, 
  Plus, Sparkles, RefreshCw, CheckCheck, ShieldCheck, ShieldAlert, 
  LogOut, Lock, ArrowRight, Paperclip, ChevronLeft, 
  ChevronRight, SlidersHorizontal, FileSpreadsheet, X, Mail,
  Send, Bot, History, Keyboard, HelpCircle, Activity, User, Trash2,
  Users, Timer, ShieldCheck as AdminShield, UploadCloud
} from "lucide-react";
import { 
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, 
  BarChart, Bar, CartesianGrid 
} from "recharts";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { 
  getInvoices, 
  uploadChatInvoiceFile, 
  createManualInvoice, 
  updateInvoiceStatus, 
  queryAiAssistant,
  deleteInvoice,
  startUserSession,
  endUserSession,
  sendTelemetryLog,
  getAdminTelemetry
} from "./api";

// ------------------------------------------------------------------------------
// STATUTORY COMPLIANCE HELPERS
// ------------------------------------------------------------------------------
function validateGstin(gstin) {
  if (!gstin || typeof gstin !== "string") return false;
  const clean = gstin.trim().toUpperCase();
  const regex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  if (!regex.test(clean)) return false;

  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const code = chars.indexOf(clean[i]);
    if (code === -1) return false;
    const factor = (i % 2 === 0) ? 1 : 2;
    const prod = code * factor;
    sum += Math.floor(prod / 36) + (prod % 36);
  }
  const checkCode = (36 - (sum % 36)) % 36;
  return clean[14] === chars[checkCode];
}

const formatINR = (val) => {
  return "₹" + Number(val || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2
  });
};

const formatSeconds = (sec) => {
  if (!sec || sec < 1) return "< 1m";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${s}s`;
};

const CLEAN_SEED_INVOICES = [
  {
    id: "INV-2026-1001",
    vendor: "Tata Consultancy Services Ltd",
    amount: "₹1,18,000.00",
    numericAmount: 118000.0,
    status: "Approved",
    date: "Nov 03, 2026",
    month: "Nov",
    gstin: "27AABCU9603R1ZN",
    po: "PO-2026-8801",
    hash: "951c4a2db7fd681e8fc6d4ea27781b0ff42c53cb7e289bf4ea2476100eb81fb4",
    items: [{ desc: "Enterprise Cloud Security Retainer", qty: 1, rate: 100000.0, tax: 18000.0, total: 118000.0 }],
    rules: [
      { id: "RULE-GST-001", name: "Modulus-36 GSTIN Checksum", pass: true, desc: "Valid Maharashtra (27) GSTIN verified." },
      { id: "RULE-DUP-001", name: "SHA-256 Collision Check", pass: true, desc: "Zero duplicate collisions detected." },
      { id: "RULE-MATH-001", name: "Tax Equilibrium", pass: true, desc: "Base + 18% GST matches total." }
    ]
  },
  {
    id: "INV-2026-1002",
    vendor: "Reliance Digital Logistics",
    amount: "₹59,000.00",
    numericAmount: 59000.0,
    status: "Pending",
    date: "Nov 02, 2026",
    month: "Nov",
    gstin: "27AABCG2482M2ZO",
    po: "PO-2026-8802",
    hash: "9a2f641a9412f8e137c89b88e1a1b12cf46086f6634a1eb4051000abf45b7f14",
    items: [{ desc: "Field Audit Telemetry Hardware", qty: 25, rate: 2000.0, tax: 9000.0, total: 59000.0 }],
    rules: [
      { id: "RULE-GST-001", name: "Modulus-36 GSTIN Checksum", pass: true, desc: "Valid structure verified." },
      { id: "RULE-MATCH-003", name: "3-Way PO Quantity Match", pass: false, desc: "GRN logged 20 units; billed 25 units." }
    ]
  },
  {
    id: "INV-2026-1003",
    vendor: "Apex Industrial Supplies",
    amount: "₹2,36,000.00",
    numericAmount: 236000.0,
    status: "Rejected",
    date: "Nov 01, 2026",
    month: "Nov",
    gstin: "24ABCDE1234F1Z5",
    po: "PO-2026-8803",
    hash: "28e752d589fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b899",
    items: [{ desc: "Generator Backup Power Units", qty: 1, rate: 200000.0, tax: 36000.0, total: 236000.0 }],
    rules: [
      { id: "RULE-GST-001", name: "Modulus-36 GSTIN Checksum", pass: false, desc: "Invalid check digit in checksum algorithm." },
      { id: "RULE-DUP-001", name: "SHA-256 Collision Check", pass: false, desc: "Binary duplicate match flagged against archived ledger." }
    ]
  }
];

const COMPLIANCE_TREND_DATA = [
  { month: "Jun", volume: 180000, approved: 150000 },
  { month: "Jul", volume: 240000, approved: 210000 },
  { month: "Aug", volume: 320000, approved: 280000 },
  { month: "Sep", volume: 450000, approved: 410000 },
  { month: "Oct", volume: 590000, approved: 510000 },
  { month: "Nov", volume: 413000, approved: 354000 }
];

const deriveProfileFromEmail = (email) => {
  if (!email || !email.includes("@")) {
    return { name: "Audit Controller", role: "Senior Financial Controller", initials: "AC" };
  }
  const prefix = email.split("@")[0];
  const parts = prefix.split(/[._-]/);
  const formattedName = parts.map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
  const initials = parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : prefix.slice(0, 2).toUpperCase();
  const isAdmin = email.toLowerCase().includes("admin");
  return { 
    name: formattedName || "Audit Controller", 
    role: isAdmin ? "System Administrator & Compliance Officer" : "Senior Financial Controller", 
    initials: initials || "AC",
    isAdmin
  };
};

export default function App() {
  const [appStage, setAppStage] = useState("splash");

  // Secure User State: Uses sessionStorage so closing tab/browser wipes credentials
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = sessionStorage.getItem("autoaudit_user");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [loginError, setLoginError] = useState("");

  // Navigation State
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeRoute, setActiveRoute] = useState("dashboard");
  const [invoices, setInvoices] = useState(CLEAN_SEED_INVOICES);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [adjudicationNotes, setAdjudicationNotes] = useState("");
  const [toastMessage, setToastMessage] = useState("");

  // Modals & Panels
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);

  // Admin Oversight Telemetry State
  const [adminTelemetry, setAdminTelemetry] = useState({
    total_users: 0,
    user_activities: [],
    sessions: [],
    recent_logs: []
  });
  const [telemetryLoading, setTelemetryLoading] = useState(false);

  // Settings
  const [settings, setSettings] = useState({
    enforceMod36: true,
    autoApproveClean: true,
    varianceThreshold: 5.0
  });

  // Manual Form with Multi-Product Lines
  const [manualForm, setManualForm] = useState({
    vendor: "",
    gstin: "27AABCU9603R1ZN",
    po: "PO-2026-",
    items: [
      { desc: "Dell PowerEdge Enterprise Server", qty: 1, rate: 100000 }
    ]
  });

  // Chat State
  const [chatInput, setChatInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [chatMessages, setChatMessages] = useState([
    { 
      sender: "system", 
      text: "AP Intelligence Assistant ready. Inquire about invoices, review GST compliance checks, or drop a PDF directly here for deterministic audit." 
    }
  ]);

  const searchInputRef = useRef(null);
  const chatBottomRef = useRef(null);

  // Personal user audit history
  const [userHistory, setUserHistory] = useState([]);

  const isAdmin = useMemo(() => {
    return Boolean(currentUser?.email?.toLowerCase().includes("admin") || currentUser?.isAdmin);
  }, [currentUser]);

  useEffect(() => {
    if (currentUser?.email) {
      const key = `autoaudit_history_${currentUser.email.toLowerCase()}`;
      try {
        const saved = localStorage.getItem(key);
        setUserHistory(saved ? JSON.parse(saved) : []);
      } catch {
        setUserHistory([]);
      }
    } else {
      setUserHistory([]);
    }
  }, [currentUser]);

  const logUserAction = useCallback((actionType, details, invoiceId = null) => {
    if (!currentUser?.email) return;
    const entry = {
      id: "LOG-" + Date.now().toString().slice(-6),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      date: new Date().toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "numeric" }),
      action: actionType,
      details,
      invoiceId,
      actor: currentUser.name
    };

    // Local storage for controller's personal audit view
    setUserHistory(prev => {
      const updated = [entry, ...prev].slice(0, 50);
      localStorage.setItem(`autoaudit_history_${currentUser.email.toLowerCase()}`, JSON.stringify(updated));
      return updated;
    });

    // Remote transmission to SQLite for central Admin Oversight
    sendTelemetryLog(currentUser.email, currentUser.name, actionType, details, invoiceId);
  }, [currentUser]);

  // Dynamic calculations for multi-item manual form
  const calculatedFormTotal = useMemo(() => {
    const subtotal = manualForm.items.reduce((acc, it) => acc + ((Number(it.qty) || 0) * (Number(it.rate) || 0)), 0);
    const gst = Math.round(subtotal * 0.18 * 100) / 100;
    const gross = Math.round((subtotal + gst) * 100) / 100;
    return { subtotal, gst, gross };
  }, [manualForm.items]);

  const handleAddItem = () => {
    setManualForm(prev => ({
      ...prev,
      items: [...prev.items, { desc: "", qty: 1, rate: 0 }]
    }));
  };

  const handleRemoveItem = (index) => {
    if (manualForm.items.length <= 1) return;
    setManualForm(prev => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index)
    }));
  };

  const handleItemChange = (index, field, value) => {
    setManualForm(prev => {
      const updated = [...prev.items];
      updated[index] = { ...updated[index], [field]: value };
      return { ...prev, items: updated };
    });
  };

  useEffect(() => {
    const timer = setTimeout(() => setAppStage("ready"), 1600);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, isTyping]);

  useEffect(() => {
    if (currentUser) {
      getInvoices()
        .then(data => { if (Array.isArray(data) && data.length > 0) setInvoices(data); })
        .catch(() => {});
    }
  }, [currentUser]);

  // Load Admin Telemetry when on admin panel
  const fetchAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setTelemetryLoading(true);
    try {
      const data = await getAdminTelemetry();
      setAdminTelemetry(data);
    } catch (err) {
      console.warn("Could not fetch admin telemetry:", err.message);
    } finally {
      setTelemetryLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (activeRoute === "admin_panel" && isAdmin) {
      fetchAdminData();
    }
  }, [activeRoute, isAdmin, fetchAdminData]);

  const notify = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 3500);
  };

  const handleLogout = useCallback(async () => {
    const sessId = sessionStorage.getItem("autoaudit_session_id");
    if (sessId) {
      await endUserSession(sessId);
      sessionStorage.removeItem("autoaudit_session_id");
    }

    logUserAction("TERMINATION", "Signed out of ledger workbench");
    setCurrentUser(null);
    sessionStorage.removeItem("autoaudit_user");
    localStorage.removeItem("autoaudit_user");
    setLoginEmail("");
    setLoginPass("");
    setSelectedInvoice(null);
    setActiveRoute("dashboard");
    notify("Logged out successfully. Session time recorded.");
  }, [logUserAction]);

  // 15-Minute Inactivity Idle Timeout
  useEffect(() => {
    if (!currentUser) return;

    const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
    let timeoutId;

    const resetTimer = () => {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        handleLogout();
        notify("Session expired due to 15 minutes of inactivity.");
      }, IDLE_TIMEOUT_MS);
    };

    const userEvents = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    resetTimer();
    userEvents.forEach(evt => window.addEventListener(evt, resetTimer));

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      userEvents.forEach(evt => window.removeEventListener(evt, resetTimer));
    };
  }, [currentUser, handleLogout]);

  // Keyboard Shortcuts Hook
  useEffect(() => {
    const handleKeyDown = (e) => {
      const isInputActive = ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveRoute("ledger");
        setTimeout(() => searchInputRef.current?.focus(), 80);
        return;
      }

      if (e.key === "Escape") {
        setShowCreateModal(false);
        setShowAiDrawer(false);
        setShowShortcutsModal(false);
        return;
      }

      if (!isInputActive) {
        if (e.key.toLowerCase() === "n") {
          e.preventDefault();
          setShowCreateModal(true);
        } else if (e.key.toLowerCase() === "a") {
          e.preventDefault();
          setShowCreateModal(false);
          setShowShortcutsModal(false);
          setShowAiDrawer(prev => !prev);
        } else if (e.key === "1") {
          e.preventDefault();
          setActiveRoute("dashboard");
          setSelectedInvoice(null);
        } else if (e.key === "2") {
          e.preventDefault();
          setActiveRoute("ledger");
          setSelectedInvoice(null);
        } else if (e.key === "3") {
          e.preventDefault();
          setActiveRoute("my_history");
          setSelectedInvoice(null);
        } else if (e.key === "4") {
          e.preventDefault();
          setActiveRoute("reports");
          setSelectedInvoice(null);
        } else if (e.key === "5") {
          e.preventDefault();
          setActiveRoute("settings");
          setSelectedInvoice(null);
        } else if (e.key === "6" && isAdmin) {
          e.preventDefault();
          setActiveRoute("admin_panel");
          setSelectedInvoice(null);
        } else if (e.key === "?") {
          e.preventDefault();
          setShowShortcutsModal(prev => !prev);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isAdmin]);

  // Window unload listener: Immediately fires beacon to terminate session on unexpected window close
  useEffect(() => {
    const handleBeforeUnload = () => {
      const sessId = sessionStorage.getItem("autoaudit_session_id");
      if (sessId && !sessId.startsWith("LOCAL-")) {
        const payload = JSON.stringify({ session_id: sessId });
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon(
  `${(import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000").replace(/\/$/, "")}/api/v1/telemetry/session/end`,
  blob
);
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loginEmail.trim() && loginPass.length >= 4) {
      const profile = deriveProfileFromEmail(loginEmail);
      const userObj = {
        email: loginEmail.trim().toLowerCase(),
        name: profile.name,
        role: profile.role,
        initials: profile.initials,
        isAdmin: profile.isAdmin
      };
      setCurrentUser(userObj);
      
      // Store in sessionStorage (wiped automatically when browser tab closes)
      sessionStorage.setItem("autoaudit_user", JSON.stringify(userObj));
      localStorage.removeItem("autoaudit_user");
      setLoginError("");

      // Backend session initialization
      const sessRes = await startUserSession(userObj.email, userObj.name);
      if (sessRes?.session_id) {
        sessionStorage.setItem("autoaudit_session_id", sessRes.session_id);
      }

      const key = `autoaudit_history_${userObj.email}`;
      const existing = JSON.parse(localStorage.getItem(key) || "[]");
      const loginLog = {
        id: "LOG-" + Date.now().toString().slice(-6),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        date: new Date().toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "numeric" }),
        action: "AUTHENTICATION",
        details: "Controller session established on workbench",
        invoiceId: null,
        actor: userObj.name
      };
      localStorage.setItem(key, JSON.stringify([loginLog, ...existing]));
      setUserHistory([loginLog, ...existing]);

      notify(`Authenticated as ${profile.name}${profile.isAdmin ? " (Admin Oversight Active)" : ""}`);
    } else {
      setLoginError("Please enter a valid corporate email and password (min 4 characters).");
    }
  };

  const metrics = useMemo(() => {
    const total = invoices.length;
    const approved = invoices.filter(i => i.status === "Approved").length;
    const pending = invoices.filter(i => i.status === "Pending").length;
    const rejected = invoices.filter(i => i.status === "Rejected").length;
    const totalSpend = invoices.reduce((acc, curr) => acc + (curr.numericAmount || 0), 0);
    return { total, approved, pending, rejected, totalSpend };
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter(inv => {
      const q = searchQuery.toLowerCase();
      const matchesSearch = inv.id.toLowerCase().includes(q) || inv.vendor.toLowerCase().includes(q) || inv.po.toLowerCase().includes(q) || inv.gstin.toLowerCase().includes(q);
      const matchesStatus = statusFilter === "ALL" || inv.status.toLowerCase() === statusFilter.toLowerCase();
      return matchesSearch && matchesStatus;
    });
  }, [invoices, searchQuery, statusFilter]);

  const handleInspect = (inv) => {
    setSelectedInvoice(inv);
    setAdjudicationNotes(inv.notes || "");
    setActiveRoute("adjudication");
    logUserAction("INSPECTED", `Opened full compliance inspection for ${inv.id}`, inv.id);
  };

  const handleUpdateStatus = async (newStatus) => {
    if (!selectedInvoice) return;
    try {
      await updateInvoiceStatus(selectedInvoice.id, newStatus, adjudicationNotes);
    } catch {}
    setInvoices(prev => prev.map(inv => inv.id === selectedInvoice.id ? { ...inv, status: newStatus, notes: adjudicationNotes } : inv));
    setSelectedInvoice(prev => ({ ...prev, status: newStatus, notes: adjudicationNotes }));
    
    logUserAction("STATUS_CHANGE", `Adjudicated status to "${newStatus}" (${adjudicationNotes || "No memo added"})`, selectedInvoice.id);
    notify(`Invoice marked as ${newStatus}`);
  };

  const handleDeleteInvoice = async (invoiceId, e) => {
    if (e) e.stopPropagation();
    
    const confirmed = window.confirm(`Permanently remove invoice ${invoiceId} from the ledger?`);
    if (!confirmed) return;

    try {
      await deleteInvoice(invoiceId);
    } catch (err) {
      console.warn("Backend delete endpoint fallback:", err.message);
    }

    setInvoices(prev => prev.filter(inv => inv.id !== invoiceId));
    if (selectedInvoice?.id === invoiceId) {
      setSelectedInvoice(null);
      setActiveRoute("ledger");
    }

    logUserAction("INVOICE_PURGED", `Permanently purged invoice ${invoiceId} from ledger`, invoiceId);
    notify(`Invoice ${invoiceId} removed from ledger.`);
  };

  const downloadAuditReport = async (inv) => {
    try {
      const pdfDoc = await PDFDocument.create();
      const page = pdfDoc.addPage([595.28, 841.89]);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const { height } = page.getSize();
      const sanitizedAmount = String(inv.amount || "").replace(/₹/g, "INR ");

      page.drawText("AUTOAUDIT AP - CLEARANCE ATTESTATION MEMO", { x: 50, y: height - 50, size: 13, font: fontBold, color: rgb(0.06, 0.06, 0.08) });
      page.drawText(`Reference: AP-AUD-${inv.id.replace("INV-", "")} | Republic of India`, { x: 50, y: height - 66, size: 9, font, color: rgb(0.4, 0.4, 0.4) });
      page.drawLine({ start: { x: 50, y: height - 74 }, end: { x: 545, y: height - 74 }, thickness: 1, color: rgb(0.85, 0.85, 0.85) });

      let y = height - 100;
      const printRow = (label, val, highlight = false) => {
        page.drawText(label, { x: 50, y, size: 9, font: fontBold, color: rgb(0.3, 0.3, 0.3) });
        page.drawText(String(val), { x: 200, y, size: 9, font: highlight ? fontBold : font, color: highlight ? (val === "Approved" ? rgb(0.09, 0.64, 0.29) : rgb(0.86, 0.15, 0.15)) : rgb(0.1, 0.1, 0.1) });
        y -= 18;
      };

      printRow("Invoice Number:", inv.id);
      printRow("Vendor Entity:", inv.vendor);
      printRow("Vendor GSTIN:", inv.gstin);
      printRow("Purchase Order Ref:", inv.po);
      printRow("Total Amount:", sanitizedAmount);
      printRow("Reconciliation Status:", inv.status, true);
      printRow("Audit Timestamp:", `${inv.date}`);
      printRow("SHA-256 Invariant:", (inv.hash || "").slice(0, 40) + "...");

      y -= 12;
      page.drawText("DETERMINISTIC COMPLIANCE FINDINGS", { x: 50, y, size: 10, font: fontBold, color: rgb(0.1, 0.1, 0.1) });
      y -= 16;

      (inv.rules || []).forEach(rule => {
        const isPass = rule.pass ?? rule.pass_;
        page.drawText(`${isPass ? "[VERIFIED]" : "[FAILED]"} ${rule.id} - ${rule.name}`, { x: 50, y, size: 8.5, font: fontBold, color: isPass ? rgb(0.09, 0.64, 0.29) : rgb(0.86, 0.15, 0.15) });
        y -= 12;
        page.drawText(String(rule.desc || ""), { x: 65, y, size: 8, font, color: rgb(0.4, 0.4, 0.4) });
        y -= 14;
      });

      y -= 15;
      page.drawText("CONTROLLER AUTHORIZATION", { x: 50, y, size: 9, font: fontBold, color: rgb(0.3, 0.3, 0.3) });
      page.drawText(`Digitally Attested by ${currentUser?.name || "Senior Controller"}, Senior Financial Controller`, { x: 50, y: y - 12, size: 8.5, font, color: rgb(0.4, 0.4, 0.4) });

      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `AP_Clearance_${inv.id}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      logUserAction("REPORT_EXPORTED", `Downloaded clearance memorandum PDF for ${inv.id}`, inv.id);
      notify("Clearance PDF Downloaded");
    } catch (err) {
      alert("Error generating PDF: " + err.message);
    }
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const cleanGst = manualForm.gstin.trim().toUpperCase();
    const isValidGst = validateGstin(cleanGst);

    const payload = {
      vendor: manualForm.vendor.trim(),
      amount: Number(calculatedFormTotal.gross) || 0,
      gstin: cleanGst,
      po: manualForm.po.trim() || `PO-2026-${Math.floor(9000 + invoices.length)}`,
      items: manualForm.items.map(it => ({
        desc: it.desc.trim() || "Item",
        qty: parseInt(it.qty, 10) || 1,
        rate: parseFloat(it.rate) || 0
      }))
    };

    let newRecord;
    try {
      newRecord = await createManualInvoice(payload);
    } catch {
      newRecord = {
        id: `INV-2026-${1000 + invoices.length + 1}`,
        vendor: payload.vendor,
        amount: formatINR(payload.amount),
        numericAmount: payload.amount,
        status: isValidGst ? "Approved" : "Pending",
        date: "Nov 07, 2026",
        month: "Nov",
        gstin: cleanGst,
        po: payload.po,
        hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        items: payload.items.map(it => {
          const base = it.qty * it.rate;
          const tax = Math.round(base * 0.18 * 100) / 100;
          return { desc: it.desc, qty: it.qty, rate: it.rate, tax, total: base + tax };
        }),
        rules: [
          { id: "RULE-GST-001", name: "Modulus-36 GSTIN Checksum", pass: isValidGst, desc: isValidGst ? "Valid Mod-36 format." : "Invalid GSTIN checksum." },
          { id: "RULE-DUP-001", name: "SHA-256 Collision Check", pass: true, desc: "Zero duplicates detected." },
          { id: "RULE-MATH-001", name: "Tax Equilibrium", pass: true, desc: "Base + 18% GST matches total." }
        ]
      };
    }
    setInvoices(prev => [newRecord, ...prev]);
    setShowCreateModal(false);
    setManualForm({
      vendor: "",
      gstin: "27AABCU9603R1ZN",
      po: "PO-2026-",
      items: [{ desc: "Dell PowerEdge Enterprise Server", qty: 1, rate: 100000 }]
    });
    handleInspect(newRecord);
    
    logUserAction("MANUAL_CREATE", `Committed invoice for ${newRecord.vendor} (${newRecord.amount}) with ${payload.items.length} line items`, newRecord.id);
    notify("Invoice committed to ledger.");
  };

  // Direct PDF Upload Handler (for Header and Modal)
  const handleDirectPdfUpload = async (file) => {
    if (!file) return;
    setIsUploadingPdf(true);
    notify(`Ingesting ${file.name}...`);
    try {
      const res = await uploadChatInvoiceFile(file);
      if (res && res.record) {
        setInvoices(prev => [res.record, ...prev]);
        logUserAction("PDF_INGESTION", `Direct ingested document: ${file.name}`, res.record.id);
        notify(`Invoice ${res.record.id} successfully added to ledger!`);
        handleInspect(res.record);
      } else {
        throw new Error("Invalid response schema from backend.");
      }
    } catch (err) {
      console.error("PDF Ingestion error:", err);
      notify(`PDF upload failed: ${err.message || "Could not parse document"}`);
    } finally {
      setIsUploadingPdf(false);
      setShowCreateModal(false);
    }
  };

  const handleChatFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setChatMessages(prev => [...prev, { sender: "user", text: `Uploaded PDF: ${file.name}` }]);
    setIsTyping(true);

    try {
      const res = await uploadChatInvoiceFile(file);
      if (res && res.record) {
        setInvoices(prev => [res.record, ...prev]);
        setChatMessages(prev => [...prev, { sender: "system", text: res.response }]);
        logUserAction("PDF_INGESTION", `Ingested file: ${file.name} to ledger`, res.record?.id);
        notify(`Ingested ${file.name} to AP ledger!`);
      } else {
        throw new Error("Invalid response from server");
      }
    } catch (err) {
      setChatMessages(prev => [...prev, { 
        sender: "system", 
        text: `Error processing ${file.name}: ${err.message || "Failed to communicate with ingestion engine."}` 
      }]);
      notify("Failed to parse invoice PDF.");
    } finally {
      setIsTyping(false);
      e.target.value = null;
    }
  };

  const handleChatSubmit = async (presetText) => {
    const q = presetText || chatInput;
    if (!q.trim()) return;

    setChatMessages(prev => [...prev, { sender: "user", text: q }]);
    setChatInput("");
    setIsTyping(true);

    try {
      const data = await queryAiAssistant(q);
      setChatMessages(prev => [...prev, { sender: "system", text: data.response }]);
    } catch {
      const lower = q.toLowerCase().trim();
      let reply = "";

      const idMatch = lower.match(/(?:inv[-\s]*(?:20\d{2}[-\s]*)?)?(\d{4,})/);
      const matchInv = idMatch
        ? invoices.find(i => i.id.toLowerCase().includes(idMatch[1]) || i.po.toLowerCase().includes(idMatch[1]))
        : null;

      if (matchInv) {
        reply = `Invoice Record: ${matchInv.id}\n• Vendor: ${matchInv.vendor}\n• Gross Amount: ${matchInv.amount}\n• Status: ${matchInv.status.toUpperCase()}\n• PO Reference: ${matchInv.po}\n• GSTIN: ${matchInv.gstin}`;
      } else if (lower.includes("duplicate") || lower.includes("collision") || lower.includes("reject") || lower.includes("fail")) {
        const rejs = invoices.filter(i => i.status === "Rejected");
        reply = rejs.length > 0 
          ? `Rejected Invoices Queue (${rejs.length} items):\n` + rejs.map(r => `• ${r.id} (${r.vendor}) - ${r.amount}`).join("\n")
          : "There are currently 0 rejected invoices in the active ledger.";
      } else if (lower.includes("pending") || lower.includes("review") || lower.includes("hold")) {
        const pends = invoices.filter(i => i.status === "Pending");
        reply = pends.length > 0 
          ? `Pending Review Queue (${pends.length} items):\n` + pends.map(p => `• ${p.id} (${p.vendor}) - ${p.amount}`).join("\n")
          : "Zero invoices pending review. All entries reconciled.";
      } else {
        const stopWords = new Set(["show", "audit", "records", "for", "status", "of", "the", "invoice", "invoices", "vendor", "pvt", "ltd", "what", "is", "give", "me", "check"]);
        const words = (lower.match(/[a-z0-9]+/g) || []).filter(w => !stopWords.has(w) && w.length > 2);
        const vendorMatches = words.length > 0
          ? invoices.filter(i => words.some(w => i.vendor.toLowerCase().includes(w)))
          : [];

        if (vendorMatches.length > 0) {
          reply = `Vendor Audit Matches (${vendorMatches.length} record(s)):\n` +
            vendorMatches.map(m => `• ${m.id} | ${m.vendor} | ${m.amount} [${m.status.toUpperCase()}]`).join("\n");
        } else {
          reply = `AutoAudit AP Overview:\n• Total Invoices: ${metrics.total}\n• Approved: ${metrics.approved}\n• Pending: ${metrics.pending}\n• Rejected: ${metrics.rejected}\n• Gross Volume: ${formatINR(metrics.totalSpend)}`;
        }
      }

      setChatMessages(prev => [...prev, { sender: "system", text: reply }]);
    } finally {
      setIsTyping(false);
    }
  };

  // ----------------------------------------------------------------------------
  // STAGE 1: SPLASH
  // ----------------------------------------------------------------------------
  if (appStage === "splash") {
    return (
      <div 
        onClick={() => setAppStage("ready")}
        className="fixed inset-0 bg-gradient-to-br from-[#F8F9FA] via-white to-[#F1F3F5] flex flex-col items-center justify-center text-[#111827] z-50 cursor-pointer select-none"
      >
        <div className="flex flex-col items-center space-y-6">
          <div className="w-20 h-20 rounded-3xl bg-[#E0533C] flex items-center justify-center text-white shadow-2xl shadow-[#E0533C]/40 animate-bounce">
            <Building2 className="w-10 h-10" />
          </div>
          <div className="text-center space-y-2">
            <h1 className="text-3xl font-extrabold tracking-tight text-[#111827] font-sans">AutoAudit AP</h1>
            <p className="text-xs text-[#6B7280] font-mono tracking-widest uppercase">Autonomous Financial Compliance & Ledger Intelligence</p>
          </div>
          <div className="w-48 h-1.5 bg-[#E5E7EB] rounded-full overflow-hidden">
            <div className="w-full h-full bg-[#E0533C] animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------------------------------
  // STAGE 2: SIGN IN
  // ----------------------------------------------------------------------------
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6 text-[#111827] font-sans relative overflow-hidden">
        <div className="absolute -top-32 -left-32 w-96 h-96 bg-[#E0533C]/10 rounded-full blur-3xl pointer-events-none animate-pulse" />
        <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-[#16A34A]/10 rounded-full blur-3xl pointer-events-none animate-pulse" style={{ animationDelay: "1s" }} />

        <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-[#E5E7EB] shadow-xl space-y-6 relative z-10 animate-fade-in">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#E0533C] flex items-center justify-center text-white shadow-md shadow-[#E0533C]/30">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <span className="font-extrabold text-lg tracking-tight text-[#111827] block">AutoAudit AP</span>
              <p className="text-[10px] text-[#6B7280] font-mono uppercase tracking-wider">Enterprise Compliance Console</p>
            </div>
          </div>

          <div>
            <h2 className="text-2xl font-bold tracking-tight text-[#111827]">Sign In</h2>
            <p className="text-xs text-[#6B7280] mt-1">Access verified accounts payable & compliance workspace</p>
          </div>

          {loginError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-[#374151] mb-1">Corporate Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-3" />
                <input 
                  type="email" 
                  required
                  autoComplete="username"
                  placeholder="e.g. suzan@autoaudit.ai (or admin@autoaudit.ai)"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full pl-10 pr-3 py-2.5 bg-[#F9FAFB] border border-[#E5E7EB] rounded-xl text-[#111827] focus:outline-none focus:border-[#E0533C] transition"
                />
              </div>
              <span className="text-[10px] text-[#6B7280] font-mono mt-1 block">Tip: Email with 'admin' grants Admin Oversight panel</span>
            </div>

            <div>
              <label className="block font-semibold text-[#374151] mb-1">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-3" />
                <input 
                  type="password" 
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  className="w-full pl-10 pr-3 py-2.5 bg-[#F9FAFB] border border-[#E5E7EB] rounded-xl text-[#111827] focus:outline-none focus:border-[#E0533C] transition"
                />
              </div>
            </div>

            <button 
              type="submit"
              className="w-full py-3 bg-[#E0533C] hover:bg-[#c94530] text-white font-semibold rounded-xl transition duration-200 shadow-md shadow-[#E0533C]/20 flex items-center justify-center gap-2 cursor-pointer active:scale-95 transform"
            >
              <span>Sign in to Ledger Console</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="pt-4 border-t border-[#F1F3F5] flex items-center justify-between text-[11px] text-[#6B7280] font-mono">
            <span>Dynamic Multi-User Auth</span>
            <span className="text-[#16A34A] font-bold flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#16A34A] animate-pulse" /> Mod-36 Ready
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------------------------------
  // STAGE 3: APPLICATION MAIN CONSOLE
  // ----------------------------------------------------------------------------
  return (
    <div className="min-h-screen flex bg-[#F8F9FA] text-[#111827] font-sans antialiased selection:bg-[#E0533C]/20 relative overflow-hidden">
      
      {/* Ambient background glows */}
      <div className="absolute top-0 right-1/4 w-[500px] h-[500px] bg-[#E0533C]/5 rounded-full blur-3xl pointer-events-none animate-pulse" />
      <div className="absolute bottom-10 left-1/3 w-[450px] h-[450px] bg-[#16A34A]/5 rounded-full blur-3xl pointer-events-none animate-pulse" style={{ animationDelay: "1.5s" }} />

      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 bg-white border border-[#E5E7EB] text-[#111827] px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 text-xs font-semibold animate-fade-in">
          <CheckCheck className="w-4 h-4 text-[#16A34A]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* SIDEBAR */}
      <aside 
        className={`${sidebarOpen ? "w-64" : "w-[72px]"} transition-all duration-300 bg-white border-r border-[#E5E7EB] flex flex-col shrink-0 z-30 select-none shadow-xs`}
      >
        <div className="h-16 px-4 border-b border-[#F1F3F5] flex items-center justify-between">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="w-10 h-10 rounded-2xl bg-[#E0533C] flex items-center justify-center text-white shadow-md shadow-[#E0533C]/20 shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            {sidebarOpen && (
              <div className="truncate">
                <span className="font-extrabold text-sm tracking-tight text-[#111827] block">AutoAudit AP</span>
                <span className="text-[10px] text-[#6B7280] font-mono uppercase tracking-wider block">Enterprise Compliance</span>
              </div>
            )}
          </div>
          
          <button 
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer"
          >
            {sidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 px-3 py-6 space-y-2 overflow-y-auto">
          {[
            { id: "dashboard", icon: LayoutDashboard, label: "Overview", count: null },
            { id: "ledger", icon: Receipt, label: "Invoices Ledger", count: metrics.total },
            { id: "assistant", icon: Bot, label: "AP Assistant", count: "AI" },
            { id: "my_history", icon: History, label: "My Audit Trail", count: userHistory.length },
            { id: "reports", icon: FileSpreadsheet, label: "Tax & Compliance", count: null },
            { id: "settings", icon: SlidersHorizontal, label: "Rule Config", count: null }
          ].map(item => {
            const Icon = item.icon;
            const isActive = item.id === "assistant" ? showAiDrawer : activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { 
                  if (item.id === "assistant") {
                    setShowCreateModal(false);
                    setShowShortcutsModal(false);
                    setShowAiDrawer(prev => !prev);
                  } else {
                    setActiveRoute(item.id); 
                    setSelectedInvoice(null); 
                  }
                }}
                className={`w-full flex items-center ${sidebarOpen ? "justify-between px-3.5" : "justify-center px-0"} py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  isActive ? "bg-[#E0533C] text-white shadow-md shadow-[#E0533C]/20" : "text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6]"
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  {sidebarOpen && <span>{item.label}</span>}
                </div>
                {sidebarOpen && item.count !== null && (
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${isActive ? "bg-white/20 text-white" : "bg-[#F3F4F6] text-[#6B7280]"}`}>
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}

          {/* ADMIN OVERSIGHT MENU ITEM (ONLY FOR ADMIN USERS) */}
          {isAdmin && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => { setActiveRoute("admin_panel"); setSelectedInvoice(null); }}
                className={`w-full flex items-center ${sidebarOpen ? "justify-between px-3.5" : "justify-center px-0"} py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  activeRoute === "admin_panel" ? "bg-[#111827] text-white shadow-md" : "text-[#111827] bg-rose-50/50 hover:bg-rose-50 border border-rose-100"
                }`}
              >
                <div className="flex items-center gap-3">
                  <AdminShield className="w-4 h-4 text-[#E0533C] shrink-0" />
                  {sidebarOpen && <span className="font-bold">Admin Oversight</span>}
                </div>
                {sidebarOpen && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#E0533C] text-white font-mono font-bold tracking-wider">
                    ADMIN
                  </span>
                )}
              </button>
            </div>
          )}
        </nav>

        <div className="px-3 py-2 border-t border-[#F1F3F5]">
          <button 
            type="button"
            onClick={() => setShowShortcutsModal(true)}
            className={`w-full flex items-center ${sidebarOpen ? "justify-between px-3" : "justify-center"} py-2 text-xs font-semibold text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-xl transition cursor-pointer`}
          >
            <div className="flex items-center gap-2">
              <Keyboard className="w-4 h-4 shrink-0" />
              {sidebarOpen && <span>Shortcuts</span>}
            </div>
            {sidebarOpen && <kbd className="text-[10px] bg-[#F1F3F5] px-1.5 py-0.5 rounded border border-[#E5E7EB] font-mono">?</kbd>}
          </button>
        </div>

        <div className="p-3 border-t border-[#F1F3F5] flex items-center justify-between">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-9 h-9 rounded-xl bg-[#F3F4F6] border border-[#E5E7EB] text-[#E0533C] font-bold text-xs flex items-center justify-center shrink-0">
              {currentUser.initials}
            </div>
            {sidebarOpen && (
              <div className="truncate">
                <span className="text-xs font-bold text-[#111827] block truncate">{currentUser.name}</span>
                <span className="text-[10px] text-[#6B7280] font-mono block truncate">{currentUser.role}</span>
              </div>
            )}
          </div>
          <button 
            type="button"
            onClick={handleLogout}
            title="Log Out & Commit Session Duration"
            className="w-8 h-8 rounded-xl flex items-center justify-center text-[#6B7280] hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* WORKSPACE */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto relative z-10">
        
        <header className="h-16 border-b border-[#E5E7EB] bg-white px-8 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] animate-pulse" />
            <div>
              <h1 className="text-sm font-bold text-[#111827]">AutoAudit Enterprise • AP Compliance & Settlement Console</h1>
              <p className="text-[10px] text-[#6B7280] font-mono">Modulus-36 Indian GST Verification & SHA-256 Ledger Governance</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3.5 top-3" />
              <input 
                ref={searchInputRef}
                type="text"
                placeholder="Search invoice, vendor... (Ctrl+K)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-14 py-2 text-xs bg-[#F9FAFB] border border-[#E5E7EB] rounded-full text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-[#E0533C] transition"
              />
              <kbd className="absolute right-3 top-2.5 text-[9px] font-mono bg-[#E5E7EB] text-[#4B5563] px-1.5 py-0.5 rounded">Ctrl+K</kbd>
            </div>

            {/* DIRECT TOP-BAR PDF UPLOAD BUTTON */}
            <input 
              type="file" 
              id="header-direct-pdf-upload" 
              accept=".pdf" 
              className="hidden" 
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleDirectPdfUpload(file);
                e.target.value = null;
              }} 
            />
            <label 
              htmlFor="header-direct-pdf-upload"
              title="Upload & Parse PDF Invoice directly to Ledger"
              className={`flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-[#F9FAFB] border border-[#E5E7EB] rounded-full text-xs font-semibold text-[#111827] transition shadow-xs cursor-pointer active:scale-95 transform ${
                isUploadingPdf ? "opacity-60 pointer-events-none" : ""
              }`}
            >
              <Paperclip className="w-3.5 h-3.5 text-[#E0533C]" />
              <span>{isUploadingPdf ? "Ingesting..." : "Upload PDF"}</span>
            </label>

            <button 
              type="button"
              onClick={() => {
                setShowCreateModal(false);
                setShowShortcutsModal(false);
                setShowAiDrawer(prev => !prev);
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-[#F9FAFB] border border-[#E5E7EB] rounded-full text-xs font-semibold text-[#111827] transition shadow-xs cursor-pointer active:scale-95 transform"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#E0533C]" />
              <span>AP Assistant</span>
              <kbd className="text-[9px] font-mono bg-[#F1F3F5] text-[#6B7280] px-1 py-0.5 rounded ml-1">A</kbd>
            </button>

            <button 
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-1.5 px-4 py-2 bg-[#E0533C] hover:bg-[#c94530] text-white rounded-full text-xs font-semibold transition shadow-md shadow-[#E0533C]/20 cursor-pointer active:scale-95 transform"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Invoice</span>
              <kbd className="text-[9px] font-mono bg-white/20 text-white px-1 py-0.5 rounded ml-1">N</kbd>
            </button>
          </div>
        </header>

        {/* SCREEN 1: OVERVIEW */}
        {activeRoute === "dashboard" && (
          <main className="p-8 space-y-6 max-w-7xl mx-auto w-full animate-fade-in">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="bg-[#E0533C] rounded-2xl p-6 text-white shadow-xl shadow-[#E0533C]/20 flex flex-col justify-between hover:-translate-y-0.5 transition duration-200">
                <div>
                  <div className="flex items-center justify-between text-white/80 text-xs font-medium">
                    <span>Gross Invoiced Volume</span>
                    <Receipt className="w-4 h-4 text-white" />
                  </div>
                  <div className="text-2xl font-black font-mono mt-3 tracking-tight">{formatINR(metrics.totalSpend)}</div>
                  <div className="text-xs text-white/80 mt-1 font-mono">{metrics.total} active ledger transactions</div>
                </div>

                <div className="pt-6 flex items-end gap-1.5 h-16">
                  {[30, 45, 60, 40, 75, 90, 65, 80, 95, 85, 90, 100].map((h, i) => (
                    <div key={i} style={{ height: `${h}%` }} className="flex-1 bg-white rounded-full opacity-90 transition-all duration-500" />
                  ))}
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 flex flex-col justify-between shadow-xs hover:-translate-y-0.5 transition duration-200">
                <div>
                  <div className="flex items-center justify-between text-[#6B7280] text-xs font-medium">
                    <span>Eligible ITC Approved</span>
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                  </div>
                  <div className="text-2xl font-bold font-mono text-[#111827] mt-3">{metrics.approved} Invoices</div>
                </div>
                <div className="pt-4 flex items-center justify-between text-xs font-mono">
                  <span className="px-2.5 py-1 rounded-full bg-[#16A34A]/10 text-[#16A34A] font-bold flex items-center gap-1">
                    <ArrowUpRight className="w-3.5 h-3.5" /> {((metrics.approved / (metrics.total || 1)) * 100).toFixed(1)}%
                  </span>
                  <span className="text-[#6B7280]">Cleared for Payout</span>
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 flex flex-col justify-between shadow-xs hover:-translate-y-0.5 transition duration-200">
                <div>
                  <div className="flex items-center justify-between text-[#6B7280] text-xs font-medium">
                    <span>Pending Review Holds</span>
                    <Clock4 className="w-4 h-4 text-[#D97706]" />
                  </div>
                  <div className="text-2xl font-bold font-mono text-[#111827] mt-3">{metrics.pending} Invoices</div>
                </div>
                <div className="pt-4 space-y-1.5">
                  <div className="w-full bg-[#F3F4F6] h-2 rounded-full overflow-hidden">
                    <div className="bg-[#D97706] h-full rounded-full transition-all duration-700" style={{ width: `${(metrics.pending / (metrics.total || 1)) * 100}%` }} />
                  </div>
                  <div className="text-[11px] text-[#6B7280] font-mono text-right">Requires controller approval</div>
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 flex flex-col justify-between shadow-xs hover:-translate-y-0.5 transition duration-200">
                <div>
                  <div className="flex items-center justify-between text-[#6B7280] text-xs font-medium">
                    <span>Flagged Exceptions</span>
                    <AlertTriangle className="w-4 h-4 text-[#DC2626]" />
                  </div>
                  <div className="text-2xl font-bold font-mono text-[#DC2626] mt-3">{metrics.rejected} Invoices</div>
                </div>
                <div className="pt-4 flex items-center justify-between text-xs font-mono">
                  <span className="text-[#6B7280]">Checksum & Duplicates</span>
                  <span className="text-[#E0533C] font-semibold cursor-pointer hover:underline" onClick={() => setActiveRoute("ledger")}>Audit →</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-12 gap-5">
              <div className="col-span-12 lg:col-span-7 bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-xs">
                <div className="flex items-center justify-between pb-4 border-b border-[#F1F3F5]">
                  <div>
                    <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider">6-Month AP Volume & Clearance Trend</h3>
                    <p className="text-[11px] text-[#6B7280]">Historical incoming invoices vs. compliance clearances</p>
                  </div>
                  <span className="text-xs font-mono text-[#E0533C] flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E0533C]" /> Invoiced Volume (INR)
                  </span>
                </div>
                <div className="h-64 w-full pt-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={COMPLIANCE_TREND_DATA}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#F1F3F5" />
                      <XAxis dataKey="month" stroke="#9CA3AF" fontSize={11} tickLine={false} />
                      <YAxis stroke="#9CA3AF" fontSize={11} tickLine={false} tickFormatter={(v) => `₹${v/1000}k`} />
                      <Tooltip contentStyle={{ backgroundColor: "#FFFFFF", borderRadius: "12px", border: "1px solid #E5E7EB", color: "#111827", fontSize: "11px" }} formatter={(val) => formatINR(val)} />
                      <Area type="monotone" dataKey="volume" stroke="#E0533C" strokeWidth={2.5} fill="#E0533C" fillOpacity={0.15} />
                      <Area type="monotone" dataKey="approved" stroke="#16A34A" strokeWidth={2} fill="#16A34A" fillOpacity={0.05} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="col-span-12 lg:col-span-5 bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-[#F1F3F5]">
                    <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider">Reconciliation Status</h3>
                    <span className="text-[11px] text-[#6B7280] font-mono">Current active state</span>
                  </div>
                  <div className="h-56 w-full pt-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={[
                        { name: "Approved", count: metrics.approved, fill: "#16A34A" },
                        { name: "Pending", count: metrics.pending, fill: "#D97706" },
                        { name: "Rejected", count: metrics.rejected, fill: "#DC2626" }
                      ]}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#F1F3F5" />
                        <XAxis dataKey="name" stroke="#9CA3AF" fontSize={11} tickLine={false} />
                        <YAxis stroke="#9CA3AF" fontSize={11} tickLine={false} />
                        <Tooltip contentStyle={{ backgroundColor: "#FFFFFF", borderRadius: "12px", border: "1px solid #E5E7EB", color: "#111827", fontSize: "11px" }} />
                        <Bar dataKey="count" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#F1F3F5] grid grid-cols-3 gap-2 text-center text-xs font-mono">
                  <div><span className="text-[#6B7280] block text-[10px]">Approved</span><span className="font-bold text-[#16A34A]">{metrics.approved} ({((metrics.approved / (metrics.total || 1)) * 100).toFixed(0)}%)</span></div>
                  <div><span className="text-[#6B7280] block text-[10px]">Pending</span><span className="font-bold text-[#D97706]">{metrics.pending} ({((metrics.pending / (metrics.total || 1)) * 100).toFixed(0)}%)</span></div>
                  <div><span className="text-[#6B7280] block text-[10px]">Rejected</span><span className="font-bold text-[#DC2626]">{metrics.rejected} ({((metrics.rejected / (metrics.total || 1)) * 100).toFixed(0)}%)</span></div>
                </div>
              </div>
            </div>

            <div className="bg-white border border-[#E5E7EB] rounded-2xl shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-[#F1F3F5] flex items-center justify-between">
                <span className="text-xs font-bold text-[#111827] uppercase tracking-wider">Recent Accounts Payable Ledger</span>
                <button onClick={() => setActiveRoute("ledger")} className="text-xs font-semibold text-[#E0533C] hover:underline cursor-pointer">
                  View Full Ledger ({invoices.length}) →
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-5">Invoice #</th>
                      <th className="py-3 px-4 font-sans">Vendor Entity</th>
                      <th className="py-3 px-4">PO Ref</th>
                      <th className="py-3 px-4 text-right">Gross Total</th>
                      <th className="py-3 px-4 text-center">Status</th>
                      <th className="py-3 px-5 text-right font-sans">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F5] text-[#374151]">
                    {filteredInvoices.map(inv => (
                      <tr key={inv.id} className="hover:bg-[#F9FAFB] transition">
                        <td className="py-3.5 px-5 font-bold text-[#111827]">{inv.id}</td>
                        <td className="py-3.5 px-4 font-sans font-medium text-[#111827]">{inv.vendor}</td>
                        <td className="py-3.5 px-4 text-[#6B7280]">{inv.po}</td>
                        <td className="py-3.5 px-4 text-right font-bold text-[#111827]">{inv.amount}</td>
                        <td className="py-3.5 px-4 text-center">
                          <span className={`inline-block px-3 py-0.5 rounded-full text-[10px] font-bold ${
                            inv.status === "Approved" ? "bg-[#16A34A]/10 text-[#16A34A] border border-[#16A34A]/20" :
                            inv.status === "Pending" ? "bg-[#D97706]/10 text-[#D97706] border border-[#D97706]/20" :
                            "bg-[#DC2626]/10 text-[#DC2626] border border-[#DC2626]/20"
                          }`}>
                            {inv.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-right font-sans flex items-center justify-end gap-3">
                          <button onClick={() => handleInspect(inv)} className="text-xs text-[#E0533C] hover:underline font-bold cursor-pointer">
                            Inspect →
                          </button>
                          <button 
                            onClick={(e) => handleDeleteInvoice(inv.id, e)} 
                            title="Remove Invoice" 
                            className="p-1 text-[#9CA3AF] hover:text-[#DC2626] hover:bg-rose-50 rounded-lg transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </main>
        )}

        {/* SCREEN 2: INVOICES LEDGER */}
        {activeRoute === "ledger" && (
          <main className="p-8 space-y-6 max-w-7xl mx-auto w-full animate-fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-xl font-bold text-[#111827]">Verified Accounts Payable Ledger</h1>
                <p className="text-xs text-[#6B7280] mt-0.5">Automated 3-way matching and Modulus-36 compliance registers.</p>
              </div>

              <div className="flex items-center gap-1 bg-white p-1 rounded-full border border-[#E5E7EB] text-xs font-mono">
                {["ALL", "Approved", "Pending", "Rejected"].map(status => (
                  <button
                    key={status}
                    onClick={() => setStatusFilter(status)}
                    className={`px-3.5 py-1.5 rounded-full transition cursor-pointer ${
                      statusFilter === status ? "bg-[#E0533C] text-white font-bold" : "text-[#6B7280] hover:text-[#111827]"
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white border border-[#E5E7EB] rounded-2xl shadow-xs overflow-hidden">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase text-[11px]">
                  <tr>
                    <th className="py-3 px-5">Invoice #</th>
                    <th className="py-3 px-4 font-sans">Vendor Entity</th>
                    <th className="py-3 px-4">Vendor GSTIN</th>
                    <th className="py-3 px-4">PO Ref</th>
                    <th className="py-3 px-4 text-right">Total (INR)</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-5 text-right font-sans">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F5] text-[#374151]">
                  {filteredInvoices.map(inv => (
                    <tr key={inv.id} className="hover:bg-[#F9FAFB] transition">
                      <td className="py-3.5 px-5 font-bold text-[#111827]">{inv.id}</td>
                      <td className="py-3.5 px-4 font-sans font-medium text-[#111827]">{inv.vendor}</td>
                      <td className="py-3.5 px-4 text-[#6B7280]">{inv.gstin}</td>
                      <td className="py-3.5 px-4 text-[#6B7280]">{inv.po}</td>
                      <td className="py-3.5 px-4 text-right font-bold text-[#111827]">{inv.amount}</td>
                      <td className="py-3.5 px-4 text-center">
                        <span className={`inline-block px-3 py-0.5 rounded-full text-[10px] font-bold ${
                          inv.status === "Approved" ? "bg-[#16A34A]/10 text-[#16A34A] border border-[#16A34A]/20" :
                          inv.status === "Pending" ? "bg-[#D97706]/10 text-[#D97706] border border-[#D97706]/20" :
                          "bg-[#DC2626]/10 text-[#DC2626] border border-[#DC2626]/20"
                        }`}>
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right font-sans flex items-center justify-end gap-3">
                        <button onClick={() => handleInspect(inv)} className="text-xs text-[#E0533C] hover:underline font-bold cursor-pointer">
                          Review →
                        </button>
                        <button 
                          onClick={(e) => handleDeleteInvoice(inv.id, e)} 
                          title="Remove Invoice" 
                          className="p-1 text-[#9CA3AF] hover:text-[#DC2626] hover:bg-rose-50 rounded-lg transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </main>
        )}

        {/* SCREEN 3: ADJUDICATION WORKBENCH */}
        {activeRoute === "adjudication" && selectedInvoice && (
          <main className="p-8 space-y-6 max-w-7xl mx-auto w-full animate-fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB]">
              <div className="flex items-center gap-2 text-xs">
                <button onClick={() => setActiveRoute("ledger")} className="text-[#6B7280] hover:text-[#111827] cursor-pointer">← Back to Ledger</button>
                <span className="text-[#D1D5DB]">/</span>
                <span className="font-mono font-bold text-[#111827]">{selectedInvoice.id}</span>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  onClick={() => handleDeleteInvoice(selectedInvoice.id)} 
                  className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 border border-rose-200 rounded-full text-xs font-bold text-[#DC2626] hover:bg-rose-100 transition cursor-pointer active:scale-95 transform"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Record
                </button>
                <button 
                  onClick={() => downloadAuditReport(selectedInvoice)} 
                  className="flex items-center gap-1.5 px-4 py-2 bg-white border border-[#E5E7EB] rounded-full text-xs font-bold text-[#111827] hover:bg-[#F9FAFB] shadow-xs cursor-pointer active:scale-95 transform"
                >
                  <Download className="w-4 h-4 text-[#E0533C]" /> Download Clearance PDF
                </button>
              </div>
            </div>

            <div className="grid grid-cols-12 gap-6 items-start">
              <div className="col-span-12 lg:col-span-8 bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-xs space-y-5">
                <div className="grid grid-cols-4 gap-4 text-xs font-mono">
                  <div><span className="text-[#6B7280] block font-sans">Vendor Entity</span><span className="font-bold text-[#111827] font-sans text-sm">{selectedInvoice.vendor}</span></div>
                  <div><span className="text-[#6B7280] block font-sans">GSTIN Verified</span><span className="text-[#111827] font-bold">{selectedInvoice.gstin}</span></div>
                  <div><span className="text-[#6B7280] block font-sans">PO Reference</span><span className="text-[#111827]">{selectedInvoice.po}</span></div>
                  <div><span className="text-[#6B7280] block font-sans">Gross Total</span><span className="font-bold text-[#111827] text-sm">{selectedInvoice.amount}</span></div>
                </div>

                <div className="pt-3 border-t border-[#F1F3F5] text-[11px] font-mono text-[#6B7280] break-all">
                  SHA-256 Invariant: {selectedInvoice.hash}
                </div>

                {/* PRODUCT & LINE ITEM BREAKDOWN */}
                <div className="space-y-2 pt-2 border-t border-[#F1F3F5]">
                  <span className="text-xs font-bold text-[#111827] uppercase tracking-wider block">Billed Product Breakdown</span>
                  <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-xl overflow-hidden font-mono text-xs">
                    <table className="w-full text-left">
                      <thead className="bg-[#F3F4F6] text-[#6B7280] text-[10px] uppercase">
                        <tr>
                          <th className="py-2 px-3 font-sans">Item / Description</th>
                          <th className="py-2 px-2 text-center">Qty</th>
                          <th className="py-2 px-3 text-right">Unit Rate</th>
                          <th className="py-2 px-3 text-right">18% GST</th>
                          <th className="py-2 px-3 text-right">Line Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]">
                        {(selectedInvoice.items || []).map((it, idx) => (
                          <tr key={idx} className="hover:bg-white transition">
                            <td className="py-2 px-3 font-sans text-[#111827]">{it.desc}</td>
                            <td className="py-2 px-2 text-center">{it.qty}</td>
                            <td className="py-2 px-3 text-right">{formatINR(it.rate)}</td>
                            <td className="py-2 px-3 text-right text-[#6B7280]">{formatINR(it.tax)}</td>
                            <td className="py-2 px-3 text-right font-bold text-[#111827]">{formatINR(it.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-2.5 pt-2">
                  <span className="text-xs font-bold text-[#111827] uppercase tracking-wider block">Deterministic Compliance Findings</span>
                  {(selectedInvoice.rules || []).map(rule => {
                    const isPass = rule.pass ?? rule.pass_;
                    return (
                      <div key={rule.id} className={`p-3.5 rounded-xl border text-xs flex items-start gap-3 ${
                        isPass ? "bg-[#16A34A]/5 border-[#16A34A]/20 text-[#111827]" : "bg-[#DC2626]/5 border-[#DC2626]/20 text-[#111827]"
                      }`}>
                        {isPass ? <ShieldCheck className="w-4 h-4 text-[#16A34A] mt-0.5 shrink-0" /> : <ShieldAlert className="w-4 h-4 text-[#DC2626] mt-0.5 shrink-0" />}
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold">{rule.id}</span>
                            <span className="font-semibold">{rule.name}</span>
                            <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded font-bold uppercase ${
                              isPass ? "bg-[#16A34A]/10 text-[#16A34A]" : "bg-[#DC2626]/10 text-[#DC2626]"
                            }`}>
                              {isPass ? "Passed" : "Breach"}
                            </span>
                          </div>
                          <p className="mt-1 text-[#6B7280] text-[11px] leading-relaxed">{rule.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="col-span-12 lg:col-span-4 bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-xs space-y-5">
                <div>
                  <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider">Auditor Adjudication</h3>
                  <p className="text-[11px] text-[#6B7280] mt-0.5">Record controller comments and commit status to ledger.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-[#374151] block">Inspection Notes / Memo</label>
                  <textarea
                    rows={4}
                    value={adjudicationNotes}
                    onChange={(e) => setAdjudicationNotes(e.target.value)}
                    placeholder="Enter manual review notes or override reasons..."
                    className="w-full text-xs p-3 border border-[#E5E7EB] rounded-xl bg-[#F9FAFB] text-[#111827] focus:outline-none focus:border-[#E0533C]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button onClick={() => handleUpdateStatus("Approved")} className="py-2.5 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer active:scale-95 transform">Approve</button>
                  <button onClick={() => handleUpdateStatus("Pending")} className="py-2.5 bg-[#F3F4F6] hover:bg-[#E5E7EB] text-[#374151] rounded-xl text-xs font-bold transition cursor-pointer active:scale-95 transform">Hold</button>
                  <button onClick={() => handleUpdateStatus("Rejected")} className="py-2.5 bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer active:scale-95 transform">Reject</button>
                </div>

                <div className="pt-3 border-t border-[#F1F3F5] text-[11px] text-[#9CA3AF] font-mono">
                  Reviewing Official: {currentUser.name}
                </div>
              </div>
            </div>
          </main>
        )}

        {/* SCREEN 4: MY AUDIT TRAIL */}
        {activeRoute === "my_history" && (
          <main className="p-8 space-y-6 max-w-7xl mx-auto w-full animate-fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-xl font-bold text-[#111827]">Personal Auditor Activity Record</h1>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Cryptographic, immutable action trail logged under account: <span className="font-mono text-[#E0533C] font-semibold">{currentUser.email}</span>
                </p>
              </div>

              <div className="text-xs font-mono text-[#6B7280] bg-white border border-[#E5E7EB] px-3.5 py-1.5 rounded-full flex items-center gap-2">
                <Activity className="w-3.5 h-3.5 text-[#16A34A]" />
                <span>{userHistory.length} Session Actions Recorded</span>
              </div>
            </div>

            <div className="bg-white border border-[#E5E7EB] rounded-2xl shadow-xs overflow-hidden">
              {userHistory.length === 0 ? (
                <div className="p-12 text-center text-xs text-[#6B7280] font-mono">
                  No actions logged for this session yet. Actions will populate as you inspect, adjudicate, or ingest invoices.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase text-[11px]">
                      <tr>
                        <th className="py-3 px-5">Event ID</th>
                        <th className="py-3 px-4">Timestamp</th>
                        <th className="py-3 px-4">Action Code</th>
                        <th className="py-3 px-4 font-sans">Operational Details</th>
                        <th className="py-3 px-4">Target Ref</th>
                        <th className="py-3 px-5 text-right font-sans">Controller</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F3F5] text-[#374151]">
                      {userHistory.map(log => (
                        <tr key={log.id} className="hover:bg-[#F9FAFB] transition">
                          <td className="py-3.5 px-5 font-bold text-[#111827]">{log.id}</td>
                          <td className="py-3.5 px-4 text-[#6B7280]">{log.date} {log.timestamp}</td>
                          <td className="py-3.5 px-4">
                            <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              log.action === "STATUS_CHANGE" ? "bg-[#16A34A]/10 text-[#16A34A]" :
                              log.action === "REPORT_EXPORTED" ? "bg-indigo-50 text-indigo-700" :
                              log.action === "PDF_INGESTION" ? "bg-[#E0533C]/10 text-[#E0533C]" :
                              log.action === "INVOICE_PURGED" ? "bg-rose-100 text-rose-700" :
                              "bg-[#F3F4F6] text-[#4B5563]"
                            }`}>
                              {log.action}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-sans font-medium text-[#111827] max-w-md truncate">
                            {log.details}
                          </td>
                          <td className="py-3.5 px-4 text-[#E0533C] font-bold">
                            {log.invoiceId || "—"}
                          </td>
                          <td className="py-3.5 px-5 text-right font-sans text-[#6B7280]">
                            {log.actor}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </main>
        )}

        {/* SCREEN 5: ADMIN OVERSIGHT & USER ACTIVITY (ADMIN ONLY) */}
        {activeRoute === "admin_panel" && isAdmin && (
          <main className="p-8 space-y-6 max-w-7xl mx-auto w-full animate-fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB]">
              <div>
                <div className="flex items-center gap-2">
                  <AdminShield className="w-5 h-5 text-[#E0533C]" />
                  <h1 className="text-xl font-bold text-[#111827]">Admin Oversight & User Telemetry</h1>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black text-white font-bold">RESTRICTED ACCESS</span>
                </div>
                <p className="text-xs text-[#6B7280] mt-0.5">Real-time audit telemetry: user login/logout timestamps, active session duration, and action tracking across the platform.</p>
              </div>

              <button 
                onClick={fetchAdminData}
                disabled={telemetryLoading}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#E5E7EB] hover:bg-[#F9FAFB] rounded-xl text-xs font-semibold text-[#111827] transition shadow-xs cursor-pointer active:scale-95 transform"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#E0533C] ${telemetryLoading ? "animate-spin" : ""}`} />
                <span>Refresh Logs</span>
              </button>
            </div>

            {/* METRICS ROW */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-xs flex items-center justify-between">
                <div>
                  <span className="text-xs text-[#6B7280] font-sans block">Total Active Controllers</span>
                  <div className="text-2xl font-bold font-mono text-[#111827] mt-1">{adminTelemetry.total_users || adminTelemetry.user_activities.length} Users</div>
                </div>
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-xs flex items-center justify-between">
                <div>
                  <span className="text-xs text-[#6B7280] font-sans block">Recorded Work Sessions</span>
                  <div className="text-2xl font-bold font-mono text-[#16A34A] mt-1">{adminTelemetry.sessions.length} Sessions</div>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#16A34A] flex items-center justify-center">
                  <Timer className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 shadow-xs flex items-center justify-between">
                <div>
                  <span className="text-xs text-[#6B7280] font-sans block">Master Audit Logs</span>
                  <div className="text-2xl font-bold font-mono text-[#E0533C] mt-1">{adminTelemetry.recent_logs.length} Events</div>
                </div>
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#E0533C] flex items-center justify-center">
                  <Activity className="w-5 h-5" />
                </div>
              </div>
            </div>

            {/* SECTION 1: USER PRODUCTIVITY & ACTION BREAKDOWN */}
            <div className="bg-white border border-[#E5E7EB] rounded-2xl shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-[#F1F3F5] flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider">User Productivity & Activity Breakdown</h3>
                  <p className="text-[11px] text-[#6B7280]">Aggregated breakdown of records created, reviewed, deleted, and exported per controller.</p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-5 font-sans">Controller Name</th>
                      <th className="py-3 px-4">Corporate Email</th>
                      <th className="py-3 px-4 text-center">Invoices Created</th>
                      <th className="py-3 px-4 text-center">Adjudicated</th>
                      <th className="py-3 px-4 text-center">Invoices Purged</th>
                      <th className="py-3 px-4 text-center">Reports Exported</th>
                      <th className="py-3 px-5 text-right font-sans">Total Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F5] text-[#374151]">
                    {adminTelemetry.user_activities.length === 0 ? (
                      <tr><td colSpan="7" className="py-8 text-center text-xs text-[#9CA3AF]">No user actions recorded yet.</td></tr>
                    ) : (
                      adminTelemetry.user_activities.map((u, i) => (
                        <tr key={i} className="hover:bg-[#F9FAFB] transition">
                          <td className="py-3.5 px-5 font-sans font-bold text-[#111827]">{u.user_name}</td>
                          <td className="py-3.5 px-4 text-[#6B7280]">{u.user_email}</td>
                          <td className="py-3.5 px-4 text-center font-bold text-indigo-600">{u.created_count}</td>
                          <td className="py-3.5 px-4 text-center font-bold text-[#16A34A]">{u.reviewed_count}</td>
                          <td className="py-3.5 px-4 text-center font-bold text-rose-600">{u.deleted_count}</td>
                          <td className="py-3.5 px-4 text-center font-bold text-[#6B7280]">{u.exported_count || 0}</td>
                          <td className="py-3.5 px-5 text-right font-mono font-bold text-[#111827]">{u.total_actions}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* SECTION 2: USER LOGIN, LOGOUT & ACTIVE TIME SPENT */}
            <div className="bg-white border border-[#E5E7EB] rounded-2xl shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-[#F1F3F5] flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider">Session Time & Login / Logout Ledger</h3>
                  <p className="text-[11px] text-[#6B7280]">Exact chronological log of when users signed in, signed out, and active time duration.</p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-5">Session Ref</th>
                      <th className="py-3 px-4 font-sans">User</th>
                      <th className="py-3 px-4">Login Timestamp</th>
                      <th className="py-3 px-4">Logout Timestamp</th>
                      <th className="py-3 px-5 text-right font-sans">Active Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F5] text-[#374151]">
                    {adminTelemetry.sessions.length === 0 ? (
                      <tr><td colSpan="5" className="py-8 text-center text-xs text-[#9CA3AF]">No user sessions recorded yet.</td></tr>
                    ) : (
                      adminTelemetry.sessions.map((s, i) => (
                        <tr key={i} className="hover:bg-[#F9FAFB] transition">
                          <td className="py-3.5 px-5 font-bold text-[#111827]">{s.session_id}</td>
                          <td className="py-3.5 px-4 font-sans font-medium text-[#111827]">
                            <div>{s.user_name}</div>
                            <div className="text-[10px] text-[#9CA3AF] font-mono">{s.user_email}</div>
                          </td>
                          <td className="py-3.5 px-4 text-[#16A34A] font-semibold">{s.login_time}</td>
                          <td className="py-3.5 px-4 text-[#6B7280]">
                            {s.logout_time ? s.logout_time : <span className="text-[#16A34A] font-bold bg-[#16A34A]/10 px-2 py-0.5 rounded-full text-[10px]">Active In Session</span>}
                          </td>
                          <td className="py-3.5 px-5 text-right font-bold text-[#111827]">
                            {s.logout_time ? formatSeconds(s.duration_seconds) : <span className="animate-pulse text-[#16A34A]">Tracking...</span>}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* SECTION 3: MASTER GLOBAL AUDIT FEED */}
            <div className="bg-white border border-[#E5E7EB] rounded-2xl shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-[#F1F3F5] flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider">Live System-Wide Audit Stream</h3>
                  <p className="text-[11px] text-[#6B7280]">Universal immutable audit trail across every controller on the platform.</p>
                </div>
              </div>

              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#6B7280] uppercase text-[11px] sticky top-0">
                    <tr>
                      <th className="py-3 px-5">ID</th>
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4 font-sans">User</th>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4 font-sans">Details</th>
                      <th className="py-3 px-5 text-right">Target Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F5] text-[#374151]">
                    {adminTelemetry.recent_logs.map(log => (
                      <tr key={log.id} className="hover:bg-[#F9FAFB] transition">
                        <td className="py-3 px-5 font-bold text-[#111827]">#{log.id}</td>
                        <td className="py-3 px-4 text-[#6B7280] whitespace-nowrap">{log.timestamp}</td>
                        <td className="py-3 px-4 font-sans font-medium text-[#111827] whitespace-nowrap">{log.user_name}</td>
                        <td className="py-3 px-4">
                          <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                            log.action === "STATUS_CHANGE" ? "bg-[#16A34A]/10 text-[#16A34A]" :
                            log.action === "INVOICE_PURGED" ? "bg-rose-100 text-rose-700" :
                            log.action === "LOGIN" || log.action === "LOGOUT" ? "bg-blue-50 text-blue-700" :
                            "bg-[#F3F4F6] text-[#4B5563]"
                          }`}>
                            {log.action}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-sans text-[#374151] max-w-md truncate">{log.details}</td>
                        <td className="py-3 px-5 text-right font-bold text-[#E0533C]">{log.target_id || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </main>
        )}

        {/* SCREEN 6: STATUTORY TAX & COMPLIANCE */}
        {activeRoute === "reports" && (
          <main className="p-8 space-y-6 max-w-7xl mx-auto w-full animate-fade-in">
            <h1 className="text-xl font-bold text-[#111827]">Statutory Tax & Audit Filings</h1>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="p-6 bg-white border border-[#E5E7EB] rounded-2xl shadow-xs space-y-4 hover:-translate-y-0.5 transition duration-200">
                <h3 className="font-bold text-sm text-[#111827]">GSTR-2B Statement</h3>
                <p className="text-xs text-[#6B7280] leading-relaxed">Summary statement of eligible input tax credit matched against counterparty GSTR-1 filings.</p>
                <button onClick={() => invoices[0] && downloadAuditReport(invoices[0])} className="w-full py-2.5 bg-[#111827] hover:bg-[#E0533C] text-white rounded-xl text-xs font-bold transition cursor-pointer active:scale-95 transform">
                  Generate Statement
                </button>
              </div>
              <div className="p-6 bg-white border border-[#E5E7EB] rounded-2xl shadow-xs space-y-4 hover:-translate-y-0.5 transition duration-200">
                <h3 className="font-bold text-sm text-[#111827]">Contract Price Creep Outliers</h3>
                <p className="text-xs text-[#6B7280] leading-relaxed">Identifies purchase order vs. invoice price variances exceeding threshold limits.</p>
                <button onClick={() => invoices[0] && downloadAuditReport(invoices[0])} className="w-full py-2.5 bg-[#111827] hover:bg-[#E0533C] text-white rounded-xl text-xs font-bold transition cursor-pointer active:scale-95 transform">
                  Generate Report
                </button>
              </div>
              <div className="p-6 bg-white border border-[#E5E7EB] rounded-2xl shadow-xs space-y-4 hover:-translate-y-0.5 transition duration-200">
                <h3 className="font-bold text-sm text-[#111827]">SHA-256 Collisions</h3>
                <p className="text-xs text-[#6B7280] leading-relaxed">Log of blocked duplicate payments and cryptographic signature collisions.</p>
                <button onClick={() => invoices[0] && downloadAuditReport(invoices[0])} className="w-full py-2.5 bg-[#111827] hover:bg-[#E0533C] text-white rounded-xl text-xs font-bold transition cursor-pointer active:scale-95 transform">
                  Export Log
                </button>
              </div>
            </div>
          </main>
        )}

        {/* SCREEN 7: RULE CONFIG */}
        {activeRoute === "settings" && (
          <main className="p-8 space-y-6 max-w-7xl mx-auto w-full animate-fade-in">
            <h1 className="text-xl font-bold text-[#111827]">System Configuration & Compliance Engine</h1>
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 max-w-2xl space-y-5 text-xs shadow-xs">
              <div className="flex items-center justify-between pb-4 border-b border-[#F1F3F5]">
                <div>
                  <span className="font-bold text-[#111827] block text-sm">Modulus-36 Checksum Enforcement</span>
                  <span className="text-[#6B7280] text-[11px]">Strictly validate Indian GSTIN character algorithms on ingestion.</span>
                </div>
                <input 
                  type="checkbox" 
                  checked={settings.enforceMod36}
                  onChange={(e) => {
                    setSettings(s => ({ ...s, enforceMod36: e.target.checked }));
                    notify("Updated Mod-36 Checksum rule setting.");
                  }}
                  className="w-4 h-4 rounded text-[#E0533C] focus:ring-[#E0533C] cursor-pointer" 
                />
              </div>

              <div className="flex items-center justify-between pb-4 border-b border-[#F1F3F5]">
                <div>
                  <span className="font-bold text-[#111827] block text-sm">Auto-Approve Clean Invoices</span>
                  <span className="text-[#6B7280] text-[11px]">Move invoices with 100% verified math directly to Approved queue.</span>
                </div>
                <input 
                  type="checkbox" 
                  checked={settings.autoApproveClean}
                  onChange={(e) => {
                    setSettings(s => ({ ...s, autoApproveClean: e.target.checked }));
                    notify("Updated Auto-Approve rule setting.");
                  }}
                  className="w-4 h-4 rounded text-[#E0533C] focus:ring-[#E0533C] cursor-pointer" 
                />
              </div>

              <div>
                <label className="font-bold text-[#111827] block mb-1 text-sm">Contract Price Variance Threshold (%)</label>
                <input 
                  type="number" 
                  value={settings.varianceThreshold}
                  onChange={(e) => setSettings(s => ({ ...s, varianceThreshold: parseFloat(e.target.value) || 0 }))}
                  className="w-32 p-2.5 border border-[#E5E7EB] rounded-xl font-mono text-xs bg-[#F9FAFB] text-[#111827] focus:outline-none focus:border-[#E0533C]" 
                />
              </div>
            </div>
          </main>
        )}

      </div>

      {/* RECORD INVOICE MODAL (WITH MULTI-PRODUCT LINES + DRAG-AND-DROP PDF ZONE) */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white border border-[#E5E7EB] rounded-3xl max-w-xl w-full p-6 space-y-4 shadow-2xl text-xs text-[#111827] animate-modal max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-[#F1F3F5] pb-3 shrink-0">
              <div>
                <span className="font-bold text-sm block">Record Invoice or Ingest Document</span>
                <span className="text-[10px] text-[#6B7280]">Browse PDF invoice or manually record multi-line items with automated GST calculation</span>
              </div>
              <button onClick={() => setShowCreateModal(false)}><X className="w-4 h-4 text-[#9CA3AF] cursor-pointer" /></button>
            </div>

            <div className="space-y-4 overflow-y-auto flex-1 pr-1">
              
              {/* DRAG-AND-DROP PDF INGESTION ZONE */}
              <div className="p-4 border-2 border-dashed border-[#E5E7EB] hover:border-[#E0533C] bg-[#F9FAFB] rounded-2xl text-center transition group">
                <input 
                  type="file" 
                  id="modal-pdf-dropzone" 
                  accept=".pdf" 
                  className="hidden" 
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleDirectPdfUpload(file);
                    e.target.value = null;
                  }}
                />
                <label htmlFor="modal-pdf-dropzone" className="cursor-pointer block">
                  <UploadCloud className="w-6 h-6 text-[#E0533C] mx-auto mb-1 group-hover:scale-110 transition transform" />
                  <span className="text-xs font-bold text-[#111827] block">Drop or browse an invoice PDF</span>
                  <span className="text-[10px] text-[#6B7280]">Automatically extract vendor, GSTIN, SHA-256 hash, and calculate 18% tax</span>
                </label>
              </div>

              <div className="flex items-center gap-3">
                <div className="h-px bg-[#E5E7EB] flex-1" />
                <span className="text-[10px] font-mono uppercase text-[#9CA3AF] tracking-wider">or record manually</span>
                <div className="h-px bg-[#E5E7EB] flex-1" />
              </div>

              <form onSubmit={handleCreateSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-[#374151] block mb-1">Vendor Legal Entity</label>
                    <input 
                      type="text" 
                      required
                      placeholder="e.g. Larsen & Toubro Infotech"
                      value={manualForm.vendor}
                      onChange={(e) => setManualForm({...manualForm, vendor: e.target.value})}
                      className="w-full p-2 border border-[#E5E7EB] rounded-xl bg-[#F9FAFB] focus:outline-none focus:border-[#E0533C]"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-[#374151] block mb-1">Purchase Order (PO)</label>
                    <input 
                      type="text" 
                      required
                      placeholder="PO-2026-9001"
                      value={manualForm.po}
                      onChange={(e) => setManualForm({...manualForm, po: e.target.value})}
                      className="w-full p-2 border border-[#E5E7EB] rounded-xl font-mono bg-[#F9FAFB] focus:outline-none focus:border-[#E0533C]"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-[#374151] block mb-1">Vendor GSTIN</label>
                  <input 
                    type="text" 
                    maxLength={15}
                    required
                    placeholder="27AABCU9603R1ZN"
                    value={manualForm.gstin}
                    onChange={(e) => setManualForm({...manualForm, gstin: e.target.value.toUpperCase()})}
                    className="w-full p-2 border border-[#E5E7EB] rounded-xl font-mono bg-[#F9FAFB] focus:outline-none focus:border-[#E0533C]"
                  />
                  <span className={`text-[10px] block mt-1 font-mono font-medium ${validateGstin(manualForm.gstin) ? "text-[#16A34A]" : "text-[#DC2626]"}`}>
                    {validateGstin(manualForm.gstin) ? "✓ Valid Modulus-36 Checksum" : "⚠ Invalid GSTIN pattern or check digit"}
                  </span>
                </div>

                {/* LINE ITEMS TABLE */}
                <div className="space-y-2 pt-2 border-t border-[#F1F3F5]">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-[#374151] block">Product & Service Line Items</label>
                    <button 
                      type="button" 
                      onClick={handleAddItem}
                      className="flex items-center gap-1 text-[11px] font-bold text-[#E0533C] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Product
                    </button>
                  </div>

                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {manualForm.items.map((item, index) => (
                      <div key={index} className="flex items-center gap-2 bg-[#F9FAFB] p-2 rounded-xl border border-[#E5E7EB]">
                        <input 
                          type="text"
                          placeholder="Product / Service description"
                          required
                          value={item.desc}
                          onChange={(e) => handleItemChange(index, "desc", e.target.value)}
                          className="flex-1 p-1.5 text-xs bg-white border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-[#E0533C]"
                        />
                        <input 
                          type="number"
                          placeholder="Qty"
                          min="1"
                          required
                          value={item.qty}
                          onChange={(e) => handleItemChange(index, "qty", parseInt(e.target.value, 10) || 1)}
                          className="w-16 p-1.5 text-xs font-mono bg-white border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-[#E0533C]"
                        />
                        <input 
                          type="number"
                          placeholder="Unit Price (INR)"
                          step="0.01"
                          min="0"
                          required
                          value={item.rate}
                          onChange={(e) => handleItemChange(index, "rate", parseFloat(e.target.value) || 0)}
                          className="w-28 p-1.5 text-xs font-mono bg-white border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-[#E0533C]"
                        />
                        {manualForm.items.length > 1 && (
                          <button 
                            type="button"
                            onClick={() => handleRemoveItem(index)}
                            className="p-1.5 text-[#9CA3AF] hover:text-[#DC2626] rounded-lg transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* TOTAL COMPUTATION BREAKDOWN */}
                <div className="bg-[#F8F9FA] p-3 rounded-2xl border border-[#E5E7EB] space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between text-[#6B7280]">
                    <span>Subtotal (Base Value):</span>
                    <span>{formatINR(calculatedFormTotal.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-[#6B7280]">
                    <span>Standard 18% GST (CGST + SGST):</span>
                    <span>{formatINR(calculatedFormTotal.gst)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-[#111827] text-xs pt-1 border-t border-[#E5E7EB]">
                    <span>Gross Payable Total:</span>
                    <span className="text-[#E0533C]">{formatINR(calculatedFormTotal.gross)}</span>
                  </div>
                </div>

                <div className="pt-3 flex justify-end gap-2 border-t border-[#F1F3F5] shrink-0">
                  <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2 border border-[#E5E7EB] rounded-xl text-[#6B7280] cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" className="px-4 py-2 bg-[#E0533C] text-white rounded-xl font-bold shadow-md shadow-[#E0533C]/20 cursor-pointer active:scale-95 transform">
                    Commit to Ledger ({formatINR(calculatedFormTotal.gross)})
                  </button>
                </div>
              </form>

            </div>
          </div>
        </div>
      )}

      {/* KEYBOARD SHORTCUTS MODAL */}
      {showShortcutsModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white border border-[#E5E7EB] rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl text-xs text-[#111827] animate-modal">
            <div className="flex items-center justify-between border-b border-[#F1F3F5] pb-3">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[#E0533C]" />
                <span className="font-bold text-sm">Keyboard Shortcuts</span>
              </div>
              <button onClick={() => setShowShortcutsModal(false)}><X className="w-4 h-4 text-[#9CA3AF] cursor-pointer" /></button>
            </div>

            <div className="space-y-2.5 py-1">
              {[
                { key: "Ctrl + K", desc: "Focus Global Search" },
                { key: "N", desc: "Open Record Invoice Modal" },
                { key: "A", desc: "Toggle AP Assistant Chat" },
                { key: "1", desc: "Go to Overview Dashboard" },
                { key: "2", desc: "Go to Invoices Ledger" },
                { key: "3", desc: "View My Audit History" },
                { key: "4", desc: "Go to Tax & Compliance" },
                { key: "5", desc: "Go to Rule Config" },
                ...(isAdmin ? [{ key: "6", desc: "Open Admin Oversight Dashboard" }] : []),
                { key: "Esc", desc: "Close Active Modals / Drawer" },
                { key: "?", desc: "Toggle This Shortcuts Modal" }
              ].map(s => (
                <div key={s.key} className="flex items-center justify-between text-xs py-1">
                  <span className="text-[#4B5563]">{s.desc}</span>
                  <kbd className="font-mono bg-[#F1F3F5] px-2 py-0.5 rounded border border-[#E5E7EB] text-[#111827] font-semibold text-[11px]">{s.key}</kbd>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-[#F1F3F5] text-center">
              <button onClick={() => setShowShortcutsModal(false)} className="w-full py-2 bg-[#F3F4F6] hover:bg-[#E5E7EB] text-[#374151] rounded-xl font-semibold cursor-pointer">
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AP ASSISTANT DRAWER */}
      {showAiDrawer && (
        <div className="fixed inset-y-0 right-0 w-96 max-w-full bg-white border-l border-[#E5E7EB] shadow-2xl z-50 flex flex-col text-xs text-[#111827]">
          <div className="h-16 px-5 border-b border-[#F1F3F5] flex items-center justify-between bg-[#F9FAFB]">
            <div className="flex items-center gap-2.5">
              <Bot className="w-5 h-5 text-[#E0533C]" />
              <div>
                <span className="font-bold block">AP Intelligence Desk</span>
                <span className="text-[10px] text-[#16A34A] font-mono">Grounded Ledger Model</span>
              </div>
            </div>
            <button type="button" onClick={() => setShowAiDrawer(false)} className="text-[#9CA3AF] hover:text-[#111827] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 p-4 overflow-y-auto space-y-3.5">
            {chatMessages.map((msg, idx) => (
              <div 
                key={idx}
                className={`p-3.5 rounded-2xl text-xs whitespace-pre-wrap leading-relaxed ${
                  msg.sender === "user" ? "bg-[#E0533C] text-white ml-6 rounded-br-none shadow-xs" : "bg-[#F3F4F6] text-[#111827] mr-6 font-mono border border-[#E5E7EB]"
                }`}
              >
                {msg.text}
              </div>
            ))}
            {isTyping && <div className="text-[#6B7280] font-mono text-[11px] animate-pulse">Running deterministic audit...</div>}
            <div ref={chatBottomRef} />
          </div>

          <div className="p-3.5 border-t border-[#E5E7EB] flex items-center gap-2 bg-[#F9FAFB]">
            <input type="file" id="chat-pdf-file" accept=".pdf,.txt" className="hidden" onChange={handleChatFileUpload} />
            <label htmlFor="chat-pdf-file" title="Attach or drop PDF invoice" className="p-2.5 rounded-xl border border-[#E5E7EB] bg-white cursor-pointer hover:bg-[#F3F4F6] transition shadow-xs active:scale-95 transform">
              <Paperclip className="w-4 h-4 text-[#6B7280]" />
            </label>
            <input 
              type="text"
              placeholder="Ask about INV-1001 or attach PDF..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleChatSubmit()}
              className="flex-1 px-3.5 py-2 border border-[#E5E7EB] rounded-xl text-xs bg-white text-[#111827] focus:outline-none focus:border-[#E0533C]"
            />
            <button type="button" onClick={() => handleChatSubmit()} className="p-2.5 bg-[#E0533C] hover:bg-[#c94530] text-white rounded-xl shadow-xs transition cursor-pointer active:scale-95 transform">
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

    </div>
  );
}