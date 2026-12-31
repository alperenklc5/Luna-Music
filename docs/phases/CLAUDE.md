# CLAUDE.md — Luna Music Projesi

## Proje Tanımı
Luna Music, YouTube Music için Cider benzeri premium bir masaüstü uygulamasıdır.
Electron + TypeScript + React ile geliştirilir. YouTube Music'in web player'ını wrap edip
özel UI, media kontrol, system tray, mini player ve Discord entegrasyonu ekler.

## Teknik Stack
- **Runtime:** Electron (latest stable)
- **Dil:** TypeScript (strict mode)
- **UI:** React 18+ (renderer process)
- **Bundler:** electron-vite (Vite tabanlı)
- **Platform:** Windows (öncelik)
- **Paketleme:** electron-builder (NSIS installer)

## Tasarım Dili: "Moonlit Premium"
- Cider'ın sıcaklığı + Apple Music'in akışkanlığı
- Koyu tema, mor accent (#7B68EE), glassmorphism efektler
- Inter font ailesi, smooth transition'lar
- Detaylı tasarım bilgileri PHASE-5-UI.md'de

## Mimari
```
YouTube Music (web) ← BrowserWindow.loadURL
        ↕ (DOM okuma + CSS injection)
Preload Script (contextBridge)
        ↕ (IPC)
Main Process → Tray, Notifications, Discord, Shortcuts, Store
        ↕ (IPC)
React Renderer → Title Bar, Settings Modal, Mini Player
```

## Phase Sırası
1. PHASE-0-SETUP.md → Proje kurulumu, iskelet
2. PHASE-1-MEDIA.md → Medya kontrolü, şarkı bilgisi
3. PHASE-2-SYSTEM.md → Tray, bildirimler, arka plan
4. PHASE-3-MINIPLAYER.md → Mini player modu
5. PHASE-4-DISCORD.md → Discord Rich Presence
6. PHASE-5-UI.md → Tasarım devrimi (ana tema)
7. PHASE-6-SETTINGS.md → Ayarlar ve kısayollar
8. PHASE-7-BUILD.md → Paketleme ve son polish

## Aktif Skill Zincirleri
Bu projede şu skill zincirleri otomatik uygulanır:

| Phase | Skill Zinciri |
|-------|--------------|
| Phase 0 | `prd` → `output-skill` |
| Phase 1-4 | `output-skill` |
| Phase 5 | `soft-skill` → `apple-design` → `emil-design-eng` → `impeccable` → `output-skill` |
| Phase 6 | `soft-skill` → `impeccable` → `output-skill` |
| Phase 7 | `pipeline` → `security-scan` → `cs-fullstack-review` → `karpathy-check` → `output-skill` |

## Kritik Kurallar
1. **Tam kod yaz.** Placeholder, "// rest of code", kısaltma YASAK. `output-skill` her zaman aktif.
2. **YouTube Music'in DOM yapısı değişkendir.** Selector'lar kırılabilir. Fallback mekanizması koy.
3. **User-Agent ayarı zorunlu.** Yoksa YouTube Music çalışmaz.
4. **contextIsolation: true** her zaman. nodeIntegration: false her zaman. Güvenlik taviz vermez.
5. **CSS injection** `did-finish-load` ve `did-navigate-in-page` event'lerinde yapılmalı.
6. **Her phase sonunda** çalışma testi yap, önceki phase'lerin hâlâ çalıştığını doğrula.

## Dosya Yapısı
```
luna-music/
├── docs/                    # Dökümanlar
├── src/
│   ├── main/                # Electron main process
│   │   ├── main.ts          # Ana giriş noktası
│   │   ├── preload.ts       # YouTube Music bridge
│   │   ├── tray.ts          # System tray
│   │   ├── notifications.ts # Bildirimler
│   │   ├── discord.ts       # Discord RPC
│   │   ├── shortcuts.ts     # Kısayol yönetimi
│   │   ├── store.ts         # Ayar deposu
│   │   ├── miniPlayer.ts    # Mini player penceresi
│   │   ├── logger.ts        # Loglama
│   │   ├── ipc/             # IPC handler'lar
│   │   └── styles/          # CSS injection dosyaları
│   │       └── ytmusic-override.css
│   ├── renderer/            # React UI
│   │   ├── index.html
│   │   ├── index.tsx
│   │   ├── App.tsx
│   │   ├── components/
│   │   │   ├── TitleBar/
│   │   │   └── Settings/
│   │   └── styles/
│   ├── miniPlayer/          # Mini player renderer
│   │   ├── index.html
│   │   ├── index.ts
│   │   └── styles.css
│   └── shared/              # Paylaşılan tipler
│       └── types.ts
├── assets/
│   ├── icons/
│   └── fonts/
├── package.json
├── tsconfig.json
├── electron-builder.yml
├── CLAUDE.md
└── README.md
```

