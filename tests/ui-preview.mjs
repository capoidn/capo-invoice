// Cek tampilan lokal tanpa login. Butuh Chrome dan playwright-core.
// NODE_PATH=/tmp/pw/node_modules node tests/ui-preview.mjs
import { createRequire } from "node:module";
import { mkdir, readFile } from "node:fs/promises";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

const base = process.env.CAPO_PREVIEW_URL || "http://127.0.0.1:8765/?preview=1";
const outDir = process.env.CAPO_ARTIFACTS || "/opt/cursor/artifacts";
const rows = [
  {
    id: "inv-evelyn",
    inv: "INV/2026/0109/BNSM/0249",
    tanggal: "2026-09-01",
    bulan: "2026-09",
    customer: "Ibu Evelyn",
    total: 10000000,
    po: 4000000,
    biaya_kirim: 150000,
    biaya_lain: 50000,
    jasa_pasang: 500000,
    catatan: "",
    payments: [{ id: "pay-evelyn", nominal: 2000000, tanggal: "2026-09-05", ket: "DP", created_at: "2026-09-05T00:00:00Z" }]
  },
  {
    id: "inv-agung",
    inv: "INV/2026/0209/BNSM/0250",
    tanggal: "2026-09-02",
    bulan: "2026-09",
    customer: "PT Agung",
    total: 1000000,
    po: 900000,
    biaya_kirim: null,
    biaya_lain: undefined,
    jasa_pasang: 200000,
    catatan: "",
    payments: []
  },
  {
    id: "inv-jason",
    inv: "INV/2026/0309/BNSM/0251",
    tanggal: "2026-10-03",
    bulan: "2026-10",
    customer: "Mr Jason",
    total: 5000000,
    po: 2000000,
    biaya_kirim: 0,
    biaya_lain: 0,
    jasa_pasang: 750000,
    catatan: "",
    payments: [{ id: "pay-jason", nominal: 5000000, tanggal: "2026-10-04", ket: "Lunas", created_at: "2026-10-04T00:00:00Z" }]
  }
];

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"]
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
const errors = [];
page.on("pageerror", err => errors.push(String(err)));
await page.addInitScript(data => { window.CAPO_PREVIEW = data; }, { month: "2026-09", rows });
await page.goto(base, { waitUntil: "networkidle" });
await page.waitForSelector("#appView:not([hidden])");

const text = await page.locator("#strip").innerText();
const low = text.toLowerCase();
assert(low.includes("total jasa pasang"), "kartu jasa pasang tidak ada");
const jasaCard = await page.locator("#strip .jasa").innerText();
assert(jasaCard.includes("Rp 700.000"), "total jasa pasang September harus Rp 700.000, dapat: " + jasaCard);
assert(jasaCard.includes("September 2026"), "cakupan jasa pasang bukan bulan terpilih: " + jasaCard);
assert(low.includes("margin bersih"), "kartu margin bersih tidak ada");
assert(text.includes("Rp 5,2 jt"), "margin bersih September harus Rp 5,2 jt");
assert(low.includes("biaya kirim") && text.includes("Rp 150.000"), "biaya kirim tidak muncul di ringkasan");
assert(low.includes("biaya lain") && text.includes("Rp 50.000"), "biaya lain tidak muncul di ringkasan");

const checks = await page.locator("#checks").innerText();
assert(checks.includes("PT Agung"), "PT Agung harus masuk perlu dicek");
assert(checks.includes("margin bersih negatif"), "margin negatif tidak masuk perlu dicek");

await page.evaluate(() => {
  const orig = URL.createObjectURL;
  URL.createObjectURL = function (blob) {
    window.__lastBlob = blob;
    return orig.call(URL, blob);
  };
});
await page.locator("#btnCsv").click();
const csv = await page.evaluate(async () => window.__lastBlob && window.__lastBlob.text());
assert(csv && csv.includes("Biaya Kirim") && csv.includes("Jasa Pasang") && csv.includes("Margin Bersih"), "header CSV kurang");
assert(csv.includes("150000") && csv.includes("500000") && csv.includes("5300000"), "baris Evelyn di CSV salah");
assert(csv.includes("-100000"), "margin negatif PT Agung tidak ada di CSV");
assert(!csv.includes("Mr Jason"), "CSV bulan September tidak boleh memuat Oktober");

