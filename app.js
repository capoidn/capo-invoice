// Capo Invoice — tampilan. Perhitungan ada di logic.js. Data di Supabase (invoices, payments).
const L = window.CapoLogic;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
if (!L) {
  $("#setupBanner").hidden = false;
  $("#setupBanner").textContent = "Berkas logic.js tidak termuat. Muat ulang halaman.";
  throw new Error("Capo Invoice: logic.js belum termuat");
}
const OPEN = L.OPEN;
const STATUS = L.STATUS;

// Pratinjau lokal saja (?preview=1 di localhost). Tidak aktif di hosting.
const PREVIEW_SAMPLE = {
  month: "2026-09",
  rows: [
    {
      id: "contoh-1", inv: "INV/2026/0109/BNSM/0249", tanggal: "2026-09-01", bulan: "2026-09",
      customer: "Contoh Interior", total: 10000000, po: 4000000,
      biaya_kirim: 150000, biaya_lain: 50000, jasa_pasang: 500000, catatan: "",
      payments: [{ id: "contoh-pay", nominal: 2000000, tanggal: "2026-09-05", ket: "DP", created_at: "2026-09-05T00:00:00Z" }]
    },
    {
      id: "contoh-2", inv: "INV/2026/0209/BNSM/0250", tanggal: "2026-09-02", bulan: "2026-09",
      customer: "Contoh Rugi", total: 1000000, po: 900000,
      biaya_kirim: 0, biaya_lain: 0, jasa_pasang: 200000, catatan: "",
      payments: []
    }
  ]
};
const previewOn = (() => {
  try {
    const host = location.hostname;
    const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
    return local && new URLSearchParams(location.search).get("preview") === "1";
  } catch (e) {
    return false;
  }
})();
const previewPack = () => (window.CAPO_PREVIEW && Array.isArray(window.CAPO_PREVIEW.rows) ? window.CAPO_PREVIEW : PREVIEW_SAMPLE);

let sb = null;
if (!previewOn) {
  const cfg = window.CAPO_CONFIG || {};
  if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.startsWith("ISI_") || !window.supabase) {
    $("#setupBanner").hidden = false;
    throw new Error("Capo Invoice: config.js belum diisi");
  }
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
}

let rows = previewOn ? previewPack().rows.map(r => ({ ...r, payments: (r.payments || []).slice() })) : [];
let loaded = false;
let lane = "bad";
let month = (previewOn && previewPack().month) || lsGet("capo.month") || "";
let current = null;
let editingPay = null;

function newId() {
  return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2);
}
function visible() {
  const all = rows.map(L.calc);
  return month === OPEN ? all.filter(r => r.sisa > 0) : all.filter(r => r.bulan === month);
}
function months() {
  const set = new Set(rows.map(r => r.bulan).filter(Boolean));
  set.add(L.monthKey());
  return [...set].sort().reverse();
}

/* ---------- data ---------- */
async function load() {
  if (previewOn) {
    loaded = true;
    if (current) current = rows.find(r => r.id === current.id) || null;
    render();
    return;
  }
  const { data, error } = await sb.from("invoices").select("*, payments(*)").order("tanggal", { ascending: true });
  if (error) {
    $("#loadErr").textContent = "Gagal memuat data: " + error.message;
    $("#loadErr").hidden = false;
    loaded = true;
    render();
    return;
  }
  $("#loadErr").hidden = true;
  rows = data.map(r => ({ ...r, payments: (r.payments || []).sort((a, b) => (a.created_at > b.created_at ? 1 : -1)) }));
  loaded = true;
  if (current) current = rows.find(r => r.id === current.id) || null;
  render();
}

/* ---------- render ---------- */
function renderMonths() {
  const ms = months();
  if (month !== OPEN && (!month || !ms.includes(month))) {
    month = ms.find(m => rows.some(r => r.bulan === m)) || ms[0];
  }
  $("#month").innerHTML =
    `<option value="${OPEN}" ${month === OPEN ? "selected" : ""}>Semua piutang (semua bulan)</option>` +
    ms.map(m => `<option value="${m}" ${m === month ? "selected" : ""}>${esc(L.monthName(m))}</option>`).join("");
}

