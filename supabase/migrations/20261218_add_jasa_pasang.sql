-- Capo Invoice: biaya kirim, biaya lain-lain, dan jasa pasang.
-- Dokumentasi skema. Aman dijalankan ulang.
-- Tidak menghapus invoice atau pembayaran. Nilai yang sudah terisi tidak diubah.
-- Hanya NULL yang diisi 0, supaya selaras dengan tampilan (kosong = 0).
--
-- Produksi (project hxqmbkmznjdglloptnor) sudah punya ketiga kolom ini:
--   biaya_kirim  numeric(15,2)
--   biaya_lain   numeric(15,2)
--   jasa_pasang  numeric(15,2) default 0 not null
-- Menjalankan berkas ini di sana hanya menambahkan default, batasan, dan komentar
-- yang belum ada. Tidak perlu dijalankan lagi jika skema sudah lengkap.

begin;

alter table public.invoices
  add column if not exists biaya_kirim numeric(15,2) default 0;

alter table public.invoices
  add column if not exists biaya_lain numeric(15,2) default 0;

alter table public.invoices
  add column if not exists jasa_pasang numeric(15,2) default 0;

alter table public.invoices alter column biaya_kirim set default 0;
alter table public.invoices alter column biaya_lain set default 0;
alter table public.invoices alter column jasa_pasang set default 0;

update public.invoices set biaya_kirim = 0 where biaya_kirim is null;
update public.invoices set biaya_lain = 0 where biaya_lain is null;
update public.invoices set jasa_pasang = 0 where jasa_pasang is null;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'invoices'
      and column_name = 'biaya_kirim' and is_nullable = 'YES'
  ) then
    alter table public.invoices alter column biaya_kirim set not null;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'invoices'
      and column_name = 'biaya_lain' and is_nullable = 'YES'
  ) then
    alter table public.invoices alter column biaya_lain set not null;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'invoices'
      and column_name = 'jasa_pasang' and is_nullable = 'YES'
  ) then
    alter table public.invoices alter column jasa_pasang set not null;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'invoices_biaya_kirim_nonneg'
      and conrelid = 'public.invoices'::regclass
  ) then
    alter table public.invoices
      add constraint invoices_biaya_kirim_nonneg check (biaya_kirim >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'invoices_biaya_lain_nonneg'
      and conrelid = 'public.invoices'::regclass
  ) then
    alter table public.invoices
      add constraint invoices_biaya_lain_nonneg check (biaya_lain >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'invoices_jasa_pasang_nonneg'
      and conrelid = 'public.invoices'::regclass
  ) then
    alter table public.invoices
      add constraint invoices_jasa_pasang_nonneg check (jasa_pasang >= 0);
  end if;
end $$;

comment on column public.invoices.biaya_kirim is
  'Biaya kirim (Rp). Mengurangi margin bersih. Kosong dibaca sebagai 0.';
comment on column public.invoices.biaya_lain is
  'Biaya lain-lain (Rp). Mengurangi margin bersih. Kosong dibaca sebagai 0.';
comment on column public.invoices.jasa_pasang is
  'Jasa pasang (Rp). Mengurangi margin bersih dan direkap per bulan. Default 0.';

commit;
