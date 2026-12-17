import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const L = require("../logic.js");

test("uang null, undefined, dan string numeric Postgres jadi angka", () => {
  assert.equal(L.money(null), 0);
  assert.equal(L.money(undefined), 0);
  assert.equal(L.money(""), 0);
  assert.equal(L.money("0.00"), 0);
  assert.equal(L.money("1500000.50"), 1500000.5);
  assert.equal(L.money(2500), 2500);
  assert.equal(L.money("bukan"), 0);
});

test("input Rupiah: pemisah ribuan diterima, minus ditolak, kosong = 0", () => {
  assert.deepEqual(L.readMoneyInput(""), { ok: true, value: 0 });
  assert.deepEqual(L.readMoneyInput("   "), { ok: true, value: 0 });
  assert.deepEqual(L.readMoneyInput("0"), { ok: true, value: 0 });
  assert.equal(L.readMoneyInput("1.250.000").value, 1250000);
  assert.equal(L.readMoneyInput("Rp 7.919.480").value, 7919480);
  assert.equal(L.readMoneyInput("-1").ok, false);
  assert.equal(L.readMoneyInput("−500").ok, false);
  assert.equal(L.formatMoneyInput(1250000), "1.250.000");
  assert.equal(L.formatMoneyInput(null), "0");
});

test("margin bersih mengurangi kirim, lain, dan jasa pasang", () => {
  const c = L.calc({
    total: 10000000,
    po: 4000000,
    biaya_kirim: "150000.00",
    biaya_lain: null,
    jasa_pasang: undefined,
    payments: [{ nominal: "2000000.00" }]
  });
  assert.equal(c.biaya_kirim, 150000);
  assert.equal(c.biaya_lain, 0);
  assert.equal(c.jasa_pasang, 0);
  assert.equal(c.paid, 2000000);
  assert.equal(c.sisa, 8000000);
  assert.equal(c.status, "warn");
  assert.equal(c.margin, 10000000 - 4000000 - 150000 - 0 - 0);

  const full = L.calc({
    total: "10000000",
    po: 4000000,
    biaya_kirim: 150000,
    biaya_lain: 50000,
    jasa_pasang: "500000.00",
    payments: []
  });
  assert.equal(full.margin, 5300000);
  assert.equal(full.status, "bad");
});

test("invoice lama tanpa kolom biaya tetap margin = tagihan − PO", () => {
  const c = L.calc({ total: 7919480, po: 4419602, payments: [{ nominal: 7919480 }] });
  assert.equal(c.margin, 7919480 - 4419602);
  assert.equal(c.biaya_kirim, 0);
  assert.equal(c.biaya_lain, 0);
  assert.equal(c.jasa_pasang, 0);
  assert.equal(c.status, "good");
  assert.equal(c.sisa, 0);
});

test("jumlah kartu sama dengan jumlah margin per invoice", () => {
  const rows = [
    { total: 1000, po: 400, biaya_kirim: 10, biaya_lain: 20, jasa_pasang: 30, payments: [] },
    { total: 500, po: 100, biaya_kirim: null, biaya_lain: undefined, jasa_pasang: "5.00", payments: [{ nominal: 500 }] }
  ];
  const s = L.sumOf(rows);
  assert.equal(s.margin, s.total - s.po - s.biaya_kirim - s.biaya_lain - s.jasa_pasang);
  assert.equal(s.margin, (1000 - 400 - 10 - 20 - 30) + (500 - 100 - 0 - 0 - 5));
  assert.equal(s.jasa_pasang, 35);
});

test("jasa pasang bulanan dan semua bulan", () => {
  const rows = [
    { bulan: "2026-09", jasa_pasang: 500000 },
    { bulan: "2026-09", jasa_pasang: null },
    { bulan: "2026-10", jasa_pasang: "250000.00" },
    { bulan: "2026-10", jasa_pasang: 0 }
  ];
  const sept = L.jasaPasangSummary(rows, "2026-09");
  assert.equal(sept.total, 500000);
  assert.equal(sept.invoices, 2);
  assert.equal(sept.withFee, 1);
  const all = L.jasaPasangSummary(rows, L.OPEN);
  assert.equal(all.total, 750000);
  assert.equal(all.invoices, 4);
  assert.equal(all.withFee, 2);
});

