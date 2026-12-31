# Luna Music — Product Requirements Document

**Versiyon:** 0.1.0  
**Tarih:** Temmuz 2026  
**Durum:** Aktif Geliştirme (Phase 0)

---

## 1. Ürün Tanımı

**Luna Music**, YouTube Music'in web player'ını Electron ile wrap eden, Cider benzeri premium bir masaüstü müzik uygulamasıdır.

**Slogan:** *YouTube Music, Reimagined for Desktop*

---

## 2. Problem

YouTube Music, masaüstü platformda yalnızca web tarayıcı üzerinden çalışır. Bu durum şu sorunları yaratır:

- **Sistem entegrasyonu yok:** Media key'ler çalışmaz, taskbar thumbnail controls yoktur.
- **Bildirim desteği yok:** Şarkı değişikliğinde native bildirim gelmez.
- **Arka plan çalışması sınırlı:** Tarayıcı minimize edilince sistem kaynaklarına erişim azalır.
- **Discord entegrasyonu yok:** Cider'ın Apple Music entegrasyonu gibi bir özellik eksik.
- **Mini player yok:** Küçük bir pencerede müzik kontrolü yapılamaz.
- **Tarayıcı kirliliği:** YouTube Music her zaman bir sekme işgal eder.

---

## 3. Hedef Kullanıcı

| Profil | Açıklama |
|--------|----------|
| **Birincil** | YouTube Music Premium abonesi, masaüstünde native uygulama isteyen kullanıcı |
| **İkincil** | Cider/MusicBee gibi özel müzik client'larına alışkın kullanıcılar |
| **Üçüncül** | Discord ile müzik paylaşımını seven kullanıcılar |

**Platform:** Windows (öncelik), macOS ve Linux (ilerleyen versiyonlar)

---

## 4. Rakip Analizi

| Uygulama | Platform | Artılar | Eksiler |
|----------|----------|---------|---------|
| YouTube Music Web | Tarayıcı | Resmi, güncel | Sistem entegrasyonu yok |
| Cider | Masaüstü | Mükemmel UI, Discord | Yalnızca Apple Music |
| Spotify Desktop | Masaüstü | Native | YouTube Music değil |
| youtube-music (th-ch) | Masaüstü | Open source | UI sınırlı |

**Luna'nın Farkı:** YouTube Music'e özel, Cider kalitesinde UI + sistem entegrasyonu.

---

## 5. Özellik Listesi (Phase Bazlı)

### Phase 0 — Temel İskelet
- [x] Electron + TypeScript + React kurulumu
- [x] YouTube Music yükleme (BrowserWindow.loadURL)
- [x] Özel frameless title bar (minimize/maximize/close)
- [x] User-Agent spoofing (YouTube engelleme önleme)
- [x] CSS injection (YTM native header gizleme)

### Phase 1 — Medya Kontrolü
- [ ] DOM'dan şarkı bilgisi okuma (başlık, sanatçı, albüm, kapak)
- [ ] Media Session API entegrasyonu
- [ ] Oynatma/durdurma/ileri/geri kontrolü
- [ ] Windows media keys desteği

### Phase 2 — Sistem Entegrasyonu
- [ ] System tray ikonu ve menüsü
- [ ] Pencere kapatıldığında tray'e küçülme
- [ ] Şarkı değişikliğinde native Windows bildirimi
- [ ] Arka planda çalışma (otomatik başlatma seçeneği)

### Phase 3 — Mini Player
- [ ] 300x80px küçük player penceresi
- [ ] Albüm kapağı, başlık, kontroller
- [ ] Sürüklenebilir, her zaman üstte
- [ ] Ana pencere ile toggle

### Phase 4 — Discord Rich Presence
- [ ] discord-rpc entegrasyonu
- [ ] Şarkı adı + sanatçı + albüm kapağı
- [ ] Geçen süre göstergesi
- [ ] Açma/kapama ayarı

### Phase 5 — Tasarım Devrimi
- [ ] "Moonlit Premium" design language
- [ ] Glassmorphism + backdrop blur
- [ ] Album art kaynaklı dinamik gradient
- [ ] Inter font, smooth animasyonlar
- [ ] Tam tasarım detayı: PHASE-5-UI.md

### Phase 6 — Ayarlar & Kısayollar
- [ ] Settings modal (React)
- [ ] Klavye kısayolları yönetimi
- [ ] Tüm özellikler için toggle'lar
- [ ] Ayarların disk'e kalıcı kaydı (electron-store)

### Phase 7 — Build & Release
- [ ] NSIS installer (Windows)
- [ ] Otomatik güncelleme (electron-updater)
- [ ] Kod imzalama hazırlığı
- [ ] GitHub Actions CI/CD pipeline

---

## 6. Teknik Mimari

```
YouTube Music (https://music.youtube.com)
    ↕  BrowserWindow.loadURL + CSS/JS injection
Preload Script (contextBridge API)
    ↕  ipcRenderer / ipcMain
Main Process
    ├── Tray Manager
    ├── Notification Manager
    ├── Discord RPC
    ├── Global Shortcuts
    ├── Store (electron-store)
    └── Mini Player Window
    ↕  IPC
React Renderer (Title Bar, Settings, Mini Player)
```

**Stack:**
- Runtime: Electron 31+
- Dil: TypeScript (strict mode)
- UI: React 18 (renderer process)
- Bundler: electron-vite
- Paketleme: electron-builder (NSIS)

---

## 7. Başarı Metrikleri

| Metrik | Hedef |
|--------|-------|
| İlk yükleme süresi | < 3 saniye |
| RAM kullanımı | < 200MB (idle) |
| Installer boyutu | < 120MB |
| Startup (soğuk) | < 5 saniye |
| Crash rate | < 0.1% |

---

## 8. Kapsam Dışı (v1.0)

- Çevrimdışı dinleme (YouTube Premium API'ye bağlı)
- Podcast/video desteği
- macOS ve Linux (Phase 0-7 Windows odaklı)
- Kullanıcı tarafından özelleştirilebilir tema renkleri (Phase 6'dan sonra)
- Plugin sistemi
