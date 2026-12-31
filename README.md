# Luna Music

> YouTube Music, Reimagined for Desktop

Luna Music, YouTube Music için Cider benzeri premium bir masaüstü uygulamasıdır.
Electron + TypeScript + React ile geliştirilmiş, sistem entegrasyonu, mini player ve Discord Rich Presence sunar.

---

## Hızlı Başlangıç

```bash
# Bağımlılıkları kur
npm install

# Geliştirme modunda başlat
npm run dev

# Production build
npm run build

# Installer oluştur
npm run dist
```

## Gereksinimler

- Node.js 18+
- npm 9+
- Windows 10/11 (öncelikli platform)

## Proje Yapısı

```
luna-music/
├── docs/                    # Dökümanlar ve phase notları
│   ├── PRD.md               # Ürün Gereksinimleri Belgesi
│   ├── PHASES.md            # Phase listesi ve durumları
│   └── phases/              # Phase detay dosyaları
├── src/
│   ├── main/                # Electron main process
│   │   ├── main.ts          # Ana giriş noktası
│   │   ├── preload.ts       # YouTube Music ↔ Electron köprüsü
│   │   ├── ipc/             # IPC handler'lar
│   │   └── styles/          # CSS injection dosyaları
│   ├── renderer/            # React UI (title bar, settings, mini player)
│   │   ├── index.html
│   │   ├── index.tsx
│   │   ├── App.tsx
│   │   ├── components/
│   │   └── styles/
│   └── shared/              # Paylaşılan TypeScript tipleri
├── assets/                  # İkonlar, fontlar
├── electron.vite.config.ts  # electron-vite yapılandırması
├── electron-builder.yml     # Build/paketleme ayarları
└── package.json
```

## Mimari

```
YouTube Music (https://music.youtube.com)
    ↕  BrowserWindow.loadURL + CSS/JS injection
Preload Script (window.lunaAPI via contextBridge)
    ↕  IPC (ipcRenderer / ipcMain)
Main Process (Electron)
    ↕  IPC
React Renderer (Title Bar, Settings, Mini Player)
```

## Geliştirme Phase'leri

| Phase | Konu | Durum |
|-------|------|-------|
| 0 | Proje Kurulumu | ✅ |
| 1 | Medya Kontrolü | ⏳ |
| 2 | Sistem Entegrasyonu | ⏳ |
| 3 | Mini Player | ⏳ |
| 4 | Discord Rich Presence | ⏳ |
| 5 | UI Tasarım Devrimi | ⏳ |
| 6 | Ayarlar & Kısayollar | ⏳ |
| 7 | Build & Release | ⏳ |

## Lisans

MIT
