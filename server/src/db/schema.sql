-- Bircil Finans Yönetimi — PostgreSQL şeması
-- Para birimi: TL kuruş → BIGINT tamsayı. Örn 12.345,67 TL = 1234567.
-- Tarihler tarih saat (timestamptz); işlem günü ayrı DATE olarak tutulur.

BEGIN;

-- Genişletmeler (pgcrypto gen_uuid için)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-----------------------------------------------------------------------------
-- 1. KULLANICILAR & ROLLER
-----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('admin', 'staff', 'readonly');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          user_role NOT NULL DEFAULT 'staff',
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  ip         TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Audit log: her ekleme/değiştirme/silme (append-only, rol sahipleri)
CREATE TABLE IF NOT EXISTS audit_log (
  id         BIGSERIAL PRIMARY KEY,
  actor_id   UUID REFERENCES users(id),
  action     TEXT NOT NULL,              -- create|update|delete|login|classify|approve
  entity     TEXT NOT NULL,              -- 'transaction' | 'account' ...
  entity_id  TEXT,
  before     JSONB,
  after      JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

-----------------------------------------------------------------------------
-- 2. HESAPLAR (bankalar)
-----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE account_type AS ENUM ('vadesiz', 'pos_bloke');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS accounts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code            TEXT UNIQUE,            -- örn '6297047', '25876188'
  bank            TEXT NOT NULL,          -- Garanti, Denizbank, TEB...
  branch          TEXT,
  iban            TEXT,
  account_type    account_type NOT NULL DEFAULT 'vadesiz',
  opening_balance BIGINT NOT NULL DEFAULT 0,   -- kuruş
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-----------------------------------------------------------------------------
-- 3. KONTAKLAR (kişi / firma / tedarikçi / çalışan)
-----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE contact_type AS ENUM ('person', 'firm', 'supplier', 'employee');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS contacts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type        contact_type NOT NULL DEFAULT 'person',
  name        TEXT NOT NULL,
  normalized  TEXT,                       -- ad soyad büyük/tiroineksiz eşleşme anahtarı
  iban        TEXT,
  note        TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contacts_norm ON contacts(normalized);

-----------------------------------------------------------------------------
-- 4. BANK HAREKETLERİ (transactions)
-----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE txn_kind AS ENUM ('debit', 'credit', 'transfer');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE txn_class AS ENUM (
    'maaş', 'tedarik', 'vergi', 'müşteri_tahsilat', 'iç_aktarım',
    'nakit', 'kart_ödeme', 'kişisel_şüpheli', 'bilinmeyen', 'diğer'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS transactions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    UUID NOT NULL REFERENCES accounts(id),
  contact_id    UUID REFERENCES contacts(id),
  entry_date    DATE NOT NULL,             -- işlem/belge günü
  post_date     DATE,                      -- takas günü (POS)
  description   TEXT,                      -- bankadaki açıklama
  amount        BIGINT NOT NULL,           -- mutlak tutar, kuruş
  kind          txn_kind NOT NULL,         -- debit=çıkış, credit=giriş
  class         txn_class NOT NULL DEFAULT 'bilinmeyen',
  balance_after BIGINT,                    -- kayıttaki bakiye
  note          TEXT,                      -- kullanıcı açıklaması
  belge_id      UUID,                      -- belge dosyası FK (aşağıda)
  suspicious    BOOLEAN NOT NULL DEFAULT FALSE,
  pending       BOOLEAN NOT NULL DEFAULT FALSE, -- açıklama/belge bekliyor
  source_file   TEXT,                      -- hangi dosyadan geldi
  raw           JSONB,                     -- ham satır (ayrıştırıcıdan)
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  imported_by   UUID REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account_id, entry_date);
CREATE INDEX IF NOT EXISTS idx_tx_contact ON transactions(contact_id);
CREATE INDEX IF NOT EXISTS idx_tx_class ON transactions(class);
CREATE INDEX IF NOT EXISTS idx_tx_susp ON transactions(suspicious);
CREATE INDEX IF NOT EXISTS idx_tx_pending ON transactions(pending);

-- Fonksiyon: updated_at otomatik güncelleme
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tx_updated ON transactions;
CREATE TRIGGER trg_tx_updated BEFORE UPDATE ON transactions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-----------------------------------------------------------------------------
-- 5. BELGELER (dekont PDF, fatura, adisyon görseli)
-----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS belgeler (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity     TEXT NOT NULL,               -- 'transaction' | 'adisyon' | 'gider' | 'bankad' | 'diger' ...
  entity_id  UUID,                        -- null olabilir (toplu import için)
  filename   TEXT NOT NULL,               -- orijinal ad
  stored     TEXT NOT NULL,               -- sunucu yolu / depolama anahtarı
  mime       TEXT,
  size       BIGINT,
  note       TEXT,
  ay_str     TEXT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  uploaded_by UUID REFERENCES users(id)
);
-- mevcut tablolara eksik kolon ekle
ALTER TABLE belgeler ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE belgeler ADD COLUMN IF NOT EXISTS ay_str TEXT;
CREATE INDEX IF NOT EXISTS idx_belge_entity ON belgeler(entity, entity_id);

-----------------------------------------------------------------------------
-- 6. ADİSYONLAR
-----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE odeme AS ENUM ('kart', 'nakit', 'acik_hesap', 'ikram', 'cari');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS adisyonlar (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  adisyon_no    TEXT,
  masa          TEXT,
  guest_count   INT,
  tarih         DATE NOT NULL,
  odeme         odeme,
  amount        BIGINT NOT NULL,          -- tutar, kuruş
  discount      BIGINT NOT NULL DEFAULT 0, -- iskonto
  iptal         BIGINT NOT NULL DEFAULT 0, -- iptal edilen kısım
  ikram         BIGINT NOT NULL DEFAULT 0,
  garson        TEXT,
  note          TEXT,
  source        TEXT,                     -- 'manual' | 'narpos'
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  imported_by   UUID REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ads_tarih ON adisyonlar(tarih);
CREATE INDEX IF NOT EXISTS idx_ads_odeme ON adisyonlar(odeme);

-- Adisyon kalemleri (ürün adı + tutar)
CREATE TABLE IF NOT EXISTS adisyon_kalemleri (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  adisyon_id  UUID NOT NULL REFERENCES adisyonlar(id) ON DELETE CASCADE,
  urun        TEXT NOT NULL,
  adet        NUMERIC(10,3) DEFAULT 1,
  birim       TEXT,                       -- porsiyon / kg / şişe
  amount      BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ads_kalem ON adisyon_kalemleri(adisyon_id);

-----------------------------------------------------------------------------
-- 7. MUTABAKAT & UYARILAR (kaçak tespiti)
-----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reconciliation_batches (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period     DATE NOT NULL,               -- dönem başı
  kind       TEXT NOT NULL,               -- 'kart' | 'nakit' | 'cikis'
  expected   BIGINT,                      -- beklenen
  actual     BIGINT,                      -- görülen
  delta      BIGINT,
  meta       JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS uyarilar (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type        TEXT NOT NULL,              -- 'eslesme_farki' | 'belgesiz' | 'desen' ...
  severity    TEXT NOT NULL DEFAULT 'orta', -- dusuk | orta | yuksek
  ref_type    TEXT,                       -- 'transaction' | 'batch' ...
  ref_id      UUID,
  title       TEXT NOT NULL,
  detail      TEXT,
  status      TEXT NOT NULL DEFAULT 'acik', -- acik | kapatildi
  closed_by   UUID REFERENCES users(id),
  closed_at   TIMESTAMPTZ,
  due_at      TIMESTAMPTZ,                -- görev/son tarih takibi
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- NarPOS aylık satış özeti (gün sonu raporundan)
CREATE TABLE IF NOT EXISTS narpos_aylik (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ay          TEXT UNIQUE NOT NULL,        -- '2026-10'
  toplam      BIGINT NOT NULL,             -- toplam satış, kuruş
  kart        BIGINT NOT NULL,             -- kart tahsilat (adişyon), kuruş
  nakit       BIGINT NOT NULL,             -- nakit tahsilat, kuruş
  acik        BIGINT NOT NULL DEFAULT 0,
  iptal       BIGINT NOT NULL DEFAULT 0,
  indirim     BIGINT NOT NULL DEFAULT 0,
  ikram       BIGINT NOT NULL DEFAULT 0,
  adisyon     INT NOT NULL DEFAULT 0,
  kisi        INT NOT NULL DEFAULT 0,
  bas         DATE,
  bit         DATE,
  meta        JSONB,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Balıkçı operasyonu aylık raporları (restoran dışı, ayrı kanat)
CREATE TABLE IF NOT EXISTS balikci_raporlar (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ay           TEXT UNIQUE NOT NULL,        -- '2026-10'
  kart_ciro    BIGINT NOT NULL DEFAULT 0,
  nakit_ciro   BIGINT NOT NULL DEFAULT 0,
  harcamalar   BIGINT NOT NULL DEFAULT 0,
  gelen_para   BIGINT NOT NULL DEFAULT 0,
  kaynak       TEXT,                        -- 'pdf' | 'manual'
  meta         JSONB,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Kârlılık için ay bazlı malzeme tahmini (PDF raporundan; Birçil, aylık)
CREATE TABLE IF NOT EXISTS malzeme_tahmini (
  ay          TEXT PRIMARY KEY,            -- '2026-10'
  malzeme     BIGINT NOT NULL,             -- tahmini malzeme maliyeti, kuruş
  kaynak      TEXT NOT NULL DEFAULT 'pdf', -- 'pdf' | 'hesaplama'
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sabit aylık giderler (işletme sahibi bildirimi; tek satır, tüm aylar için)
CREATE TABLE IF NOT EXISTS sabit_giderler (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  personel            BIGINT NOT NULL DEFAULT 0,   -- aylık personel, kuruş
  sgk                 BIGINT NOT NULL DEFAULT 0,   -- aylık SGK, kuruş
  kira                BIGINT NOT NULL DEFAULT 0,   -- aylık kira, kuruş
  elektrik_su_gaz     BIGINT NOT NULL DEFAULT 0,   -- aylık elektrik/su/gaz, kuruş
  kdv_orani           NUMERIC(6,4) NOT NULL DEFAULT 0.10, -- satışın içindeki etkin KDV oranı (0.10 ≈ %10)
  note                TEXT,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Mevcut tablolarda eksik kolonları güvenle ekle (CREATE IF NOT EXISTS kolon eklemez)
ALTER TABLE sabit_giderler ADD COLUMN IF NOT EXISTS kdv_orani NUMERIC(6,4) NOT NULL DEFAULT 0.10;

-- belgeler.entity_id nullable (toplu import)
ALTER TABLE belgeler ALTER COLUMN entity_id DROP NOT NULL;

-- Varsayılan gider kaydı (kolonlar artık garanti)
INSERT INTO sabit_giderler(personel, sgk, kira, elektrik_su_gaz, kdv_orani, note)
VALUES (200747900, 110000000, 100000000, 26990000, 0.10, 'Birçil aylık sabit giderler (PDF raporu)')
ON CONFLICT DO NOTHING;

COMMIT;