function moneyCell(n, cls) {
  return `<td class="r num${cls || ""}">${L.fmt(n)}</td>`;
}
function statusHtml(r) {
  const p = r.total ? Math.round(r.paid / r.total * 100) : 0;
  const label = r.status === "warn" ? "DP " + p + "%" : STATUS[r.status];
  const bar = r.status === "warn" ? `<div class="bar"><i style="width:${p}%"></i></div>` : "";
  return `<span class="pill ${r.status}">${label}</span>${bar}`;
}
function flagHtml(r) {
  return L.issues(r).map(x => `<div class="flag">⚠ ${esc(x)}</div>`).join("");
}

function render() {
  renderMonths();
  const isOpen = month === OPEN;
  if (isOpen && lane === "good") lane = "bad";
  const list = visible();
  const T = L.sumOf(list);
  const jasa = L.jasaPasangSummary(rows, month);
  const pct = T.total ? T.margin / T.total * 100 : 0;
  const pctText = pct.toLocaleString("id-ID", { maximumFractionDigits: 1 }) + "% dari tagihan";
  $("#sub").textContent = isOpen
    ? `Semua invoice yang belum lunas · ${list.length} invoice`
    : `${L.monthName(month)} · ${list.length} invoice`;
  $("#stripNote").hidden = !isOpen;
  $("#stripNote").textContent = isOpen
    ? "Kartu total jasa pasang menjumlahkan seluruh invoice di semua bulan. Kartu lain mengikuti invoice yang belum lunas."
    : "";

  const cards = [
    ["Total tagihan", L.short(T.total), L.fmt(T.total), ""],
    ["Sudah masuk", L.short(T.paid), T.total ? Math.round(T.paid / T.total * 100) + "% dari tagihan" : "–", ""],
    ["Sisa piutang", L.short(T.sisa), L.fmt(T.sisa), ""],
    ["Total PO", L.short(T.po), L.fmt(T.po), ""],
    ["Biaya kirim", L.short(T.biaya_kirim), L.fmt(T.biaya_kirim), ""],
    ["Biaya lain", L.short(T.biaya_lain), L.fmt(T.biaya_lain), ""],
    ["Total jasa pasang", L.short(jasa.total), (L.short(jasa.total) === L.fmt(jasa.total) ? "" : L.fmt(jasa.total) + " · ") + (isOpen ? "semua bulan" : L.monthName(month)), "jasa"],
    ["Margin bersih", L.short(T.margin), pctText, L.toCents(T.margin) < 0 ? "neg" : "hl"]
  ];
  $("#strip").innerHTML = cards.map(([l, v, s, cls]) =>
    `<div class="${cls}"><span class="lbl">${l}</span><span class="v">${v}</span><span class="s">${s}</span></div>`).join("");

  const g = { bad: [], warn: [], good: [] };
  list.forEach(r => g[r.status].push(r));
  const laneKeys = isOpen ? ["bad", "warn"] : ["bad", "warn", "good"];
  $("#lanes").className = "lanes" + (isOpen ? " two-only" : "");
  $("#lanes").innerHTML = laneKeys.map(k => {
    const sum = k === "good" ? g[k].reduce((a, r) => a + r.total, 0) : g[k].reduce((a, r) => a + r.sisa, 0);
    return `<button type="button" class="lane ${k}" data-lane="${k}" aria-pressed="${lane === k}">
      <span class="lbl">${STATUS[k]} · ${g[k].length} invoice</span>
      <span class="v">${L.fmt(sum)}</span>
      <span class="muted" style="font-size:13px">${k === "good" ? "nilai invoice lunas" : "sisa yang harus ditagih"}</span></button>`;
  }).join("");

  const items = g[lane].slice().sort((a, b) => lane === "good" ? b.total - a.total : b.sisa - a.sisa);
  const cols = isOpen ? 11 : 10;
  $("#tbl thead").innerHTML = `<tr>
    <th>Customer</th>${isOpen ? "<th>Bulan</th>" : ""}
    <th class="r">Tagihan</th><th class="r">Sudah bayar</th><th class="r">Sisa</th>
    <th class="r">PO</th><th class="r">Kirim</th><th class="r">Lain</th><th class="r">Pasang</th>
    <th class="r">Margin bersih</th><th>Status</th></tr>`;
  if (!items.length) {
    const failed = !$("#loadErr").hidden && !rows.length;
    const empty = !loaded ? "Memuat data…" : failed ? "Data belum bisa dimuat." : rows.length ? "Tidak ada invoice di status ini." : "Belum ada invoice. Klik <b>+ Invoice baru</b> untuk mulai.";
    $("#tbl tbody").innerHTML = `<tr><td colspan="${cols}" class="empty">${empty}</td></tr>`;
    $("#tbl tfoot").innerHTML = "";
    $("#cards").innerHTML = `<div class="invcard totalcard"><div class="empty">${empty}</div></div>`;
  } else {
    $("#tbl tbody").innerHTML = items.map(r => `<tr class="click" data-id="${esc(r.id)}" tabindex="0">
      <td><div class="custname">${esc(r.customer)}</div><div class="inv">${esc(r.inv)}</div>${flagHtml(r)}</td>
      ${isOpen ? `<td>${esc(L.monthName(r.bulan))}</td>` : ""}
      ${moneyCell(r.total)}${moneyCell(r.paid)}${moneyCell(r.sisa)}
      ${moneyCell(r.po)}${moneyCell(r.biaya_kirim)}${moneyCell(r.biaya_lain)}${moneyCell(r.jasa_pasang)}
      ${moneyCell(r.margin, L.toCents(r.margin) < 0 ? " neg" : "")}
      <td>${statusHtml(r)}</td></tr>`).join("");
    const s = L.sumOf(items);
    $("#tbl tfoot").innerHTML = `<tr><td>${items.length} invoice</td>${isOpen ? "<td></td>" : ""}
      ${moneyCell(s.total)}${moneyCell(s.paid)}${moneyCell(s.sisa)}
      ${moneyCell(s.po)}${moneyCell(s.biaya_kirim)}${moneyCell(s.biaya_lain)}${moneyCell(s.jasa_pasang)}
      ${moneyCell(s.margin, L.toCents(s.margin) < 0 ? " neg" : "")}<td></td></tr>`;
    $("#cards").innerHTML = items.map(r => `<button type="button" class="invcard" data-id="${esc(r.id)}">
      <div><div class="custname">${esc(r.customer)}</div><div class="inv">${esc(r.inv)}${isOpen ? " · " + esc(L.monthName(r.bulan)) : ""}</div>${flagHtml(r)}</div>
      <div class="metrics">
        <div><span>Tagihan</span><b>${L.fmt(r.total)}</b></div>
        <div><span>Sudah bayar</span><b>${L.fmt(r.paid)}</b></div>
        <div><span>Sisa</span><b class="num ${r.sisa > 0 ? "due" : "ok"}">${L.fmt(r.sisa)}</b></div>
        <div><span>PO</span><b class="num">${L.fmt(r.po)}</b></div>
        <div><span>Kirim</span><b class="num">${L.fmt(r.biaya_kirim)}</b></div>
        <div><span>Lain</span><b class="num">${L.fmt(r.biaya_lain)}</b></div>
        <div><span>Jasa pasang</span><b class="num">${L.fmt(r.jasa_pasang)}</b></div>
        <div><span>Margin bersih</span><b class="num${L.toCents(r.margin) < 0 ? " neg" : ""}">${L.fmt(r.margin)}</b></div>
      </div>
      <div class="cardfoot">${statusHtml(r)}</div>
    </button>`).join("") + `<div class="invcard totalcard"><div class="custname">${items.length} invoice</div>
      <div class="metrics">
        <div><span>Tagihan</span><b class="num">${L.fmt(s.total)}</b></div>
        <div><span>Sisa</span><b class="num">${L.fmt(s.sisa)}</b></div>
        <div><span>Jasa pasang</span><b class="num">${L.fmt(s.jasa_pasang)}</b></div>
        <div><span>Margin bersih</span><b class="num${L.toCents(s.margin) < 0 ? " neg" : ""}">${L.fmt(s.margin)}</b></div>
      </div></div>`;
  }

  const byC = {};
  list.filter(r => r.sisa > 0).forEach(r => {
    const k = r.customer.trim().toUpperCase();
    (byC[k] = byC[k] || { n: r.customer, s: 0, c: 0 });
    byC[k].s += r.sisa; byC[k].c++;
  });
  const top = Object.values(byC).sort((a, b) => b.s - a.s).slice(0, 8);
  $("#cust").innerHTML = top.length
    ? top.map(c => `<div class="custrow"><span>${esc(c.n)} <span class="muted">· ${c.c} invoice</span></span><span class="num">${L.fmt(c.s)}</span></div>`).join("")
    : `<p class="muted" style="margin:0">Tidak ada piutang.</p>`;

  const checks = list.flatMap(r => L.issues(r).map(x =>
    `<li><b>${esc(r.customer)}</b> <span class="inv">${esc(r.inv)}</span> — ${esc(x)}</li>`));
  $("#checks").innerHTML = checks.length ? `<ul>${checks.join("")}</ul>` : `<p class="muted" style="margin:0">Semua data rapi.</p>`;
  $("#custList").innerHTML = [...new Set(rows.map(r => r.customer))].sort().map(c => `<option value="${esc(c)}">`).join("");
}

