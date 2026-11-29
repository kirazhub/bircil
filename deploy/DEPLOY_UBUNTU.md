# Ubuntu 24.04 LTS Dağıtım (Deploy) Rehberi

Bu rehber, `kirazhub/bircil` uygulamasını kendi Ubuntu VPS'inize kurmanızı sağlar.
**Root/sudo erişiminiz yoksa bu adımları yapamazsınız** — sağlayıcınızdan (örn. Hetzner)
root şifresi ya da SSH anahtarı isteyin.

## 0. Ön koşullar
- Ubuntu 24.04 LTS VPS, **en az 2 vCPU / 4 GB RAM** (öneri)
- Domain **`lollo.si`**, DNS'te **A kaydı → sunucunun IP'si**
- SSH erişimi

## 1. DNS'i ayarla (A kaydı)
Domain sağlayıcın/Cloudflare'in DNS panelinde:
```
lollo.si   A    <sunucu-IP-adresi>
```
Kayıt için DNS'in yayılması birkaç saat sürebilir.

## 2. Kod ve deploy script'i
SSH ile sunucuya bağlan (user `root` ya da sudo):
```bash
ssh root@<sunucu-IP>
```

Repoyu klonla ve deploy script'ini çalıştır:
```bash
git clone https://github.com/kirazhub/bircil.git /opt/bircil
cd /opt/bircil
bash deploy/deploy_ubuntu.sh
```
Bu script: Node 20 + PostgreSQL + nginx kurar, `.env` üretir,
migration + seed yapar, ön yüzü derler, systemd servisi ve nginx ayarlar,
günlük yedek cron'u ekler.

## 3. HTTPS (Let's Encrypt) — domain yayıldıktan sonra
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d lollo.si
```

## 4. Yönetici hesabı
`.env` içinde oluşan şifreyi öğren:
```bash
cat /opt/bircil/server/.env | grep ADMIN
```
Giriş: `http://lollo.si` (ya da IP) → kullanıcı adı e-posta, şifre `.env`'teki.

## 5. Yerel veriyi taşımak (GEÇMİŞ VERİ)
Yerinde şu anda 59 bin banka hareketi, kontaklar, mutabakat vs var. Bunları Ubuntu'ya taşımak için
yerel makinede dump al, sunucuya kopyala, aktar:
```bash
# Yerel:
pg_dump bircil | gzip > bircil_gecmis.sql.gz
scp bircil_gecmis.sql.gz root@<IP>:/tmp/

# Sunucu:
gunzip -c /tmp/bircil_gecmis.sql.gz | sudo -u postgres psql bircil
```
> Not: Bu, uygulamanın içindeki verileri (kullanıcılar dahil) kopyalar. `.env`'teki şifre
> veritabanında hash'li olduğundan geçerli kalır.

## 6. Servis durumu
```bash
sudo systemctl status bircil-api
sudo journalctl -u bircil-api -f     # canlı log
```

## 7. Güncelleme
```bash
cd /opt/bircil
sudo -u bircil git pull
cd server && sudo -u bircil npm ci && sudo -u bircil npm run migrate
cd ../web && sudo -u bircil npm ci && sudo -u bircil npm run build
sudo systemctl restart bircil-api
```