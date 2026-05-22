import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import "./Dashboard.css";

const API_URL = "http://localhost:5000/api";

const CATEGORY_OPTIONS = [
  { value: "all",              label: "All",     icon: "🌐" },
  { value: "Cyber Attack",     label: "Cyber",   icon: "🔒" },
  { value: "Defense Event",    label: "Defense", icon: "⚔️" },
  { value: "Natural Disaster", label: "Disaster",icon: "🌊" },
  { value: "Public Safety",    label: "Safety",  icon: "🚔" },
  { value: "Infrastructure",   label: "Infra",   icon: "⚡" },
  { value: "Terrorism",        label: "Terror",  icon: "🚨" },
  { value: "Other",            label: "Other",   icon: "📌" },
];

const SEVERITY_OPTIONS = [
  { value: "all",      label: "All Severities" },
  { value: "Critical", label: "Critical" },
  { value: "High",     label: "High" },
  { value: "Medium",   label: "Medium" },
  { value: "Low",      label: "Low" },
];

const SEVERITY_META = {
  Critical: { color: "#ff3b5c", glow: "rgba(255,59,92,0.45)" },
  High:     { color: "#ff8c42", glow: "rgba(255,140,66,0.45)" },
  Medium:   { color: "#ffd166", glow: "rgba(255,209,102,0.45)" },
  Low:      { color: "#06d6a0", glow: "rgba(6,214,160,0.45)" },
};

// ─── sanitizeText ─────────────────────────────────────────────────────────────
// Cleans any text before it is rendered in the UI.
// Key fix: strip NewsAPI "[+N chars]" truncation markers AND boilerplate
// footers BEFORE any other processing so "chars" is never left orphaned.
function sanitizeText(text) {
  if (!text) return "";
  let t = String(text);

  // 1. NewsAPI truncation markers — must be first
  t = t.replace(/\s*\[\+\d+\s*chars?\]/gi, "");
  t = t.replace(/\s*\[\d+\+?\s*chars?\]/gi, "");

  // 2. Boilerplate site footers
  t = t.replace(/Visit\s+CNN\.com\/[^\s.]*[^.]*\./gi, "");
  t = t.replace(/Follow\s+us\s+on\s+Twitter\s+@\w+[^.]*\./gi, "");
  t = t.replace(/Visit\s+the\s+CNN\s+[^.]+gallery[^.]*\./gi, "");
  t = t.replace(/iReporter\s+photos[^.]*\./gi, "");
  t = t.replace(/Sign\s+up\s+for\s+our\s+newsletter[^.]*\./gi, "");

  // 3. Remove ANY run of 2+ dots anywhere (mid-sentence or end)
  //    Fixes "agentic S...." and "platform...." artefacts from HF model
  t = t.replace(/\.{2,}/g, "");

  // 4. Remove dangling single uppercase letter at end of string (HF truncation)
  t = t.replace(/\s+[A-Z]\s*$/, "");

  // 5. Trim to last complete sentence
  const lastPunct = Math.max(t.lastIndexOf("."), t.lastIndexOf("!"), t.lastIndexOf("?"));
  if (lastPunct > t.length * 0.4) t = t.substring(0, lastPunct + 1);

  // 6. Unicode normalisation + control chars
  t = t
    .normalize("NFKC")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")
    .replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  return t;
}