/* ---------- invoice form ---------- */
const dInv = $("#dlgInv");
function fieldMoney(sel) { return L.readMoneyInput($(sel).value); }
function line(label, value, cls) {
  return `<div class="line${cls ? " " + cls : ""}"><span>${label}</span><b class="num">${L.fmt(value)}</b></div>`;
}
function invCalc() {
  const total = fieldMoney("#fTotal");
  const po = fieldMoney("#fPo");
  const kirim = fieldMoney("#fKirim");
  const lain = fieldMoney("#fLain");
  const pasang = fieldMoney("#fPasang");
  if ([total, po, kirim, lain, pasang].some(x => !x.ok)) {
    $("#invCalc").innerHTML = `<span class="num neg">Nominal tidak boleh negatif.</span>`;
    return;
  }
  const margin = total.value - po.value - kirim.value - lain.value - pasang.value;
  const pct = total.value ? margin / total.value * 100 : 0;
  const poLabel = String($("#fPo").value || "").trim() ? "Total PO" : "Total PO · belum diisi";
  $("#invCalc").innerHTML = [
    line("Total tagihan", total.value),
    line(poLabel, po.value),
    line("Biaya kirim", kirim.value),
    line("Biaya lain-lain", lain.value),
    line("Jasa pasang", pasang.value),
    `<div class="line total"><span>Margin bersih</span><b class="num${L.toCents(margin) < 0 ? " neg" : ""}">${L.fmt(margin)}</b></div>`,
    total.value ? `<div class="muted">${pct.toLocaleString("id-ID", { maximumFractionDigits: 1 })}% dari tagihan</div>` : ""
  ].join("");
}
function formatRpField(el) {
  const read = L.readMoneyInput(el.value);
  if (!read.ok) return;
  if (el.dataset.rp === "optional" && !String(el.value || "").trim()) return;
  if (el.dataset.rp === "pay" && !String(el.value || "").trim()) return;
  el.value = L.formatMoneyInput(read.value);
}
function openInv(r) {
  current = r || null;
  $("#invTitle").textContent = r ? "Edit invoice" : "Invoice baru";
  $("#fNo").value = r ? r.inv : "";
  $("#fDate").value = (r && r.tanggal) || L.today();
  $("#fMonth").value = (r && r.bulan) || (month !== OPEN && month) || L.today().slice(0, 7);
  $("#fCust").value = (r && r.customer) || "";
  $("#fTotal").value = r ? L.formatMoneyInput(r.total) : "";
  $("#fPo").value = r && L.money(r.po) ? L.formatMoneyInput(r.po) : "";
  $("#fKirim").value = L.formatMoneyInput(r ? r.biaya_kirim : 0);
  $("#fLain").value = L.formatMoneyInput(r ? r.biaya_lain : 0);
  $("#fPasang").value = L.formatMoneyInput(r ? r.jasa_pasang : 0);
  $("#fNote").value = (r && r.catatan) || "";
  const del = $("#btnDel");
  del.hidden = !r; del.textContent = "Hapus invoice"; del.dataset.armed = "";
  $("#invErr").textContent = "";
  invCalc();
  dInv.showModal();
}
function collectInvoice() {
  const no = $("#fNo").value.trim().toUpperCase();
  const customer = $("#fCust").value.trim();
  const total = fieldMoney("#fTotal");
  const po = fieldMoney("#fPo");
  const kirim = fieldMoney("#fKirim");
  const lain = fieldMoney("#fLain");
  const pasang = fieldMoney("#fPasang");
  if (!no || !customer) return { error: "Nomor invoice dan customer wajib diisi." };
  if (!total.ok) return { error: "Total tagihan tidak boleh negatif." };
  if (!(total.value > 0)) return { error: "Total tagihan wajib lebih dari 0." };
  if (!po.ok) return { error: "Total PO tidak boleh negatif." };
  if (!kirim.ok) return { error: "Biaya kirim tidak boleh negatif." };
  if (!lain.ok) return { error: "Biaya lain-lain tidak boleh negatif." };
  if (!pasang.ok) return { error: "Jasa pasang tidak boleh negatif." };
  if (!$("#fDate").value || !$("#fMonth").value) return { error: "Tanggal dan bulan laporan wajib diisi." };
  return {
    body: {
      inv: no,
      tanggal: $("#fDate").value,
      bulan: $("#fMonth").value,
      customer,
      total: total.value,
      po: po.value,
      biaya_kirim: kirim.value,
      biaya_lain: lain.value,
      jasa_pasang: pasang.value,
      catatan: $("#fNote").value.trim()
    }
  };
}