test("margin negatif masuk daftar perlu dicek, data lama yang sehat tidak", () => {
  const rugi = L.issues({
    inv: "INV/2026/0109/BNSM/0250",
    total: 1000000,
    po: 900000,
    biaya_kirim: 0,
    biaya_lain: 0,
    jasa_pasang: 200000,
    catatan: ""
  });
  assert.ok(rugi.includes("margin bersih negatif (rugi)"));

  const sehat = L.issues({
    inv: "INV/2026/0109/BNSM/0249",
    total: 10000000,
    po: 4000000,
    biaya_kirim: 0,
    biaya_lain: 0,
    jasa_pasang: 0,
    catatan: ""
  });
  assert.equal(sehat.length, 0);

  const lama = L.issues({
    inv: "INV/2026/0109/BNSM/0249",
    total: 7919480,
    po: 4419602,
    catatan: "cek ulang"
  });
  assert.equal(lama.includes("margin bersih negatif (rugi)"), false);
  assert.ok(lama.includes("cek ulang"));
});

test("edit pembayaran mengeluarkan nominal lama dari sisa tagihan", () => {
  const inv = {
    total: 1000000,
    payments: [
      { id: "a", nominal: 400000 },
      { id: "b", nominal: 250000 }
    ]
  };
  assert.equal(L.payRoom(inv, null), 350000);
  assert.equal(L.payRoom(inv, "a"), 750000);
  assert.equal(L.validatePayment(inv, 350000, null).ok, true);
  assert.equal(L.validatePayment(inv, 350001, null).ok, false);
  assert.equal(L.validatePayment(inv, 750000, "a").ok, true);
  assert.equal(L.validatePayment(inv, 750001, "a").ok, false);
  assert.equal(L.validatePayment(inv, 0, "a").ok, false);
  assert.equal(L.validatePayment(inv, -10, null).ok, false);
  assert.match(L.validatePayment(inv, 800000, "a").error, /melebihi sisa tagihan/);
});

test("invoice yang sudah kepeleset bayar tetap membatasi nominal edit", () => {
  const inv = {
    total: 100,
    payments: [
      { id: "a", nominal: 80 },
      { id: "b", nominal: 50 }
    ]
  };
  assert.equal(L.calc(inv).sisa, 0);
  assert.equal(L.payRoom(inv, "b"), 20);
  assert.equal(L.validatePayment(inv, 20, "b").ok, true);
  assert.equal(L.validatePayment(inv, 50, "b").ok, false);
  assert.equal(L.validatePayment(inv, 1, null).ok, false);
});

test("tanggal default WIB tidak mundur antara 00.00 dan 07.00", () => {
  const at = (day, hh, mm) => new Date(`${day}T${hh}:${mm}:00+07:00`);
  for (const clock of [["00", "00"], ["00", "30"], ["03", "15"], ["06", "59"]]) {
    const when = at("2026-12-17", clock[0], clock[1]);
    assert.equal(L.today(when), "2026-12-17", clock.join(":"));
    assert.equal(when.toISOString().slice(0, 10), "2026-12-16");
  }
  assert.equal(L.today(at("2026-12-17", "07", "00")), "2026-12-17");
  assert.equal(L.today(at("2026-12-17", "23", "30")), "2026-12-17");
  assert.equal(L.monthKey(at("2026-01-01", "02", "00")), "2026-01");
  assert.equal(new Date("2026-01-01T02:00:00+07:00").toISOString().slice(0, 7), "2025-12");
});

test("CSV memuat biaya, jasa pasang, dan margin bersih", () => {
  const csv = L.csvFor([{
    inv: 'INV/2026/0109/BNSM/0249',
    tanggal: "2026-09-01",
    bulan: "2026-09",
    customer: 'Ibu "Evelyn"',
    total: 10000000,
    po: 4000000,
    biaya_kirim: 150000,
    biaya_lain: null,
    jasa_pasang: 500000,
    catatan: "catatan",
    payments: [{ nominal: 2000000 }]
  }]);
  const [head, row] = csv.split("\r\n");
  assert.match(head, /Biaya Kirim/);
  assert.match(head, /Biaya Lain/);
  assert.match(head, /Jasa Pasang/);
  assert.match(head, /Margin Bersih/);
  assert.equal(head.split(",").length, L.CSV_HEAD.length);
  assert.match(row, /150000/);
  assert.match(row, /500000/);
  assert.match(row, /5350000/);
  assert.match(row, /Ibu ""Evelyn""/);
  assert.match(row, /Baru DP/);
});
