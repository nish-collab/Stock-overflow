import { useState, useRef, useEffect, useCallback } from "react";

const WARDS = [
  "Koramangala","Indiranagar","Jayanagar","Whitefield","HSR Layout",
  "Rajajinagar","Malleshwaram","Basavanagudi","Hebbal","Marathahalli",
  "JP Nagar","Electronic City","Yelahanka","RR Nagar","BTM Layout"
];

const COLORS = {
  wet: { bg: "#166534", text: "#bbf7d0", border: "#16a34a", badge: "#dcfce7", badgeText: "#14532d" },
  dry: { bg: "#1e3a5f", text: "#bae6fd", border: "#0284c7", badge: "#e0f2fe", badgeText: "#0c4a6e" },
  haz: { bg: "#7f1d1d", text: "#fecaca", border: "#dc2626", badge: "#fee2e2", badgeText: "#7f1d1d" },
};

function generateMockScans() {
  const items = [
    { item: "Banana peel", cat: "Wet", emoji: "🍌" },
    { item: "Plastic bottle", cat: "Dry", emoji: "🍶" },
    { item: "Battery", cat: "Hazardous", emoji: "🔋" },
    { item: "Newspaper", cat: "Dry", emoji: "📰" },
    { item: "Food scraps", cat: "Wet", emoji: "🥗" },
    { item: "Glass jar", cat: "Dry", emoji: "🫙" },
    { item: "Old medicine", cat: "Hazardous", emoji: "💊" },
    { item: "Cardboard box", cat: "Dry", emoji: "📦" },
    { item: "Tea leaves", cat: "Wet", emoji: "🍃" },
    { item: "CFL bulb", cat: "Hazardous", emoji: "💡" },
    { item: "Aluminium can", cat: "Dry", emoji: "🥤" },
    { item: "Vegetable peels", cat: "Wet", emoji: "🥕" },
    { item: "Paint can", cat: "Hazardous", emoji: "🎨" },
    { item: "Milk carton", cat: "Dry", emoji: "🥛" },
    { item: "Eggshells", cat: "Wet", emoji: "🥚" },
  ];
  const scans = [];
  for (let i = 0; i < 220; i++) {
    const item = items[Math.floor(Math.random() * items.length)];
    const ward = WARDS[Math.floor(Math.random() * WARDS.length)];
    const daysAgo = Math.floor(Math.random() * 30);
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    scans.push({
      id: i + 1,
      item: item.item,
      category: item.cat,
      emoji: item.emoji,
      ward,
      contaminated: Math.random() < 0.28,
      timestamp: date.toISOString(),
    });
  }
  return scans.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
}

function catStyle(cat) {
  if (cat === "Wet") return COLORS.wet;
  if (cat === "Dry") return COLORS.dry;
  return COLORS.haz;
}

function catBin(cat) {
  if (cat === "Wet") return "🟢 Green Bin";
  if (cat === "Dry") return "🔵 Blue Bin";
  return "🔴 Red Bin";
}

async function callWasteGPT(imageBase64, wardName) {
  const prompt = `You are a waste management expert for Bengaluru, India, following BBMP's three-bin system.

Analyze this waste item image and respond ONLY with valid JSON (no markdown, no explanation):
{
  "item_name": "specific name of the item",
  "condition": "brief description of condition (e.g. clean, greasy, broken, contaminated)",
  "is_contaminated": true or false,
  "category": "Wet" or "Dry" or "Hazardous",
  "bbmp_bin": "Green Bin" or "Blue Bin" or "Red Bin",
  "bbmp_bin_color": "Green" or "Blue" or "Red",
  "disposal_instructions": "2-3 specific sentences explaining exactly how to dispose this item in Bengaluru. Mention if parts need to be separated.",
  "recyclable": true or false,
  "contamination_note": "if contaminated, explain what's wrong. Otherwise empty string.",
  "tip": "one practical eco-tip related to this item"
}

Rules:
- Wet Waste (Green Bin): food scraps, vegetable/fruit peels, cooked food, garden waste, tea/coffee grounds
- Dry Waste (Blue Bin): clean paper, cardboard, plastic bottles, glass, metal cans, cloth
- Hazardous (Red Bin): batteries, CFL/LED bulbs, medicines, paint, e-waste, chemicals
- A greasy pizza box bottom = Wet Waste. A clean pizza box lid = Dry Waste.
- Be very specific about contamination. Even a small amount of food on paper makes it Wet Waste.`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: imageBase64 } },
          { type: "text", text: prompt }
        ]
      }]
    })
  });
  const data = await response.json();
  const text = data.content?.map(b => b.text || "").join("") || "{}";
  const clean = text.replace(/```json|```/g, "").trim();
  return JSON.parse(clean);
}