document.querySelectorAll("[data-rp]").forEach(el => {
  el.addEventListener("input", () => {
    if (el.closest("#fInv")) invCalc();
    if (el.id === "pAmt") refreshPayHint();
  });
  el.addEventListener("blur", () => {
    formatRpField(el);
    if (el.closest("#fInv")) invCalc();
    if (el.id === "pAmt") refreshPayHint();
  });
});
$("#fDate").addEventListener("change", () => { if (!current) $("#fMonth").value = $("#fDate").value.slice(0, 7); });

$("#fInv").addEventListener("submit", async e => {
  e.preventDefault();
  const got = collectInvoice();
  if (got.error) { $("#invErr").textContent = got.error; return; }
  const btn = $("#btnSaveInv");
  btn.disabled = true;
  let error = null;
  if (previewOn) {
    if (current) Object.assign(current, got.body);
    else rows.push({ id: newId(), payments: [], ...got.body });
  } else {
    const res = current
      ? await sb.from("invoices").update(got.body).eq("id", current.id)
      : await sb.from("invoices").insert(got.body);
    error = res.error;
  }
  btn.disabled = false;
  if (error) {
    $("#invErr").textContent = error.code === "23505"
      ? "Nomor invoice ini sudah ada. Buka invoice lama untuk edit."
      : error.code === "23514"
        ? "Nominal tidak valid. Biaya tidak boleh negatif."
        : "Gagal menyimpan: " + error.message;
    return;
  }
  if (month !== OPEN) { month = got.body.bulan; lsSet("capo.month", month); }
  dInv.close();
  await load();
});