// ─── Build full-page report HTML ─────────────────────────────────────────────
function buildReportHTML(report, incidents) {
  const now    = new Date(report.generatedAt);
  const dateStr = now.toLocaleString("en-US", { dateStyle: "full", timeStyle: "short" });

  const threatColors = {
    HIGH:     "#ff3b5c",
    ELEVATED: "#ff8c42",
    MODERATE: "#ffd166",
    LOW:      "#06d6a0",
  };
  const tc = threatColors[report.threatLevel] || "#94a3b8";

  const catIcons = {
    "Cyber Attack":    "🔒",
    "Defense Event":   "⚔️",
    "Natural Disaster":"🌊",
    "Public Safety":   "🚔",
    Infrastructure:    "⚡",
    Terrorism:         "🚨",
    Other:             "📌",
  };

  const severityRows = ["Critical", "High", "Medium", "Low"]
    .map((k) => {
      const count = report.severityBreakdown[k] || 0;
      const pct   = report.totalIncidents > 0 ? Math.round((count / report.totalIncidents) * 100) : 0;
      const cols  = { Critical: "#ff3b5c", High: "#ff8c42", Medium: "#ffd166", Low: "#06d6a0" };
      return `<tr>
      <td style="padding:13px 18px;font-weight:700;color:${cols[k]};font-size:15px">${k}</td>
      <td style="padding:13px 18px;text-align:center;font-weight:900;font-size:24px;color:${cols[k]}">${count}</td>
      <td style="padding:13px 18px;width:45%">
        <div style="background:#1e293b;border-radius:6px;height:12px;overflow:hidden">
          <div style="height:100%;width:${pct}%;background:${cols[k]};border-radius:6px"></div>
        </div>
      </td>
      <td style="padding:13px 18px;color:#94a3b8;text-align:right;font-size:15px;font-weight:700">${pct}%</td>
    </tr>`;
    })
    .join("");

  const catRows = Object.entries(report.categoryBreakdown || {})
    .sort((a, b) => b[1] - a[1])
    .map(([cat, count]) => {
      const pct = report.totalIncidents > 0 ? Math.round((count / report.totalIncidents) * 100) : 0;
      return `<tr>
      <td style="padding:13px 18px;font-size:15px">${catIcons[cat] || "📌"} ${cat}</td>
      <td style="padding:13px 18px;text-align:center;font-weight:800;font-size:17px">${count}</td>
      <td style="padding:13px 18px;width:45%">
        <div style="background:#1e293b;border-radius:6px;height:10px;overflow:hidden">
          <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#0ea5e9,#6366f1);border-radius:6px"></div>
        </div>
      </td>
      <td style="padding:13px 18px;color:#94a3b8;text-align:right;font-size:15px;font-weight:700">${pct}%</td>
    </tr>`;
    })
    .join("");

  const incidentCards = incidents
    .map((inc) => {
      const sev     = inc.analysis?.severity || "Unknown";
      const sc      = (SEVERITY_META[sev] || {}).color || "#94a3b8";
      const summary  = sanitizeText(inc.analysis?.summary || inc.description || "");
      const entities = sanitizeText((inc.analysis?.entities || []).join(", "));
      return `<div style="background:#1e293b;border:1px solid #334155;border-left:5px solid ${sc};border-radius:12px;padding:28px;margin-bottom:22px;page-break-inside:avoid">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px;gap:14px">
        <h3 style="margin:0;font-size:18px;color:#f1f5f9;line-height:1.5;flex:1">${inc.title}</h3>
        <span style="background:${sc};color:#000;padding:6px 16px;border-radius:20px;font-size:13px;font-weight:900;white-space:nowrap;letter-spacing:0.08em">${sev.toUpperCase()}</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:18px">
        <span style="background:#0f172a;border:1px solid #334155;padding:5px 13px;border-radius:6px;font-size:13px;color:#94a3b8">📁 ${inc.analysis?.category || "N/A"}</span>
        <span style="background:#0f172a;border:1px solid #334155;padding:5px 13px;border-radius:6px;font-size:13px;color:#94a3b8">📍 ${inc.analysis?.location || "Unknown"}</span>
        <span style="background:#0f172a;border:1px solid #334155;padding:5px 13px;border-radius:6px;font-size:13px;color:#94a3b8">📰 ${inc.source}</span>
        <span style="background:#0f172a;border:1px solid #334155;padding:5px 13px;border-radius:6px;font-size:13px;color:#94a3b8">📅 ${new Date(inc.publishedAt).toLocaleDateString()}</span>
      </div>
      <div style="background:#0f172a;border-radius:8px;padding:18px;margin-bottom:16px">
        <div style="font-size:11px;font-weight:800;letter-spacing:0.18em;text-transform:uppercase;color:#0ea5e9;margin-bottom:10px;font-family:'JetBrains Mono',monospace">AI SUMMARY</div>
        <p style="margin:0;color:#94a3b8;font-size:15px;line-height:1.9">${summary}</p>
      </div>
      ${entities ? `<p style="margin:0 0 14px 0;font-size:14px;color:#64748b"><strong style="color:#475569">Key Entities: </strong>${entities}</p>` : ""}
      ${inc.analysis?.impact ? `<div style="background:rgba(245,158,11,0.08);border-left:4px solid #f59e0b;padding:13px 18px;border-radius:8px"><p style="margin:0;font-size:15px;color:#fbbf24;line-height:1.7">⚡ ${inc.analysis.impact}</p></div>` : ""}
    </div>`;
    })
    .join("");

  const summaryClean = sanitizeText(report.executiveSummary || "")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => `<p style="margin:0 0 11px 0;color:#94a3b8;font-size:15px;line-height:1.9">${l}</p>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>OSINT Intelligence Report — ${dateStr}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Sora:wght@400;500;600;700;800;900&display=swap');
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:'Sora',sans-serif;background:#0a0f1e;color:#f1f5f9;padding:52px;max-width:1080px;margin:0 auto;font-size:16px;line-height:1.7}
  table{width:100%;border-collapse:collapse;background:#1e293b;border-radius:12px;overflow:hidden}
  th{background:#0f172a;padding:14px 18px;text-align:left;font-size:13px;text-transform:uppercase;letter-spacing:0.1em;color:#64748b;font-family:'JetBrains Mono',monospace}
  tr:not(:last-child) td{border-bottom:1px solid #0f172a}
  h2{font-size:22px;font-weight:800;margin-bottom:20px;padding-bottom:14px;border-bottom:1px solid #334155}
  @media print{body{background:#0a0f1e!important;-webkit-print-color-adjust:exact;print-color-adjust:exact;padding:28px}}
</style>
</head>
<body>
<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:48px;padding-bottom:32px;border-bottom:2px solid #1e293b">
  <div>
    <div style="font-family:'JetBrains Mono',monospace;font-size:12px;color:#0ea5e9;letter-spacing:0.22em;text-transform:uppercase;margin-bottom:12px">🛡️ CLASSIFIED // OSINT INTELLIGENCE REPORT</div>
    <h1 style="font-size:46px;font-weight:900;color:#f1f5f9;line-height:1.1;margin-bottom:10px">Intelligence Report</h1>
    <p style="color:#64748b;font-size:15px;font-family:'JetBrains Mono',monospace">${dateStr}</p>
  </div>
  <div style="background:${tc}20;border:2px solid ${tc};border-radius:14px;padding:22px 30px;text-align:center">
    <div style="font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:0.14em;margin-bottom:8px;font-family:'JetBrains Mono',monospace">Threat Level</div>
    <div style="font-size:34px;font-weight:900;color:${tc};letter-spacing:0.04em">${report.threatLevel}</div>
  </div>
</div>

<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:18px;margin-bottom:44px">
  ${["Total Incidents","Critical","High","Regions"]
    .map((label, i) => {
      const vals = [report.totalIncidents, report.severityBreakdown.Critical, report.severityBreakdown.High, (report.locationBreakdown||[]).length];
      const cols = ["#0ea5e9","#ff3b5c","#ff8c42","#6366f1"];
      return `<div style="background:#1e293b;border:1px solid #334155;border-top:4px solid ${cols[i]};border-radius:12px;padding:24px;text-align:center">
      <div style="font-size:42px;font-weight:900;color:${cols[i]};line-height:1">${vals[i]}</div>
      <div style="font-size:13px;color:#64748b;margin-top:8px;text-transform:uppercase;letter-spacing:0.08em;font-family:'JetBrains Mono',monospace">${label}</div>
    </div>`;
    }).join("")}
</div>

<div style="background:#1e293b;border:1px solid #334155;border-radius:14px;padding:34px;margin-bottom:40px">
  <h2>📄 Executive Summary</h2>
  <div style="background:#0f172a;border-radius:10px;padding:26px">${summaryClean}</div>
</div>

<div style="margin-bottom:40px">
  <h2>🚨 Severity Breakdown</h2>
  <table><thead><tr><th>Level</th><th style="text-align:center">Count</th><th>Distribution</th><th style="text-align:right">Share</th></tr></thead>
  <tbody>${severityRows}</tbody></table>
</div>

${catRows ? `<div style="margin-bottom:40px"><h2>📁 Threat Categories</h2>
  <table><thead><tr><th>Category</th><th style="text-align:center">Count</th><th>Distribution</th><th style="text-align:right">Share</th></tr></thead>
  <tbody>${catRows}</tbody></table></div>` : ""}

${(report.locationBreakdown||[]).length > 0 ? `<div style="margin-bottom:44px"><h2>🌍 Affected Regions</h2>
  <div style="display:flex;flex-wrap:wrap;gap:12px">
    ${(report.locationBreakdown||[]).map((loc) => `<span style="background:#1e293b;border:1px solid #334155;padding:10px 18px;border-radius:8px;font-size:15px;color:#94a3b8">📍 ${loc}</span>`).join("")}
  </div></div>` : ""}

<div style="margin-bottom:52px">
  <h2>🔍 Incident Details (${incidents.length})</h2>
  ${incidentCards}
</div>

<div style="text-align:center;padding-top:28px;border-top:1px solid #1e293b;color:#334155;font-size:13px;font-family:'JetBrains Mono',monospace;letter-spacing:0.12em">
  GENERATED BY OSINTHUB &nbsp;·&nbsp; ${dateStr} &nbsp;·&nbsp; CONFIDENTIAL
</div>
</body>
</html>`;
}