// ─── CITIZEN SCANNER ───────────────────────────────────────────────────────
function ScannerModule({ scans, addScan }) {
  const [ward, setWard] = useState(WARDS[0]);
  const [imagePreview, setImagePreview] = useState(null);
  const [imageBase64, setImageBase64] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [phase, setPhase] = useState("idle"); // idle | captured | result
  const fileRef = useRef();
  const videoRef = useRef();
  const [cameraOpen, setCameraOpen] = useState(false);
  const streamRef = useRef(null);

  const handleFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      setImagePreview(e.target.result);
      setImageBase64(e.target.result.split(",")[1]);
      setPhase("captured");
      setResult(null);
      setError(null);
    };
    reader.readAsDataURL(file);
  };

  const openCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => { if (videoRef.current) videoRef.current.srcObject = stream; }, 100);
    } catch { setError("Camera access denied. Please use file upload instead."); }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
    setImagePreview(dataUrl);
    setImageBase64(dataUrl.split(",")[1]);
    setPhase("captured");
    setResult(null);
    setError(null);
    streamRef.current?.getTracks().forEach(t => t.stop());
    setCameraOpen(false);
  };

  const analyze = async () => {
    if (!imageBase64) return;
    setLoading(true);
    setError(null);
    try {
      const res = await callWasteGPT(imageBase64, ward);
      setResult(res);
      setPhase("result");
      addScan({
        id: Date.now(),
        item: res.item_name,
        category: res.category,
        emoji: res.category === "Wet" ? "🍃" : res.category === "Dry" ? "♻️" : "⚠️",
        ward,
        contaminated: res.is_contaminated,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {
      setError("Analysis failed. Check your API connection and try again.");
    }
    setLoading(false);
  };

  const reset = () => { setPhase("idle"); setImagePreview(null); setImageBase64(null); setResult(null); setError(null); };

  const cs = result ? catStyle(result.category) : null;

  return (
    <div style={{ maxWidth: 600, margin: "0 auto", padding: "0 0 2rem" }}>
      {/* Ward Selector */}
      <div style={{ marginBottom: 20 }}>
        <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 6, fontWeight: 500, letterSpacing: "0.05em", textTransform: "uppercase" }}>Your BBMP Ward</label>
        <select value={ward} onChange={e => setWard(e.target.value)} style={{ width: "100%", fontSize: 15 }}>
          {WARDS.map(w => <option key={w}>{w}</option>)}
        </select>
      </div>

      {/* Camera Modal */}
      {cameraOpen && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.9)", zIndex: 1000, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}>
          <video ref={videoRef} autoPlay playsInline style={{ width: "100%", maxWidth: 500, borderRadius: 12 }} />
          <div style={{ display: "flex", gap: 12 }}>
            <button onClick={capturePhoto} style={{ background: "#16a34a", color: "white", border: "none", padding: "12px 32px", borderRadius: 50, fontSize: 16, fontWeight: 600, cursor: "pointer" }}>📸 Capture</button>
            <button onClick={() => { streamRef.current?.getTracks().forEach(t => t.stop()); setCameraOpen(false); }} style={{ background: "rgba(255,255,255,0.1)", color: "white", border: "1px solid rgba(255,255,255,0.2)", padding: "12px 24px", borderRadius: 50, fontSize: 15, cursor: "pointer" }}>Cancel</button>
          </div>
        </div>
      )}

      {/* Upload/Camera Area */}
      {phase === "idle" && (
        <div
          style={{ border: "2px dashed var(--color-border-secondary)", borderRadius: 16, padding: "48px 24px", textAlign: "center", cursor: "pointer", background: "var(--color-background-secondary)", transition: "border-color 0.2s" }}
          onClick={() => fileRef.current.click()}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); handleFile(e.dataTransfer.files[0]); }}
        >
          <div style={{ fontSize: 48, marginBottom: 12 }}>🗑️</div>
          <p style={{ fontSize: 16, fontWeight: 500, marginBottom: 6, color: "var(--color-text-primary)" }}>Drop a waste image here</p>
          <p style={{ fontSize: 14, color: "var(--color-text-secondary)", marginBottom: 20 }}>or choose how to scan</p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={e => { e.stopPropagation(); fileRef.current.click(); }} style={{ padding: "10px 20px", borderRadius: 8, fontSize: 14 }}>📁 Upload Photo</button>
            <button onClick={e => { e.stopPropagation(); openCamera(); }} style={{ padding: "10px 20px", borderRadius: 8, fontSize: 14 }}>📷 Use Camera</button>
          </div>
        </div>
      )}

      <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={e => handleFile(e.target.files[0])} />

      {/* Image Preview */}
      {imagePreview && (
        <div style={{ marginBottom: 16 }}>
          <img src={imagePreview} alt="waste" style={{ width: "100%", maxHeight: 300, objectFit: "contain", borderRadius: 12, background: "var(--color-background-secondary)" }} />
        </div>
      )}

      {/* Actions */}
      {phase === "captured" && (
        <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
          <button onClick={analyze} style={{ flex: 1, background: "#16a34a", color: "white", border: "none", padding: "13px 24px", borderRadius: 10, fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
            🔍 Analyze with Waste-GPT
          </button>
          <button onClick={reset} style={{ padding: "13px 16px", borderRadius: 10, fontSize: 14 }}>✕</button>
        </div>
      )}

      {loading && (
        <div style={{ textAlign: "center", padding: "32px 0" }}>
          <div style={{ fontSize: 32, marginBottom: 12, animation: "spin 1s linear infinite", display: "inline-block" }}>🔄</div>
          <p style={{ color: "var(--color-text-secondary)", fontSize: 14 }}>Waste-GPT is analyzing your item...</p>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      )}

      {error && (
        <div style={{ background: "var(--color-background-danger)", border: "0.5px solid var(--color-border-danger)", borderRadius: 10, padding: "12px 16px", marginBottom: 16, fontSize: 14, color: "var(--color-text-danger)" }}>
          ⚠️ {error}
        </div>
      )}

      {/* Result */}
      {result && cs && (
        <div style={{ border: `1.5px solid ${cs.border}`, borderRadius: 16, overflow: "hidden", marginBottom: 20 }}>
          {/* Category Header */}
          <div style={{ background: cs.bg, padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div style={{ fontSize: 11, color: cs.text, opacity: 0.7, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4 }}>Identified Item</div>
              <div style={{ fontSize: 20, fontWeight: 600, color: cs.text }}>{result.item_name}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ background: cs.badge, color: cs.badgeText, padding: "6px 14px", borderRadius: 20, fontSize: 13, fontWeight: 600 }}>
                {result.category} Waste
              </div>
              <div style={{ fontSize: 13, color: cs.text, opacity: 0.8, marginTop: 6 }}>{catBin(result.category)}</div>
            </div>
          </div>

          {/* Details */}
          <div style={{ padding: "20px 20px", background: "var(--color-background-primary)" }}>
            {result.is_contaminated && (
              <div style={{ background: "var(--color-background-warning)", border: "0.5px solid var(--color-border-warning)", borderRadius: 8, padding: "10px 14px", marginBottom: 14, fontSize: 13, color: "var(--color-text-warning)", display: "flex", gap: 8 }}>
                <span>⚠️</span><span><strong>Contamination detected:</strong> {result.contamination_note}</span>
              </div>
            )}

            <div style={{ marginBottom: 16 }}>
              <p style={{ fontSize: 12, color: "var(--color-text-secondary)", fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>Disposal Instructions</p>
              <p style={{ fontSize: 15, lineHeight: 1.6, color: "var(--color-text-primary)" }}>{result.disposal_instructions}</p>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
              <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 14px" }}>
                <p style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 4 }}>CONDITION</p>
                <p style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)" }}>{result.condition}</p>
              </div>
              <div style={{ background: "var(--color-background-secondary)", borderRadius: 8, padding: "10px 14px" }}>
                <p style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 4 }}>RECYCLABLE</p>
                <p style={{ fontSize: 13, fontWeight: 500, color: result.recyclable ? "var(--color-text-success)" : "var(--color-text-danger)" }}>
                  {result.recyclable ? "✓ Yes" : "✗ No"}
                </p>
              </div>
            </div>

            <div style={{ background: "var(--color-background-info)", border: "0.5px solid var(--color-border-info)", borderRadius: 8, padding: "10px 14px", fontSize: 13, color: "var(--color-text-info)" }}>
              💡 <strong>Tip:</strong> {result.tip}
            </div>
          </div>

          <div style={{ padding: "12px 20px", background: "var(--color-background-secondary)", borderTop: "0.5px solid var(--color-border-tertiary)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>📍 Logged to {ward} ward</span>
            <button onClick={reset} style={{ fontSize: 13, padding: "7px 16px", borderRadius: 8 }}>Scan Another →</button>
          </div>
        </div>
      )}

      {/* Recent Scans */}
      {scans.length > 0 && (
        <div>
          <p style={{ fontSize: 13, color: "var(--color-text-secondary)", fontWeight: 500, marginBottom: 10, textTransform: "uppercase", letterSpacing: "0.05em" }}>Recent Scans</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {scans.slice(0, 5).map((s, i) => {
              const cs2 = catStyle(s.category);
              return (
                <div key={s.id || i} style={{ display: "flex", alignItems: "center", gap: 12, background: "var(--color-background-secondary)", borderRadius: 10, padding: "10px 14px" }}>
                  <span style={{ fontSize: 20 }}>{s.emoji}</span>
                  <div style={{ flex: 1 }}>
                    <p style={{ fontSize: 13, fontWeight: 500, margin: 0, color: "var(--color-text-primary)" }}>{s.item}</p>
                    <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: 0 }}>{s.ward}</p>
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 600, background: cs2.badge, color: cs2.badgeText, padding: "3px 10px", borderRadius: 20 }}>{s.category}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── DASHBOARD ────────────────────────────────────────────────────────────────
function DashboardModule({ scans }) {
  const [activeWard, setActiveWard] = useState("All");
  const filtered = activeWard === "All" ? scans : scans.filter(s => s.ward === activeWard);

  const wet = filtered.filter(s => s.category === "Wet").length;
  const dry = filtered.filter(s => s.category === "Dry").length;
  const haz = filtered.filter(s => s.category === "Hazardous").length;
  const contaminated = filtered.filter(s => s.contaminated).length;
  const total = filtered.length;

  // Ward breakdown
  const wardCounts = WARDS.map(w => ({
    ward: w,
    total: scans.filter(s => s.ward === w).length,
    wet: scans.filter(s => s.ward === w && s.category === "Wet").length,
    dry: scans.filter(s => s.ward === w && s.category === "Dry").length,
    haz: scans.filter(s => s.ward === w && s.category === "Hazardous").length,
  })).sort((a, b) => b.total - a.total);

  // Last 7 days trend
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return { label: d.toLocaleDateString("en-IN", { weekday: "short" }), date: d.toDateString() };
  });
  const trendData = days.map(d => ({
    label: d.label,
    count: filtered.filter(s => new Date(s.timestamp).toDateString() === d.date).length
  }));
  const maxTrend = Math.max(...trendData.map(d => d.count), 1);

  const StatCard = ({ label, value, color }) => (
    <div style={{ background: "var(--color-background-secondary)", borderRadius: 10, padding: "16px 18px", textAlign: "center" }}>
      <p style={{ fontSize: 11, color: "var(--color-text-secondary)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>{label}</p>
      <p style={{ fontSize: 28, fontWeight: 500, color: color || "var(--color-text-primary)", margin: 0 }}>{value}</p>
    </div>
  );

  return (
    <div style={{ padding: "0 0 2rem" }}>
      {/* Stats row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10, marginBottom: 20 }}>
        <StatCard label="Total Scans" value={total} />
        <StatCard label="Wet Waste" value={wet} color="#16a34a" />
        <StatCard label="Dry Waste" value={dry} color="#0284c7" />
        <StatCard label="Hazardous" value={haz} color="#dc2626" />
      </div>

      {/* Contamination alert */}
      {contaminated > 0 && (
        <div style={{ background: "var(--color-background-warning)", border: "0.5px solid var(--color-border-warning)", borderRadius: 10, padding: "12px 16px", marginBottom: 20, display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 20 }}>⚠️</span>
          <div>
            <p style={{ margin: 0, fontWeight: 500, fontSize: 14, color: "var(--color-text-warning)" }}>Contamination Alert</p>
            <p style={{ margin: 0, fontSize: 13, color: "var(--color-text-warning)", opacity: 0.8 }}>{contaminated} scans ({Math.round(contaminated/Math.max(total,1)*100)}%) show contaminated waste — impacting recycling quality</p>
          </div>
        </div>
      )}

      {/* Ward filter */}
      <div style={{ marginBottom: 20 }}>
        <p style={{ fontSize: 12, color: "var(--color-text-secondary)", fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>Filter by Ward</p>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {["All", ...WARDS.slice(0, 8)].map(w => (
            <button key={w} onClick={() => setActiveWard(w)} style={{
              fontSize: 12, padding: "5px 12px", borderRadius: 20,
              background: activeWard === w ? "#0284c7" : "var(--color-background-secondary)",
              color: activeWard === w ? "white" : "var(--color-text-secondary)",
              border: activeWard === w ? "none" : "0.5px solid var(--color-border-tertiary)",
              cursor: "pointer"
            }}>{w}</button>
          ))}
        </div>
      </div>

      {/* Waste distribution bar */}
      <div style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, padding: "18px 20px", marginBottom: 16 }}>
        <p style={{ fontSize: 13, fontWeight: 500, marginBottom: 14, color: "var(--color-text-primary)" }}>Waste Category Distribution</p>
        <div style={{ display: "flex", height: 20, borderRadius: 10, overflow: "hidden", marginBottom: 12 }}>
          {wet > 0 && <div style={{ width: `${wet/total*100}%`, background: "#16a34a" }} title={`Wet: ${wet}`} />}
          {dry > 0 && <div style={{ width: `${dry/total*100}%`, background: "#0284c7" }} title={`Dry: ${dry}`} />}
          {haz > 0 && <div style={{ width: `${haz/total*100}%`, background: "#dc2626" }} title={`Hazardous: ${haz}`} />}
        </div>
        <div style={{ display: "flex", gap: 16, fontSize: 13 }}>
          {[["Wet Waste", wet, "#16a34a"],["Dry Waste", dry, "#0284c7"],["Hazardous", haz, "#dc2626"]].map(([l, v, c]) => (
            <span key={l} style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--color-text-secondary)" }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: c, flexShrink: 0 }} />
              {l} — <strong style={{ color: "var(--color-text-primary)" }}>{v} ({Math.round(v/Math.max(total,1)*100)}%)</strong>
            </span>
          ))}
        </div>
      </div>

      {/* 7-day trend */}
      <div style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, padding: "18px 20px", marginBottom: 16 }}>
        <p style={{ fontSize: 13, fontWeight: 500, marginBottom: 16, color: "var(--color-text-primary)" }}>7-Day Scan Activity</p>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 100 }}>
          {trendData.map((d, i) => (
            <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
              <span style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{d.count}</span>
              <div style={{ width: "100%", background: "#0284c7", borderRadius: "4px 4px 0 0", height: `${Math.max((d.count/maxTrend)*80, d.count > 0 ? 4 : 0)}px`, minHeight: d.count > 0 ? 4 : 0 }} />
              <span style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{d.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Ward table */}
      <div style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, overflow: "hidden" }}>
        <div style={{ padding: "14px 20px", borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)" }}>Ward-wise Compliance Overview</p>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "var(--color-background-secondary)" }}>
                {["Ward", "Total", "Wet", "Dry", "Hazardous", "Compliance"].map(h => (
                  <th key={h} style={{ padding: "10px 16px", textAlign: "left", color: "var(--color-text-secondary)", fontWeight: 500, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {wardCounts.slice(0, 10).map((w, i) => {
                const compliance = Math.round((w.wet + w.dry) / Math.max(w.total, 1) * 100);
                return (
                  <tr key={w.ward} style={{ borderTop: "0.5px solid var(--color-border-tertiary)" }}>
                    <td style={{ padding: "10px 16px", fontWeight: 500, color: "var(--color-text-primary)" }}>{w.ward}</td>
                    <td style={{ padding: "10px 16px", color: "var(--color-text-secondary)" }}>{w.total}</td>
                    <td style={{ padding: "10px 16px", color: "#16a34a" }}>{w.wet}</td>
                    <td style={{ padding: "10px 16px", color: "#0284c7" }}>{w.dry}</td>
                    <td style={{ padding: "10px 16px", color: "#dc2626" }}>{w.haz}</td>
                    <td style={{ padding: "10px 16px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ flex: 1, height: 6, background: "var(--color-background-secondary)", borderRadius: 3 }}>
                          <div style={{ height: "100%", width: `${compliance}%`, background: compliance > 70 ? "#16a34a" : compliance > 40 ? "#d97706" : "#dc2626", borderRadius: 3 }} />
                        </div>
                        <span style={{ fontSize: 12, color: "var(--color-text-secondary)", minWidth: 30 }}>{compliance}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── PREDICTION MODULE ────────────────────────────────────────────────────────
function PredictionModule({ scans }) {
  const [selectedWard, setSelectedWard] = useState(WARDS[0]);
  const [prediction, setPrediction] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const wardScans = scans.filter(s => s.ward === selectedWard);
  const wet = wardScans.filter(s => s.category === "Wet").length;
  const dry = wardScans.filter(s => s.category === "Dry").length;
  const haz = wardScans.filter(s => s.category === "Hazardous").length;
  const contaminated = wardScans.filter(s => s.contaminated).length;

  const runPrediction = async () => {
    setLoading(true);
    setError(null);
    try {
      const prompt = `You are an AI waste management analyst for BBMP Bengaluru.

Based on the following 30-day scan data for ${selectedWard} ward, generate a 7-day waste prediction report.

Data:
- Total scans: ${wardScans.length}
- Wet Waste: ${wet} scans (${Math.round(wet/Math.max(wardScans.length,1)*100)}%)
- Dry Waste: ${dry} scans (${Math.round(dry/Math.max(wardScans.length,1)*100)}%)
- Hazardous: ${haz} scans (${Math.round(haz/Math.max(wardScans.length,1)*100)}%)
- Contamination rate: ${Math.round(contaminated/Math.max(wardScans.length,1)*100)}%

Respond ONLY with valid JSON (no markdown):
{
  "summary": "2-sentence summary of waste patterns in this ward",
  "daily_forecast": [
    { "day": "Mon", "wet": 12, "dry": 18, "hazardous": 3, "total": 33 },
    { "day": "Tue", "wet": 10, "dry": 15, "hazardous": 2, "total": 27 },
    { "day": "Wed", "wet": 14, "dry": 20, "hazardous": 4, "total": 38 },
    { "day": "Thu", "wet": 11, "dry": 16, "hazardous": 2, "total": 29 },
    { "day": "Fri", "wet": 16, "dry": 22, "hazardous": 3, "total": 41 },
    { "day": "Sat", "wet": 20, "dry": 28, "hazardous": 5, "total": 53 },
    { "day": "Sun", "wet": 18, "dry": 25, "hazardous": 4, "total": 47 }
  ],
  "peak_day": "Saturday",
  "peak_reason": "reason why",
  "high_risk_category": "Wet" or "Dry" or "Hazardous",
  "contamination_forecast": "percentage number like 28",
  "recommendations": [
    "Specific actionable recommendation for BBMP ward officer 1",
    "Specific actionable recommendation 2",
    "Specific actionable recommendation 3"
  ],
  "collection_advice": "One paragraph of specific collection route / scheduling advice for BBMP"
}`;

      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          messages: [{ role: "user", content: prompt }]
        })
      });
      const data = await response.json();
      const text = data.content?.map(b => b.text || "").join("") || "{}";
      const clean = text.replace(/```json|```/g, "").trim();
      setPrediction(JSON.parse(clean));
    } catch (e) {
      setError("Prediction failed. Please check your connection and try again.");
    }
    setLoading(false);
  };

  const maxForecast = prediction ? Math.max(...prediction.daily_forecast.map(d => d.total), 1) : 1;

  return (
    <div style={{ padding: "0 0 2rem" }}>
      <div style={{ background: "var(--color-background-secondary)", borderRadius: 12, padding: "20px 20px", marginBottom: 20 }}>
        <p style={{ fontSize: 13, fontWeight: 500, marginBottom: 12, color: "var(--color-text-primary)" }}>Select Ward for AI Forecast</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <select value={selectedWard} onChange={e => { setSelectedWard(e.target.value); setPrediction(null); }} style={{ fontSize: 14, flex: 1, minWidth: 200 }}>
            {WARDS.map(w => <option key={w}>{w}</option>)}
          </select>
          <button onClick={runPrediction} style={{ background: "#16a34a", color: "white", border: "none", padding: "10px 22px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
            🔮 Run AI Prediction
          </button>
        </div>

        {/* Current ward stats */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8, marginTop: 14 }}>
          {[["Scans", wardScans.length, "var(--color-text-primary)"],["Wet", wet, "#16a34a"],["Dry", dry, "#0284c7"],["Haz", haz, "#dc2626"]].map(([l, v, c]) => (
            <div key={l} style={{ background: "var(--color-background-primary)", borderRadius: 8, padding: "10px 12px", textAlign: "center" }}>
              <p style={{ fontSize: 11, color: "var(--color-text-secondary)", margin: "0 0 4px", textTransform: "uppercase" }}>{l}</p>
              <p style={{ fontSize: 20, fontWeight: 500, margin: 0, color: c }}>{v}</p>
            </div>
          ))}
        </div>
      </div>

      {loading && (
        <div style={{ textAlign: "center", padding: "40px 0" }}>
          <div style={{ fontSize: 36, marginBottom: 12, animation: "spin 1s linear infinite", display: "inline-block" }}>🔮</div>
          <p style={{ color: "var(--color-text-secondary)", fontSize: 14 }}>AI is analyzing patterns and generating forecast...</p>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      )}

      {error && (
        <div style={{ background: "var(--color-background-danger)", border: "0.5px solid var(--color-border-danger)", borderRadius: 10, padding: "12px 16px", fontSize: 14, color: "var(--color-text-danger)" }}>
          ⚠️ {error}
        </div>
      )}

      {prediction && (
        <>
          {/* Summary */}
          <div style={{ background: "var(--color-background-info)", border: "0.5px solid var(--color-border-info)", borderRadius: 12, padding: "16px 20px", marginBottom: 16 }}>
            <p style={{ fontSize: 12, color: "var(--color-text-info)", fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>AI Analysis</p>
            <p style={{ fontSize: 14, color: "var(--color-text-info)", margin: 0, lineHeight: 1.6 }}>{prediction.summary}</p>
          </div>

          {/* Peak day alert */}
          <div style={{ background: "var(--color-background-warning)", border: "0.5px solid var(--color-border-warning)", borderRadius: 12, padding: "16px 20px", marginBottom: 16, display: "flex", gap: 12, alignItems: "flex-start" }}>
            <span style={{ fontSize: 22 }}>📈</span>
            <div>
              <p style={{ margin: "0 0 4px", fontWeight: 500, fontSize: 14, color: "var(--color-text-warning)" }}>Peak Day: {prediction.peak_day}</p>
              <p style={{ margin: 0, fontSize: 13, color: "var(--color-text-warning)", opacity: 0.9 }}>{prediction.peak_reason}</p>
            </div>
          </div>

          {/* 7-day forecast chart */}
          <div style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, padding: "18px 20px", marginBottom: 16 }}>
            <p style={{ fontSize: 13, fontWeight: 500, marginBottom: 16, color: "var(--color-text-primary)" }}>7-Day Waste Volume Forecast — {selectedWard}</p>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 120, marginBottom: 8 }}>
              {prediction.daily_forecast.map((d, i) => (
                <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                  <span style={{ fontSize: 10, color: "var(--color-text-secondary)" }}>{d.total}</span>
                  <div style={{ width: "100%", borderRadius: "4px 4px 0 0", overflow: "hidden", display: "flex", flexDirection: "column-reverse", height: `${(d.total/maxForecast)*100}px` }}>
                    <div style={{ height: `${(d.wet/d.total)*100}%`, background: "#16a34a" }} />
                    <div style={{ height: `${(d.dry/d.total)*100}%`, background: "#0284c7" }} />
                    <div style={{ height: `${(d.hazardous/d.total)*100}%`, background: "#dc2626" }} />
                  </div>
                  <span style={{ fontSize: 11, color: d.day === prediction.peak_day ? "#d97706" : "var(--color-text-secondary)", fontWeight: d.day === prediction.peak_day ? 600 : 400 }}>{d.day}</span>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 14, fontSize: 12, color: "var(--color-text-secondary)" }}>
              {[["Wet", "#16a34a"],["Dry", "#0284c7"],["Hazardous","#dc2626"]].map(([l, c]) => (
                <span key={l} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: c }} />
                  {l}
                </span>
              ))}
            </div>
          </div>

          {/* Key metrics */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
            <div style={{ background: "var(--color-background-secondary)", borderRadius: 10, padding: "14px 16px" }}>
              <p style={{ fontSize: 11, color: "var(--color-text-secondary)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>Contamination Forecast</p>
              <p style={{ fontSize: 24, fontWeight: 500, margin: 0, color: "var(--color-text-warning)" }}>{prediction.contamination_forecast}%</p>
            </div>
            <div style={{ background: "var(--color-background-secondary)", borderRadius: 10, padding: "14px 16px" }}>
              <p style={{ fontSize: 11, color: "var(--color-text-secondary)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>High Risk Category</p>
              <p style={{ fontSize: 24, fontWeight: 500, margin: 0, color: "var(--color-text-primary)" }}>{prediction.high_risk_category}</p>
            </div>
          </div>

          {/* Recommendations */}
          <div style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: 12, padding: "18px 20px", marginBottom: 16 }}>
            <p style={{ fontSize: 13, fontWeight: 500, marginBottom: 12, color: "var(--color-text-primary)" }}>BBMP Officer Recommendations</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {prediction.recommendations.map((r, i) => (
                <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <span style={{ width: 22, height: 22, background: "var(--color-background-success)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, color: "var(--color-text-success)", fontWeight: 600, flexShrink: 0, marginTop: 1 }}>{i+1}</span>
                  <p style={{ fontSize: 14, color: "var(--color-text-primary)", margin: 0, lineHeight: 1.5 }}>{r}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Collection advice */}
          <div style={{ background: "var(--color-background-success)", border: "0.5px solid var(--color-border-success)", borderRadius: 12, padding: "16px 20px" }}>
            <p style={{ fontSize: 12, color: "var(--color-text-success)", fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>🚛 Collection Route Advice</p>
            <p style={{ fontSize: 14, color: "var(--color-text-success)", margin: 0, lineHeight: 1.6 }}>{prediction.collection_advice}</p>
          </div>
        </>
      )}

      {!prediction && !loading && (
        <div style={{ textAlign: "center", padding: "48px 24px", color: "var(--color-text-secondary)" }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🔮</div>
          <p style={{ fontSize: 16, fontWeight: 500, marginBottom: 8, color: "var(--color-text-primary)" }}>AI Waste Prediction Engine</p>
          <p style={{ fontSize: 14 }}>Select a ward and click "Run AI Prediction" to generate a 7-day waste forecast with BBMP collection recommendations.</p>
        </div>
      )}
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function WasteWiseApp() {
  const [tab, setTab] = useState("scan");
  const [allScans, setAllScans] = useState(() => generateMockScans());

  const addScan = useCallback((scan) => {
    setAllScans(prev => [scan, ...prev]);
  }, []);

  const tabs = [
    { id: "scan", label: "Waste-GPT Scanner", icon: "📷" },
    { id: "dashboard", label: "BBMP Dashboard", icon: "📊" },
    { id: "predict", label: "AI Prediction", icon: "🔮" },
  ];

  return (
    <div style={{ minHeight: "100vh", background: "var(--color-background-tertiary)" }}>
      {/* Header */}
      <div style={{ background: "var(--color-background-primary)", borderBottom: "0.5px solid var(--color-border-tertiary)", padding: "0 24px", position: "sticky", top: 0, zIndex: 50 }}>
        <div style={{ maxWidth: 800, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", height: 56 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 22 }}>🌿</span>
            <div>
              <span style={{ fontSize: 17, fontWeight: 500, color: "var(--color-text-primary)" }}>WasteWise</span>
              <span style={{ fontSize: 17, color: "#16a34a", fontWeight: 500 }}> AI</span>
            </div>
            <span style={{ fontSize: 11, background: "var(--color-background-success)", color: "var(--color-text-success)", padding: "2px 8px", borderRadius: 20, marginLeft: 4 }}>BBMP Bengaluru</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>{allScans.length} scans</span>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#16a34a", display: "inline-block" }} />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ background: "var(--color-background-primary)", borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
        <div style={{ maxWidth: 800, margin: "0 auto", display: "flex" }}>
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)} style={{
              flex: 1, padding: "14px 8px", display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
              fontSize: 13, fontWeight: tab === t.id ? 500 : 400,
              color: tab === t.id ? "#16a34a" : "var(--color-text-secondary)",
              background: "none", border: "none",
              borderBottom: tab === t.id ? "2px solid #16a34a" : "2px solid transparent",
              cursor: "pointer", transition: "all 0.15s"
            }}>
              <span style={{ fontSize: 16 }}>{t.icon}</span>
              <span style={{ display: "none" }}>{t.label}</span>
              <span style={{ fontSize: 13 }}>{t.label.split(" ")[0]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tab label full */}
      <div style={{ background: "var(--color-background-secondary)", borderBottom: "0.5px solid var(--color-border-tertiary)", padding: "8px 24px" }}>
        <div style={{ maxWidth: 800, margin: "0 auto" }}>
          <p style={{ margin: 0, fontSize: 13, color: "var(--color-text-secondary)" }}>
            {tab === "scan" && "📷 Scan waste items to get AI-powered disposal instructions"}
            {tab === "dashboard" && "📊 Real-time municipal analytics for BBMP ward officers"}
            {tab === "predict" && "🔮 AI forecasting for collection planning and route optimization"}
          </p>
        </div>
      </div>

      {/* Content */}
      <div style={{ maxWidth: 800, margin: "0 auto", padding: "24px 24px 0" }}>
        {tab === "scan" && <ScannerModule scans={allScans} addScan={addScan} />}
        {tab === "dashboard" && <DashboardModule scans={allScans} />}
        {tab === "predict" && <PredictionModule scans={allScans} />}
      </div>
    </div>
  );
}
