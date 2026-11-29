# Birçil Finans — iç kontrol & kaçak önleme sistemi

Birçil Turizm (balık restoranı) için mobil öncelikli, bulut tabanlı finans yönetim ve
kaçak tespit uygulaması. Bankadan çıkan her kuruşun izini sürer, satışla tahsilatı eşleştirir.

## Yapı
- `server/` — Node.js + Express + PostgreSQL API
- `web/` — React + Vite (PWA, mobil kurulabilir) ön yüz

## Gereksinimler
- Node.js ≥ 20
- PostgreSQL ≥ 15

## Kurulum (Ubuntu 24.04)
```bash
# PostgreSQL
sudo apt install -y postgresql postgresql-contrib
sudo -u postgres psql -c "CREATE USER bircil WITH PASSWORD 'degistir';"
sudo -u postgres psql -c "CREATE DATABASE bircil OWNER bircil;"

# API
cd server
cp .env.example .env          # DATABASE_URL ve JWT_SECRET'i düzenleyin
npm install
npm run migrate               # şemayı oluşturur
npm run seed                  # yönetici hesabı (admin)
npm start                     # :4000

# Ön yüz
cd web
npm install
npm run build                 # dist/ oluşur
```

## Çalıştırma (geliştirme)
```bash
# Terminal 1
cd server && npm run migrate && npm run seed && npm run dev
# Terminal 2
cd web && npm run dev         # http://localhost:5173
```

## Özellikler (çekirdek)
- Giriş + roller: `admin` (yönetici), `staff` (güvenilir çalışan), `readonly` (salt okunur)
- Audit log: her işlem kim/ne/zaman
- Hesap tanımı (banka, IBAN, tür, açılış bakiyesi)
- Bankad dekont yükleme → otomatik ayrıştırma (Excel/CSV) → önizleme → içe aktarma
- Hareket sınıflandırma + kişi eşleştirme (Bekleyen/şüpheli bayrakları)
- Adisyon (elle + NarPOS içe aktarma)
- Mutabakat & kaçak tespiti: kartlı satış↔banka, nakit takibi, şüpheli desen uyarıları

## Güvenlik notları
- Para birimi **kuruş tamsayısı** (BIGINT) — yuvarlama hatasını önler
- Yüklenen banka/NarPOS dosyası **güvenilmez veri**: yalnızca ayrıştırılır, asla komut işlenmez
- Hassas geçmiş verileri (`enriched*.json`, `master_ozet.json`) repo dışıdır (.gitignore)

## Kaçak önleme mantığı
Mutabakat motoru (`server/src/routes/reconcileRoutes.js`):
- **Kartlı satış** (adisyon) ↔ **banka kart/POS girişi**: fark > %3 şüphe
- **Nakit satış** ↔ **bankaya yatan nakit**: yatırılmayan nakit takibi
- **Şüpheli desenler:** yuvarlak+açıklamasız çıkış, onay bekleyen kayıtlar
- Her uyarı `uyarilar` tablosunda; `acik` kalır, yönetici kapatır (görev/son tarih takibi)