$("#btnDel").addEventListener("click", async () => {
  const b = $("#btnDel");
  if (!current) return;
  if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Klik lagi untuk hapus"; return; }
  if (previewOn) {
    rows = rows.filter(r => r.id !== current.id);
    current = null;
    dInv.close();
    render();
    return;
  }
  const { error } = await sb.from("invoices").delete().eq("id", current.id);
  if (error) { $("#invErr").textContent = "Gagal menghapus: " + error.message; return; }
  current = null;
  dInv.close();
  await load();
});

/* ---------- detail + payments ---------- */
const dDet = $("#dlgDet");
function renderDetail(c) {
  $("#dCalc").innerHTML = [
    line("Total tagihan", c.total),
    line("Sudah bayar", c.paid),
    `<div class="line"><span>Sisa</span><b class="num ${c.sisa > 0 ? "due" : "ok"}">${L.fmt(c.sisa)}</b></div>`,
    line("Total PO", c.po),
    line("Biaya kirim", c.biaya_kirim),
    line("Biaya lain-lain", c.biaya_lain),
    line("Jasa pasang", c.jasa_pasang),
    `<div class="line total"><span>Margin bersih</span><b class="num${L.toCents(c.margin) < 0 ? " neg" : ""}">${L.fmt(c.margin)}</b></div>`
  ].join("");
}
function renderPays() {
  const list = (current && current.payments) || [];
  $("#dPays").innerHTML = list.length
    ? list.map(p => `<div class="payitem${editingPay && String(editingPay) === String(p.id) ? " editing" : ""}">
        <div class="paymeta"><div class="num">${L.fmt(p.nominal)}</div><div class="muted">${esc(p.tanggal || "tanpa tanggal")}${p.ket ? " · " + esc(p.ket) : ""}</div></div>
        <div class="payactions">
          <button type="button" class="btn small" data-editpay="${esc(p.id)}">Edit</button>
          <button type="button" class="btn small danger" data-delpay="${esc(p.id)}">Hapus</button>
        </div>
      </div>`).join("")
    : `<span class="muted">Belum ada pembayaran.</span>`;
}
function resetPayForm() {
  editingPay = null;
  $("#payTitle").textContent = "Catat pembayaran";
  $("#pAmt").value = "";
  $("#pDate").value = L.today();
  $("#pNote").value = "";
  $("#btnSavePay").textContent = "Simpan pembayaran";
  $("#btnCancelPay").hidden = true;
  $("#payErr").textContent = "";
  refreshPayHint();
}
function refreshPayHint() {
  if (!current) { $("#payRoom").textContent = ""; return; }
  const room = L.payRoom(current, editingPay);
  const editNote = editingPay ? " Nominal yang sedang diedit tidak dihitung terpakai." : "";
  $("#payRoom").textContent = (room > 0 ? `Sisa yang bisa dicatat: ${L.fmt(room)}.` : "Tidak ada sisa tagihan.") + editNote;
  const raw = String($("#pAmt").value || "").trim();
  if (!raw) { $("#payErr").textContent = ""; return; }
  const read = L.readMoneyInput(raw);
  if (!read.ok || !(read.value > 0)) {
    $("#payErr").textContent = "Nominal pembayaran harus lebih dari 0.";
    return;
  }
  const check = L.validatePayment(current, read.value, editingPay);
  $("#payErr").textContent = check.ok ? "" : check.error;
}
function openDet(id) {
  const r = rows.find(x => String(x.id) === String(id));
  if (!r) return;
  current = r;
  $("#dInv").textContent = r.inv + (r.tanggal ? " · " + r.tanggal : "");
  $("#dCust").textContent = r.customer;
  renderDetail(L.calc(r));
  resetPayForm();
  renderPays();
  if (!dDet.open) dDet.showModal();
}
function startEditPay(id) {
  const p = ((current && current.payments) || []).find(x => String(x.id) === String(id));
  if (!p) return;
  editingPay = p.id;
  $("#payTitle").textContent = "Edit pembayaran";
  $("#pAmt").value = L.formatMoneyInput(p.nominal);
  $("#pDate").value = p.tanggal || L.today();
  $("#pNote").value = p.ket || "";
  $("#btnSavePay").textContent = "Simpan perubahan";
  $("#btnCancelPay").hidden = false;
  renderPays();
  refreshPayHint();
  $("#pAmt").focus();
}

