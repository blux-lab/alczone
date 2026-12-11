# ALCATRAZ ZONE — Render Sunucu Kurulumu ve Windows (.EXE) Rehberi

## 1. Render'a Ücretsiz Yayınlama (0 TL)

1. İndirdiğiniz proje klasörünü kendi GitHub hesabınıza yeni bir (tercihen Private) repo olarak yükleyin.
2. [Render](https://render.com) hesabınıza giriş yapın ve **New + -> Blueprint** (veya **Web Service**) seçin.
3. GitHub reponuzu bağlayın. Projede hazır bulunan `render.yaml` ayarları otomatik algılanacaktır. Eğer manuel Web Service açarsanız şu ayarları kullanın:
   - **Runtime**: `Node`
   - **Build Command**: `npm install --include=dev && npm run build`
   - **Start Command**: `npm start`
   - **Environment Variables**: `NODE_ENV=production` ve `SESSION_SECRET` (rastgele uzun bir değer)
4. Yayın tamamlandığında Render size `https://alcatraz-zone-xxxx.onrender.com` benzeri bir adres verecektir.

> **Ücretsiz Plan Notu:** Render ücretsiz planı 15 dakika boyunca hiç bağlantı olmadığında sunucuyu uyku moduna alır ve geçici diskteki SQLite verilerini sıfırlayabilir. Tekrar açıldığında ilk kullanıcı kurucu hesabını yeniden oluşturabilir veya ileride kalıcı veri için Render Persistent Disk / harici ücretsiz veritabanı ekleyebilirsiniz.

## 2. Windows `.exe` Kurulum Dosyası Oluşturma ve Bağlama

Bilgisayarınızda Node.js 22+ kurulu iken proje klasöründe çalıştırın:

```bash
npm install
npm install -D electron electron-builder
npm run build
npx electron-builder --win --config electron-builder.json
```

Kurulum dosyası `release/` klasöründe oluşturulur.

Uygulamayı ilk kez açtığınızda karşınıza çıkan **Sunucuya Bağlan** ekranına Render adresinizi (`https://...onrender.com`) yapıştırıp **Kaydet ve Bağlan** butonuna basmanız yeterlidir. (Dilerseniz derlemeden önce `electron/server-config.json` dosyasına `{"serverUrl": "https://...onrender.com"}` yazarak arkadaşlarınızın hiç adres girmeden doğrudan bağlanmasını da sağlayabilirsiniz.)