await page.getByRole("button", { name: /baru dp/i }).click();
await page.locator("tr", { hasText: "Ibu Evelyn" }).click();
await page.waitForSelector("#dlgDet[open]");
const detail = await page.locator("#dCalc").innerText();
assert(detail.includes("Biaya kirim") && detail.includes("Rp 150.000"), "detail tanpa biaya kirim");
assert(detail.includes("Biaya lain-lain") && detail.includes("Rp 50.000"), "detail tanpa biaya lain");
assert(detail.includes("Jasa pasang") && detail.includes("Rp 500.000"), "detail tanpa jasa pasang");
assert(detail.includes("Margin bersih") && detail.includes("Rp 5.300.000"), "margin detail Evelyn salah");

await page.locator("[data-editpay='pay-evelyn']").click();
assert((await page.locator("#payTitle").innerText()).toLowerCase() === "edit pembayaran", "judul edit pembayaran tidak berubah");
assert((await page.locator("#payRoom").innerText()).includes("Rp 10.000.000"), "sisa edit harus mengabaikan DP lama");
await page.locator("#pAmt").fill("10000001");
await page.locator("#pAmt").blur();
assert((await page.locator("#payErr").innerText()).includes("melebihi sisa tagihan"), "nominal di atas sisa lolos");
await page.locator("#btnSavePay").click();
assert(await page.locator("#dlgDet").evaluate(el => el.open), "dialog tertutup padahal simpan ditolak");
await page.locator("#pAmt").fill("3000000");
await page.locator("#pNote").fill("DP revisi");
await page.locator("#btnSavePay").click();
await page.waitForFunction(() => document.querySelector("#dCalc")?.innerText.includes("Rp 7.000.000"));
assert((await page.locator("#dPays").innerText()).includes("Rp 3.000.000"), "nominal edit tidak tersimpan");
assert((await page.locator("#dPays").innerText()).includes("DP revisi"), "keterangan edit tidak tersimpan");

await page.locator("#btnCancelPay").waitFor({ state: "hidden" });
await page.locator("[data-editpay='pay-evelyn']").click();
await page.locator("#btnCancelPay").click();
assert((await page.locator("#payTitle").innerText()).toLowerCase() === "catat pembayaran", "batal edit tidak kembali ke mode catat");

await page.locator("[data-close]").last().click();
await page.locator("#btnNew").click();
await page.waitForSelector("#dlgInv[open]");
const today = await page.evaluate(() => window.CapoLogic.today());
assert((await page.locator("#fDate").inputValue()) === today, "tanggal default bukan hari WIB");
assert((await page.locator("#fKirim").inputValue()) === "0", "biaya kirim default bukan 0");
assert((await page.locator("#fLain").inputValue()) === "0", "biaya lain default bukan 0");
assert((await page.locator("#fPasang").inputValue()) === "0", "jasa pasang default bukan 0");
await page.locator("#fNo").fill("INV/2026/1212/BNSM/0400");
await page.locator("#fCust").fill("Ibu Tasya");
await page.locator("#fTotal").fill("1000000");
await page.locator("#fPo").fill("400000");
await page.locator("#fKirim").fill("10000");
await page.locator("#fLain").fill("20000");
await page.locator("#fPasang").fill("30000");
await page.locator("#fPasang").blur();
const calc = await page.locator("#invCalc").innerText();
assert(calc.includes("Rp 540.000"), "pratinjau margin form salah: " + calc);
await page.locator("#fKirim").fill("-1");
await page.locator("#fKirim").dispatchEvent("input");
assert((await page.locator("#invCalc").innerText()).includes("tidak boleh negatif"), "minus tidak ditolak di form");
await page.locator("#btnSaveInv").click();
assert((await page.locator("#invErr").innerText()).includes("Biaya kirim tidak boleh negatif"), "minus bisa disimpan");
await page.locator("#fKirim").fill("10000");
await page.locator("#fKirim").blur();
await page.locator("#btnSaveInv").click();
await page.waitForFunction(() => !document.querySelector("#dlgInv").open);
await page.getByRole("button", { name: /belum bayar/i }).click();
assert(await page.locator("tr", { hasText: "Ibu Tasya" }).count() > 0, "invoice baru tidak muncul");