$("#btnFull").addEventListener("click", () => {
  if (!current) return;
  const room = L.payRoom(current, editingPay);
  if (!(room > 0)) { $("#payErr").textContent = "Tidak ada sisa tagihan."; return; }
  $("#pAmt").value = L.formatMoneyInput(room);
  if (!$("#pNote").value) $("#pNote").value = "Pelunasan";
  refreshPayHint();
});
$("#btnCancelPay").addEventListener("click", () => { resetPayForm(); renderPays(); });
$("#btnEdit").addEventListener("click", () => { const r = current; dDet.close(); openInv(r); });

$("#fPay").addEventListener("submit", async e => {
  e.preventDefault();
  if (!current) return;
  const read = L.readMoneyInput($("#pAmt").value);
  if (!read.ok || !(read.value > 0)) { $("#payErr").textContent = "Nominal pembayaran harus lebih dari 0."; return; }
  const check = L.validatePayment(current, read.value, editingPay);
  if (!check.ok) { $("#payErr").textContent = check.error; return; }
  const body = { nominal: read.value, tanggal: $("#pDate").value || null, ket: $("#pNote").value.trim() };
  const btn = $("#btnSavePay");
  btn.disabled = true;
  const invoiceId = current.id;
  let error = null;
  if (previewOn) {
    if (editingPay) {
      const p = (current.payments || []).find(x => String(x.id) === String(editingPay));
      if (!p) error = { message: "Pembayaran tidak ditemukan." };
      else Object.assign(p, body);
    } else {
      current.payments = current.payments || [];
      current.payments.push({ id: newId(), invoice_id: current.id, created_at: new Date().toISOString(), ...body });
    }
  } else if (editingPay) {
    const res = await sb.from("payments").update(body).eq("id", editingPay).eq("invoice_id", current.id).select("id");
    error = res.error || ((!res.data || !res.data.length) ? { message: "Pembayaran tidak ditemukan." } : null);
  } else {
    const res = await sb.from("payments").insert({ ...body, invoice_id: current.id });
    error = res.error;
  }
  btn.disabled = false;
  if (error) { $("#payErr").textContent = "Gagal menyimpan pembayaran: " + error.message; return; }
  editingPay = null;
  await load();
  openDet(invoiceId);
});

