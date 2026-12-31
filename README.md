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

## Linux

```bash
git clone https://github.com/alperenklc5/luna-music.git
cd luna-music
npm install
npm run dev              # doğrudan çalıştır
npm run package:linux    # release/ içine AppImage + .deb üretir
```

- AppImage: `chmod +x release/Luna-Music-*.AppImage` ve çalıştır (FUSE hatası verirse `--appimage-extract-and-run` ekle).
- Arch/CachyOS/Manjaro: `npm run package:arch`, ardından `sudo pacman -U release/Luna-Music-*.pacman`
- Debian/Ubuntu/Mint: `sudo apt install ./release/Luna-Music-*.deb`
- Chrome'dan cookie içe aktarma yalnızca Windows'ta çalışır; Linux'ta "Sign in" kullanın.
- Wayland'de global kısayollar (medya tuşları, Ctrl+M) ve mini player'ın konumu/üstte kalması kısıtlı olabilir.
- GNOME'da tepsi ikonu için AppIndicator eklentisi gerekir.

## Gereksinimler

- Node.js 18+
- npm 9+
- Windows 10/11 veya Linux (x64)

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