await page.locator("#month").selectOption("__open");
const openStrip = await page.locator("#strip").innerText();
const jasaOpen = await page.locator("#strip .jasa").innerText();
assert(jasaOpen.includes("Rp 1.480.000"), "jasa pasang semua bulan salah: " + jasaOpen);
assert(jasaOpen.toLowerCase().includes("semua bulan"), "label semua bulan tidak muncul: " + jasaOpen);
assert((await page.locator("#stripNote").innerText()).includes("seluruh invoice"), "catatan mode semua piutang tidak ada");
assert(await page.locator("tr", { hasText: "Mr Jason" }).count() === 0, "invoice lunas muncul di semua piutang");

await mkdir(outDir, { recursive: true });
await page.screenshot({ path: `${outDir}/capo-desktop-semua-piutang.png`, fullPage: true });
await page.locator("#month").selectOption("2026-09");
await page.getByRole("button", { name: /baru dp/i }).click();
await page.screenshot({ path: `${outDir}/capo-desktop-september.png`, fullPage: true });
await page.locator("tr", { hasText: "Ibu Evelyn" }).click();
await page.waitForSelector("#dlgDet[open]");
await page.locator("[data-editpay='pay-evelyn']").click();
await page.screenshot({ path: `${outDir}/capo-desktop-edit-pembayaran.png` });
await page.locator("[data-close]").last().click();
await page.getByRole("button", { name: /belum bayar/i }).click();
await page.locator("tr", { hasText: "Ibu Tasya" }).click();
await page.locator("#btnEdit").click();
await page.waitForSelector("#dlgInv[open]");
await page.screenshot({ path: `${outDir}/capo-desktop-form-invoice.png` });
await page.locator("[data-close]").first().click();

await page.getByRole("button", { name: /baru dp/i }).click();
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({ path: `${outDir}/capo-mobile-september.png`, fullPage: true });
const monthBox = await page.locator("#month").boundingBox();
assert(monthBox && monthBox.width > 180, "dropdown bulan terlalu sempit di HP: " + (monthBox && monthBox.width));
const tableHidden = await page.locator("#tbl").evaluate(el => getComputedStyle(el).display === "none");
const cardsShown = await page.locator("#cards").evaluate(el => getComputedStyle(el).display !== "none");
assert(tableHidden && cardsShown, "tampilan HP masih berupa tabel lebar");
assert((await page.locator("#cards").innerText()).toLowerCase().includes("jasa pasang"), "kartu HP tidak memuat jasa pasang");
await page.locator("button.invcard", { hasText: "Ibu Evelyn" }).click();
await page.waitForSelector("#dlgDet[open]");
await page.screenshot({ path: `${outDir}/capo-mobile-detail.png` });

await page.emulateMedia({ colorScheme: "dark" });
await page.setViewportSize({ width: 1440, height: 900 });
await page.locator("[data-close]").last().click();
await page.screenshot({ path: `${outDir}/capo-desktop-gelap.png`, fullPage: false });

assert(errors.length === 0, "error JavaScript: " + errors.join("\n"));
await browser.close();
console.log("UI preview OK");
console.log(await readFile(`${outDir}/capo-desktop-september.png`).then(b => "september bytes " + b.length));