function downloadHTML(report, incidents) {
  const blob = new Blob([buildReportHTML(report, incidents)], { type: "text/html;charset=utf-8" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = `OSINT_Report_${new Date().toISOString().slice(0, 10)}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadPDF(report, incidents) {
  const html      = buildReportHTML(report, incidents);
  const printable = html.replace("</body>", `<script>window.onload=function(){window.print()}<\/script></body>`);
  const blob      = new Blob([printable], { type: "text/html;charset=utf-8" });
  const url       = URL.createObjectURL(blob);
  window.open(url, "_blank");
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function formatExecutiveSummary(summary) {
  const lines = (summary || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const blocks      = [];
  let   currentList = null;

  lines.forEach((line) => {
    const bulletMatch = line.match(/^(•|-|\*|\d+\.)\s*(.*)$/);
    if (bulletMatch) {
      if (!currentList) {
        currentList = [];
        blocks.push({ type: "list", items: currentList });
      }
      currentList.push(bulletMatch[2]);
      return;
    }
    currentList = null;
    if (/^[A-Z0-9\s]+:$/.test(line)) {
      blocks.push({ type: "heading", text: line.replace(/:$/, "") });
    } else {
      blocks.push({ type: "paragraph", text: line });
    }
  });

  return blocks;
}

// ─── Download dropdown ────────────────────────────────────────────────────────
function DownloadMenu({ report, incidents }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  if (!report) return null;

  return (
    <div className="dl-menu-wrap" ref={ref}>
      <button className="download-btn" onClick={() => setOpen((o) => !o)}>
        <span>⬇</span>
        <span>Export Report</span>
        <span className="dl-caret">{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div className="dl-dropdown">
          <button className="dl-option" onClick={() => { downloadHTML(report, incidents); setOpen(false); }}>
            <span className="dl-opt-icon">🌐</span>
            <div className="dl-opt-text">
              <strong>HTML File</strong>
              <span>Opens in any browser · fully styled dark theme</span>
            </div>
          </button>
          <div className="dl-divider" />
          <button className="dl-option" onClick={() => { downloadPDF(report, incidents); setOpen(false); }}>
            <span className="dl-opt-icon">📄</span>
            <div className="dl-opt-text">
              <strong>PDF via Print</strong>
              <span>Print dialog opens → Save as PDF</span>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}

function GlitchText({ text }) {
  return <span className="glitch" data-text={text}>{text}</span>;
}

function ThreatPulse({ level }) {
  const meta = {
    HIGH:     { color: "#ff3b5c", label: "CRITICAL THREAT",  rings: 3 },
    ELEVATED: { color: "#ff8c42", label: "ELEVATED THREAT",  rings: 2 },
    MODERATE: { color: "#ffd166", label: "MODERATE THREAT",  rings: 2 },
    LOW:      { color: "#06d6a0", label: "LOW THREAT",       rings: 1 },
  }[level] || { color: "#64748b", label: "ASSESSING", rings: 1 };

  return (
    <div className="threat-pulse-wrap">
      <div className="threat-pulse-rings" style={{ "--tc": meta.color }}>
        {[...Array(meta.rings)].map((_, i) => (
          <div key={i} className="threat-ring" style={{ animationDelay: `${i * 0.4}s` }} />
        ))}
        <div className="threat-core" style={{ background: meta.color }}>
          <span>{level?.[0] || "?"}</span>
        </div>
      </div>
      <div className="threat-pulse-label" style={{ color: meta.color }}>{meta.label}</div>
    </div>
  );
}

function ThreatMatrix({ incidents }) {
  const cats = ["Cyber Attack","Defense Event","Natural Disaster","Public Safety","Infrastructure","Terrorism","Other"];
  const sevs = ["Critical","High","Medium","Low"];
  const catIcons = {
    "Cyber Attack":"🔒","Defense Event":"⚔️","Natural Disaster":"🌊",
    "Public Safety":"🚔",Infrastructure:"⚡",Terrorism:"🚨",Other:"📌",
  };

  const matrix = {};
  cats.forEach((c) => { matrix[c] = {}; sevs.forEach((s) => { matrix[c][s] = 0; }); });
  incidents.forEach((inc) => {
    const c = inc.analysis?.category || "Other";
    const s = inc.analysis?.severity || "Low";
    if (matrix[c]?.[s] !== undefined) matrix[c][s]++;
  });

  const filledCats = cats.filter((c) => sevs.some((s) => matrix[c][s] > 0));
  if (!filledCats.length) return null;
  const maxVal = Math.max(...filledCats.flatMap((c) => sevs.map((s) => matrix[c][s])), 1);

  const cellBg = (val, sev) => {
    if (!val) return "rgba(255,255,255,0.03)";
    const base  = (SEVERITY_META[sev] || {}).color || "#64748b";
    const alpha = Math.round((0.15 + (val / maxVal) * 0.65) * 255).toString(16).padStart(2, "0");
    return base + alpha;
  };

  return (
    <div className="threat-matrix stats-section">
      <h3 className="stats-section-title"><span>🔥</span> Threat Matrix</h3>
      <div className="matrix-scroll">
        <table className="matrix-table">
          <thead>
            <tr>
              <th className="matrix-corner">Category</th>
              {sevs.map((s) => (
                <th key={s} className="matrix-sev-header" style={{ color: (SEVERITY_META[s]||{}).color }}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filledCats.map((cat) => (
              <tr key={cat}>
                <td className="matrix-cat-label"><span>{catIcons[cat]}</span> {cat}</td>
                {sevs.map((sev) => (
                  <td key={sev} className="matrix-cell" style={{ background: cellBg(matrix[cat][sev], sev) }}>
                    {matrix[cat][sev] > 0 ? (
                      <span className="matrix-val" style={{ color: (SEVERITY_META[sev]||{}).color }}>{matrix[cat][sev]}</span>
                    ) : (
                      <span className="matrix-empty">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ScanlineOverlay() {
  return <div className="scanline-overlay" aria-hidden />;
}

// ─── MAIN DASHBOARD ───────────────────────────────────────────────────────────
function Dashboard() {
  const [incidents,        setIncidents]        = useState([]);
  const [report,           setReport]           = useState(null);
  const [loading,          setLoading]          = useState(false);
  const [error,            setError]            = useState(null);
  const [activeTab,        setActiveTab]        = useState("overview");
  const [expandedIncident, setExpandedIncident] = useState(null);
  const [searchPrompt,     setSearchPrompt]     = useState("");
  const searchPromptRef = useRef("");
  const [activeCategory,   setActiveCategory]   = useState("all");
  const [activeSeverity,   setActiveSeverity]   = useState("all");
  const [searchText,       setSearchText]       = useState("");
  const [nowStr,           setNowStr]           = useState(
    new Date().toLocaleTimeString("en-US", { hour12: false })
  );
  const [theme, setTheme] = useState("dark");

  useEffect(() => {
    const saved = window.localStorage.getItem("osint-theme");
    if (saved) setTheme(saved);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("osint-theme", theme);
  }, [theme]);

  useEffect(() => {
    const t = setInterval(
      () => setNowStr(new Date().toLocaleTimeString("en-US", { hour12: false })),
      1000
    );
    return () => clearInterval(t);
  }, []);

  const startAnalysis = async () => {
    setLoading(true);
    setError(null);
    const prompt = searchPromptRef.current.trim();
    try {
      await axios.post(`${API_URL}/incidents/collect`, { customPrompt: prompt || null });
      await new Promise((r) => setTimeout(r, 1000));
      await fetchIncidents();
      await fetchReport();
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchIncidents = async () => {
    try {
      const r = await axios.get(`${API_URL}/incidents`);
      setIncidents(r.data.incidents);
    } catch {}
  };

  const fetchReport = async () => {
    try {
      const r = await axios.get(`${API_URL}/incidents/report`);
      setReport(r.data.report);
    } catch {}
  };

  useEffect(() => {
    fetchIncidents();
    fetchReport();
  }, []);

  const filteredIncidents = incidents.filter((inc) => {
    const catOk  = activeCategory === "all" || inc.analysis?.category === activeCategory;
    const sevOk  = activeSeverity === "all" || inc.analysis?.severity === activeSeverity;
    const txt    = searchText.trim().toLowerCase();
    const textOk = !txt ||
      inc.title.toLowerCase().includes(txt) ||
      (inc.analysis?.summary || inc.description || "").toLowerCase().includes(txt);
    return catOk && sevOk && textOk;
  });

  const categoryBreakdown = incidents.reduce((acc, inc) => {
    const c = inc.analysis?.category || "Other";
    acc[c] = (acc[c] || 0) + 1;
    return acc;
  }, {});

  const locationBreakdown = [
    ...new Set(incidents.map((i) => i.analysis?.location).filter(Boolean)),
  ];

  const hasActiveFilters =
    activeCategory !== "all" || activeSeverity !== "all" || searchText.trim() !== "";

  const getCatIcon = (c) =>
    ({ "Cyber Attack":"🔒","Defense Event":"⚔️","Natural Disaster":"🌊",
       "Public Safety":"🚔",Infrastructure:"⚡",Terrorism:"🚨",Other:"📌" })[c] || "📌";

  return (
    <div className="app">
      <ScanlineOverlay />

      {/* ── SIDEBAR ── */}
      <aside className="sidebar">
        <div className="logo">
          <div className="logo-icon">🛡️</div>
          <div className="logo-text">
            <h2><GlitchText text="OSINT" /><span>Hub</span></h2>
            <div className="logo-sub">Intelligence Platform</div>
          </div>
        </div>

        <div className="sidebar-clock">
          <div className="clock-label">SYSTEM TIME</div>
          <div className="clock-value">{nowStr}</div>
        </div>

        <nav className="nav">
          {[
            { id: "overview",    icon: "📊", label: "Overview" },
            { id: "incidents",   icon: "🔍", label: "Incidents", badge: incidents.length },
            { id: "statistics",  icon: "📈", label: "Statistics" },
          ].map(({ id, icon, label, badge }) => (
            <button
              key={id}
              className={`nav-item ${activeTab === id ? "active" : ""}`}
              onClick={() => setActiveTab(id)}
            >
              <span className="nav-icon">{icon}</span>
              <span className="nav-label">{label}</span>
              {badge > 0 && <span className="badge">{badge}</span>}
              <span className="nav-active-bar" />
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="status-row">
            <span className="status-dot" />
            <span>OPERATIONAL</span>
          </div>
          <div className="sidebar-meta">
            <span>{incidents.length} incidents</span>
            <span className="sep">·</span>
            <span>{report ? "Report ready" : "No report"}</span>
          </div>
        </div>
      </aside>

      {/* ── MAIN ── */}
      <main className="main-content">
        {/* Header */}
        <header className="top-header">
          <div className="header-left">
            <div className="header-eyebrow">
              <span className="eyebrow-dot" />
              LIVE MONITORING ACTIVE
            </div>
            <h1>Intelligence Dashboard</h1>
            <p>Real-time OSINT threat analysis &amp; classification</p>
          </div>
          <div className="header-right">
            <button
              className="theme-toggle-btn"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              title="Toggle light / dark mode"
            >
              {theme === "dark" ? "☀️ Light" : "🌙 Dark"}
            </button>
            <DownloadMenu report={report} incidents={incidents} />
            <button onClick={startAnalysis} disabled={loading} className="analyze-btn">
              {loading ? (
                <><span className="loader" /><span>Analyzing...</span></>
              ) : (
                <><span>▶</span><span>Run Analysis</span></>
              )}
            </button>
          </div>
        </header>

        {/* Prompt Bar */}
        <div className="prompt-bar">
          <div className="prompt-bar-inner">
            <div className="prompt-icon">⌕</div>
            <div className="prompt-input-wrap">
              <label className="prompt-label">Intelligence Query</label>
              <input
                type="text"
                className="prompt-input"
                placeholder='e.g. "ransomware attacks on hospitals" or "military conflict Asia"'
                value={searchPrompt}
                onChange={(e) => {
                  setSearchPrompt(e.target.value);
                  searchPromptRef.current = e.target.value;
                }}
                onKeyDown={(e) => e.key === "Enter" && !loading && startAnalysis()}
              />
            </div>
            <button className="prompt-run-btn" onClick={startAnalysis} disabled={loading}>
              {loading ? "···" : "EXECUTE"}
            </button>
          </div>
        </div>

        {/* Loading */}
        {loading && (
          <div className="loading-banner">
            <div className="loading-radar">
              <div className="radar-ring r1" /><div className="radar-ring r2" /><div className="radar-ring r3" />
              <div className="radar-sweep" /><div className="radar-dot" />
            </div>
            <div className="loading-text">
              <h3>PROCESSING INTELLIGENCE FEED</h3>
              <p>{searchPrompt.trim() ? `Targeting: "${searchPrompt}"` : "Scanning global security sources…"}</p>
              <div className="loading-dots"><span /><span /><span /></div>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="alert alert-error">
            <span className="alert-icon">⚠</span>
            <div className="alert-content">
              <strong>ANALYSIS FAILED</strong>
              <p>{error}</p>
            </div>
            <button className="alert-close" onClick={() => setError(null)}>✕</button>
          </div>
        )}

        {/* ── OVERVIEW TAB ── */}
        {activeTab === "overview" && (
          <div className="content-area">
            {report ? (
              <>
                <div className="overview-top-row">
                  <ThreatPulse level={report.threatLevel} />
                  <div className="stats-grid">
                    {[
                      { label: "Total Incidents",  value: report.totalIncidents,               accent: "#0ea5e9", icon: "📋" },
                      { label: "Critical Alerts",  value: report.severityBreakdown.Critical,   accent: "#ff3b5c", icon: "🔴" },
                      { label: "High Priority",    value: report.severityBreakdown.High,        accent: "#ff8c42", icon: "🟠" },
                      { label: "Regions Affected", value: (report.locationBreakdown||[]).length,accent: "#6366f1", icon: "🌍" },
                    ].map(({ label, value, accent, icon }) => (
                      <div key={label} className="stat-card" style={{ "--accent": accent }}>
                        <div className="stat-header">
                          <span className="stat-icon">{icon}</span>
                          <span className="stat-label">{label}</span>
                        </div>
                        <div className="stat-value">{value}</div>
                        <div className="stat-bar">
                          <div
                            className="stat-bar-fill"
                            style={{
                              width: `${Math.min(100, (value / (report.totalIncidents || 1)) * 100)}%`,
                              background: accent,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="report-card">
                  <div className="report-card-header">
                    <div className="report-title-section">
                      <div className="report-icon">📊</div>
                      <div>
                        <h2>Intelligence Report</h2>
                        <p className="report-date">
                          {new Date(report.generatedAt).toLocaleDateString("en-US", {
                            weekday: "long", year: "numeric", month: "long", day: "numeric",
                          })}
                        </p>
                      </div>
                    </div>
                    <div className="report-header-actions">
                      <span className={`report-badge threat-${report.threatLevel.toLowerCase()}`}>
                        THREAT: {report.threatLevel}
                      </span>
                      <DownloadMenu report={report} incidents={incidents} />
                    </div>
                  </div>
                  <div className="report-card-body">
                    <h3 className="section-title"><span>📄</span> Executive Summary</h3>
                    <div className="executive-content">
                      {formatExecutiveSummary(report.executiveSummary).map((block, i) => {
                        if (block.type === "heading") return <h4 key={i} className="report-section-header">{block.text}</h4>;
                        if (block.type === "list")    return (
                          <ul key={i} className="report-bullet-list">
                            {block.items.map((item, idx) => <li key={idx}>{item}</li>)}
                          </ul>
                        );
                        return <p key={i} className="report-paragraph">{block.text}</p>;
                      })}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              !loading && (
                <div className="empty-state">
                  <div className="empty-icon">📡</div>
                  <h3>No Intelligence Data</h3>
                  <p>Execute an analysis to generate threat intelligence reports.</p>
                  <button onClick={startAnalysis} className="btn-primary">Initialize Analysis</button>
                </div>
              )
            )}
          </div>
        )}

        {/* ── INCIDENTS TAB ── */}
        {activeTab === "incidents" && (
          <div className="content-area">
            <div className="incidents-header">
              <h2 className="incidents-title">Security Incidents</h2>
              <div className="incidents-count-badge">
                {filteredIncidents.length}
                {hasActiveFilters && incidents.length !== filteredIncidents.length
                  ? ` / ${incidents.length}` : ""}
              </div>
            </div>

            {incidents.length > 0 && (
              <div className="filter-bar">
                <div className="filter-search-wrap">
                  <span className="filter-search-icon">⌕</span>
                  <input
                    type="text" className="filter-search-input"
                    placeholder="Search incidents…"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                  />
                  {searchText && (
                    <button className="filter-clear-x" onClick={() => setSearchText("")}>✕</button>
                  )}
                </div>
                <div className="filter-row">
                  <div className="filter-group">
                    <span className="filter-group-label">Category</span>
                    <div className="filter-pills">
                      {CATEGORY_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          className={`filter-pill ${activeCategory === opt.value ? "active" : ""}`}
                          onClick={() => setActiveCategory(opt.value)}
                        >
                          {opt.icon} {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="filter-group">
                    <span className="filter-group-label">Severity</span>
                    <div className="filter-pills">
                      {SEVERITY_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          className={`filter-pill severity-pill ${activeSeverity === opt.value ? "active" : ""}`}
                          style={activeSeverity === opt.value && opt.value !== "all"
                            ? { "--sc": (SEVERITY_META[opt.value]||{}).color||"#0ea5e9" } : {}}
                          onClick={() => setActiveSeverity(opt.value)}
                        >
                          {opt.value !== "all" && (
                            <span className="sev-dot" style={{ background: (SEVERITY_META[opt.value]||{}).color }} />
                          )}
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                {hasActiveFilters && (
                  <button
                    className="filter-clear-btn"
                    onClick={() => { setActiveCategory("all"); setActiveSeverity("all"); setSearchText(""); }}
                  >
                    ✕ Clear Filters
                  </button>
                )}
              </div>
            )}

            {filteredIncidents.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">{incidents.length > 0 ? "🔎" : "📡"}</div>
                <h3>{incidents.length > 0 ? "No matches found" : "No Incidents"}</h3>
                <p>{incidents.length > 0 ? "Adjust or clear the filters." : "Run an analysis to discover incidents."}</p>
                {incidents.length > 0 && hasActiveFilters && (
                  <button className="btn-primary"
                    onClick={() => { setActiveCategory("all"); setActiveSeverity("all"); setSearchText(""); }}>
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="incidents-list">
                {filteredIncidents.map((incident, idx) => {
                  const sev      = incident.analysis?.severity || "Unknown";
                  const sm       = SEVERITY_META[sev] || { color: "#94a3b8", glow: "transparent" };
                  const fullText = sanitizeText(incident.analysis?.summary || incident.description || "");
                  const isExp    = expandedIncident === idx;
                  const preview  = isExp ? fullText : fullText.length > 300 ? fullText.slice(0, 300) + "…" : fullText;

                  return (
                    <div key={idx} className="incident-card" style={{ "--sev-color": sm.color, "--sev-glow": sm.glow }}>
                      <div className="incident-stripe" />

                      <div className="incident-card-header">
                        <div className="incident-title-row">
                          <span className="incident-cat-icon">{getCatIcon(incident.analysis?.category)}</span>
                          <h3 className="incident-title">{incident.title}</h3>
                        </div>
                        <div className="incident-severity-badge" style={{ background: sm.color }}>
                          {sev.toUpperCase()}
                        </div>
                      </div>

                      <div className="incident-meta-row">
                        {[
                          { icon: "📁", val: incident.analysis?.category },
                          { icon: "📍", val: incident.analysis?.location },
                          { icon: "📰", val: incident.source },
                          { icon: "📅", val: new Date(incident.publishedAt).toLocaleDateString() },
                        ].map(({ icon, val }) =>
                          val ? <span key={icon} className="meta-chip">{icon} {val}</span> : null
                        )}
                      </div>

                      <div className="incident-summary">
                        <div className="summary-label">
                          <span className="ai-badge">AI</span> Summary
                        </div>
                        <p className="summary-text">{preview}</p>
                        {fullText.length > 300 && (
                          <button className="read-more-btn" onClick={() => setExpandedIncident(isExp ? null : idx)}>
                            {isExp ? "▲ Collapse" : "▼ Expand"}
                          </button>
                        )}
                      </div>

                      {incident.analysis?.entities?.length > 0 && (
                        <div className="incident-entities">
                          <span className="entities-label">Key Entities</span>
                          <div className="entity-tags">
                            {incident.analysis.entities.map((e, i) => (
                              <span key={i} className="entity-tag">{e}</span>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="incident-impact">
                        <span className="impact-icon">⚡</span>
                        <p>{incident.analysis?.impact}</p>
                      </div>

                      <div className="incident-footer">
                        <a href={incident.url} target="_blank" rel="noopener noreferrer" className="view-source-btn">
                          View Source <span>→</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── STATISTICS TAB ── */}
        {activeTab === "statistics" && (
          <div className="content-area">
            <div className="stats-page-header">
              <h2 className="stats-page-title">Key Statistics</h2>
              {report && (
                <span className="stats-page-date">
                  {new Date(report.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                </span>
              )}
            </div>

            {!report && !loading ? (
              <div className="empty-state">
                <div className="empty-icon">📈</div>
                <h3>No Statistics Yet</h3>
                <p>Run an analysis to generate statistics.</p>
                <button onClick={startAnalysis} className="btn-primary">Initialize Analysis</button>
              </div>
            ) : (
              report && (
                <>
                  <div className={`threat-banner threat-banner-${report.threatLevel.toLowerCase()}`}>
                    <ThreatPulse level={report.threatLevel} />
                    <div className="threat-banner-body">
                      <span className="threat-banner-label">Current Threat Level</span>
                      <span className="threat-banner-value">{report.threatLevel}</span>
                      <span className="threat-banner-meta">
                        {report.totalIncidents} incidents · {(report.locationBreakdown||[]).length} regions
                      </span>
                    </div>
                  </div>

                  <div className="stats-section">
                    <h3 className="stats-section-title"><span>🚨</span> Severity Breakdown</h3>
                    <div className="severity-cards-grid">
                      {[
                        { key: "Critical", color: "#ff3b5c", bg: "rgba(255,59,92,0.08)",   border: "rgba(255,59,92,0.3)"   },
                        { key: "High",     color: "#ff8c42", bg: "rgba(255,140,66,0.08)",  border: "rgba(255,140,66,0.3)"  },
                        { key: "Medium",   color: "#ffd166", bg: "rgba(255,209,102,0.08)", border: "rgba(255,209,102,0.3)" },
                        { key: "Low",      color: "#06d6a0", bg: "rgba(6,214,160,0.08)",   border: "rgba(6,214,160,0.3)"   },
                      ].map(({ key, color, bg, border }) => {
                        const count = report.severityBreakdown[key] || 0;
                        const pct   = report.totalIncidents > 0 ? Math.round((count / report.totalIncidents) * 100) : 0;
                        return (
                          <div key={key} className="severity-stat-card" style={{ background: bg, borderColor: border, "--sc": color }}>
                            <div className="severity-stat-top">
                              <span className="severity-stat-count" style={{ color }}>{count}</span>
                              <div className="severity-ring" style={{ "--sc": color }}>
                                <svg viewBox="0 0 36 36">
                                  <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="3" />
                                  <circle cx="18" cy="18" r="15" fill="none" stroke={color} strokeWidth="3"
                                    strokeDasharray={`${pct * 0.94} 94`} strokeLinecap="round" transform="rotate(-90 18 18)" />
                                </svg>
                                <span>{pct}%</span>
                              </div>
                            </div>
                            <div className="severity-stat-label">{key}</div>
                            <div className="severity-stat-bar-wrap">
                              <div className="severity-stat-bar" style={{ width: `${pct}%`, background: color }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <ThreatMatrix incidents={incidents} />

                  {Object.keys(categoryBreakdown).length > 0 && (
                    <div className="stats-section">
                      <h3 className="stats-section-title"><span>📁</span> Threat Categories</h3>
                      <div className="category-stats-list">
                        {Object.entries(categoryBreakdown).sort((a, b) => b[1] - a[1]).map(([cat, count]) => {
                          const pct = report.totalIncidents > 0 ? Math.round((count / report.totalIncidents) * 100) : 0;
                          return (
                            <div key={cat} className="category-stat-row">
                              <div className="category-stat-info">
                                <span className="category-stat-icon">{getCatIcon(cat)}</span>
                                <span className="category-stat-name">{cat}</span>
                                <span className="category-stat-count">{count}</span>
                              </div>
                              <div className="category-stat-bar-track">
                                <div className="category-stat-bar-fill" style={{ width: `${pct}%` }} />
                              </div>
                              <span className="category-stat-pct">{pct}%</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {locationBreakdown.length > 0 && (
                    <div className="stats-section">
                      <h3 className="stats-section-title"><span>🌍</span> Affected Regions</h3>
                      <div className="location-tags-grid">
                        {locationBreakdown.map((loc, i) => (
                          <div key={i} className="location-stat-tag">📍 {loc}</div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export default Dashboard;