// Perhitungan murni Capo Invoice. Dipakai app.js dan tes, tanpa DOM.
(function (root, factory) {
  const api = factory();
  if (root) root.CapoLogic = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  const OPEN = "__open";
  const STATUS = { bad: "Belum bayar", warn: "Baru DP / sebagian", good: "Lunas" };
  const INV_RE = /^INV\/\d{4}\/\d{4}\/BNSM\/\d{4}$/;
  const CSV_HEAD = [
    "No Invoice", "Tanggal", "Bulan", "Customer", "Total Tagihan", "Sudah Bayar", "Sisa",
    "Total PO", "Biaya Kirim", "Biaya Lain", "Jasa Pasang", "Margin Bersih", "Status", "Catatan"
  ];

  // null/undefined/"" jadi 0. Angka dan string numeric Postgres ("1500.00") diterima.
  function money(v) {
    if (v === null || v === undefined || v === "") return 0;
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    const s = String(v).trim().replace(/\s/g, "").replace(",", ".");
    if (!s) return 0;
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function toCents(v) {
    return Math.round(money(v) * 100);
  }

  function fmt(n) {
    return "Rp " + Math.round(money(n)).toLocaleString("id-ID");
  }

  function short(n) {
    const v = money(n);
    const a = Math.abs(v);
    if (a >= 1e9) return "Rp " + (v / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 2 }) + " M";
    if (a >= 1e6) return "Rp " + (v / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt";
    return fmt(v);
  }

  function parseRp(s) {
    const d = String(s || "").replace(/,\d{1,2}$/, "").replace(/[^\d]/g, "");
    return d ? parseInt(d, 10) : 0;
  }

  // Input form: kosong = 0. Tanda minus ditolak, bukan diubah diam-diam jadi positif.
  function readMoneyInput(raw) {
    const text = String(raw ?? "").trim();
    if (!text) return { ok: true, value: 0 };
    if (/[-−]/.test(text)) return { ok: false, value: 0 };
    const value = parseRp(text);
    if (!Number.isFinite(value) || value < 0) return { ok: false, value: 0 };
    return { ok: true, value };
  }

  function formatMoneyInput(n) {
    return Math.max(0, Math.round(money(n))).toLocaleString("id-ID");
  }

  // Tanggal kalender WIB. Jangan pakai toISOString(): itu UTC dan mundur 1 hari pada 00.00–07.00 WIB.
  function today(now) {
    const date = now instanceof Date ? now : new Date(now == null ? Date.now() : now);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const get = type => parts.find(p => p.type === type).value;
    return get("year") + "-" + get("month") + "-" + get("day");
  }

  function monthKey(now) {
    return today(now).slice(0, 7);
  }

  function monthName(m) {
    if (!m || String(m).length < 7) return String(m || "");
    const [y, mm] = String(m).split("-");
    const name = MONTHS[+mm - 1];
    return name ? name + " " + y : String(m);
  }

  // Margin bersih = total − PO − biaya kirim − biaya lain − jasa pasang.
  function calc(r) {
    const src = r || {};
    const pays = src.payments || [];
    const paid = pays.reduce((a, p) => a + money(p && p.nominal), 0);
    const total = money(src.total);
    const po = money(src.po);
    const biaya_kirim = money(src.biaya_kirim);
    const biaya_lain = money(src.biaya_lain);
    const jasa_pasang = money(src.jasa_pasang);
    const sisa = Math.max(total - paid, 0);
    const status = paid <= 0 ? "bad" : sisa <= 0 ? "good" : "warn";
    const margin = total - po - biaya_kirim - biaya_lain - jasa_pasang;
    return {
      ...src,
      paid, total, po, biaya_kirim, biaya_lain, jasa_pasang,
      sisa, margin, status
    };
  }

  function sumOf(list) {
    return (list || []).reduce((a, raw) => {
      const r = calc(raw);
      a.total += r.total;
      a.paid += r.paid;
      a.sisa += r.sisa;
      a.po += r.po;
      a.biaya_kirim += r.biaya_kirim;
      a.biaya_lain += r.biaya_lain;
      a.jasa_pasang += r.jasa_pasang;
      a.margin += r.margin;
      a.count += 1;
      return a;
    }, { total: 0, paid: 0, sisa: 0, po: 0, biaya_kirim: 0, biaya_lain: 0, jasa_pasang: 0, margin: 0, count: 0 });
  }

  // Seluruh invoice pada bulan yang dipilih. Mode semua piutang = semua bulan, bukan hanya yang belum lunas.
  function jasaPasangScope(rows, month) {
    const all = rows || [];
    return month === OPEN ? all.slice() : all.filter(r => r && r.bulan === month);
  }

  function jasaPasangSummary(rows, month) {
    const list = jasaPasangScope(rows, month);
    const total = list.reduce((a, r) => a + money(r && r.jasa_pasang), 0);
    const withFee = list.reduce((a, r) => a + (money(r && r.jasa_pasang) > 0 ? 1 : 0), 0);
    return { total, invoices: list.length, withFee };
  }

  // Sisa tagihan yang masih boleh dibayar. Saat edit, nominal lama dikeluarkan dulu.
  function payRoom(invoice, excludeId) {
    const c = calc(invoice);
    let paid = c.paid;
    if (excludeId != null && excludeId !== "") {
      const old = (c.payments || []).find(p => p && String(p.id) === String(excludeId));
      paid -= old ? money(old.nominal) : 0;
    }
    return c.total - paid;
  }

  function validatePayment(invoice, amount, excludeId) {
    const amt = money(amount);
    const room = payRoom(invoice, excludeId);
    if (!(amt > 0)) return { ok: false, room, error: "Nominal pembayaran harus lebih dari 0." };
    if (toCents(amt) > toCents(room)) {
      return {
        ok: false,
        room,
        error: "Nominal melebihi sisa tagihan (" + fmt(Math.max(room, 0)) + ")."
      };
    }
    return { ok: true, room, amount: amt };
  }

  function issues(r) {
    const c = calc(r);
    const out = [];
    if (!c.po) out.push("total PO belum diisi");
    if (!INV_RE.test(c.inv || "")) out.push("format nomor invoice tidak standar");
    if (toCents(c.margin) < 0) out.push("margin bersih negatif (rugi)");
    else if (toCents(c.po) > toCents(c.total)) out.push("PO lebih besar dari tagihan (rugi)");
    if (c.catatan) out.push(String(c.catatan));
    return out;
  }

  function csvQuote(v) {
    return '"' + String(v ?? "").replace(/"/g, '""') + '"';
  }

  function csvFor(list) {
    const lines = [CSV_HEAD.map(csvQuote).join(",")];
    (list || []).forEach(raw => {
      const r = calc(raw);
      lines.push([
        r.inv, r.tanggal, r.bulan, r.customer, r.total, r.paid, r.sisa, r.po,
        r.biaya_kirim, r.biaya_lain, r.jasa_pasang, r.margin, STATUS[r.status], r.catatan
      ].map(csvQuote).join(","));
    });
    return lines.join("\r\n");
  }

  return {
    MONTHS, OPEN, STATUS, INV_RE, CSV_HEAD,
    money, toCents, fmt, short, parseRp, readMoneyInput, formatMoneyInput,
    today, monthKey, monthName, calc, sumOf, jasaPasangScope, jasaPasangSummary,
    payRoom, validatePayment, issues, csvFor
  };
});