$("#dPays").addEventListener("click", async e => {
  const edit = e.target.closest("[data-editpay]");
  if (edit) { startEditPay(edit.dataset.editpay); return; }
  const b = e.target.closest("[data-delpay]");
  if (!b || !current) return;
  if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Yakin?"; return; }
  const id = b.dataset.delpay;
  const invoiceId = current.id;
  let error = null;
  if (previewOn) current.payments = (current.payments || []).filter(p => String(p.id) !== String(id));
  else ({ error } = await sb.from("payments").delete().eq("id", id).eq("invoice_id", current.id));
  if (error) { $("#payErr").textContent = "Gagal menghapus: " + error.message; return; }
  await load();
  openDet(invoiceId);
});

/* ---------- CSV ---------- */
$("#btnCsv").addEventListener("click", () => {
  const blob = new Blob(["\uFEFF" + L.csvFor(visible())], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `capo-invoice-${month === OPEN ? "semua-piutang" : month}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

/* ---------- wiring ---------- */
document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
$("#lanes").addEventListener("click", e => { const b = e.target.closest("[data-lane]"); if (b) { lane = b.dataset.lane; render(); } });
function openFrom(e) {
  const t = e.target.closest("[data-id]");
  if (t) openDet(t.dataset.id);
}
$("#tbl").addEventListener("click", openFrom);
$("#cards").addEventListener("click", openFrom);
$("#tbl").addEventListener("keydown", e => {
  const t = e.target.closest("tr[data-id]");
  if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openDet(t.dataset.id); }
});
$("#month").addEventListener("change", e => { month = e.target.value; lsSet("capo.month", month); render(); });
$("#btnNew").addEventListener("click", () => openInv(null));
window.addEventListener("focus", () => { if (loaded && !dInv.open && !dDet.open) load(); });

/* ---------- auth ---------- */
$("#loginView").addEventListener("submit", async e => {
  e.preventDefault();
  if (!sb) return;
  $("#lBtn").disabled = true; $("#lErr").textContent = "";
  const { error } = await sb.auth.signInWithPassword({ email: $("#lEmail").value.trim(), password: $("#lPass").value });
  $("#lBtn").disabled = false;
  if (error) $("#lErr").textContent = "Email atau password salah.";
});
$("#btnLogout").addEventListener("click", () => { if (sb) sb.auth.signOut(); });

function showSession(session) {
  const inApp = !!session;
  $("#loginView").hidden = inApp;
  $("#appView").hidden = !inApp;
  if (inApp) {
    $("#who").textContent = session.user.email;
    render();
    load();
  } else {
    rows = []; loaded = false;
  }
}

if (previewOn) {
  loaded = true;
  $("#loginView").hidden = true;
  $("#appView").hidden = false;
  $("#who").textContent = "Pratinjau lokal";
  $("#btnLogout").hidden = true;
  render();
} else {
  sb.auth.getSession().then(({ data }) => showSession(data.session));
  sb.auth.onAuthStateChange((evt, session) => { if (evt === "SIGNED_IN" || evt === "SIGNED_OUT") showSession(session); });
}
