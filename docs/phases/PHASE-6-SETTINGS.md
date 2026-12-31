# PHASE 6 — Ayarlar, Kısayollar & Konfigürasyon

## Amaç
Kullanıcı ayarları penceresi, klavye kısayolları yönetimi ve tüm konfigürasyonun merkezi yönetimi.

## Kullanılacak Skill'ler
- `soft-skill` → Premium ayarlar UI
- `impeccable` → Form ve toggle tasarımı
- `output-skill` → Tam kod çıktısı

## Ön Koşul
- Phase 0-5 tamamlanmış

## Görevler

### 1. Ayar Deposu (electron-store)
```bash
npm install electron-store
```

`src/main/store.ts`:
```typescript
interface LunaSettings {
  general: {
    startWithWindows: boolean;      // default: false
    startMinimized: boolean;        // default: false
    closeToTray: boolean;           // default: true
    language: 'tr' | 'en';         // default: 'en'
  };
  appearance: {
    theme: 'dark' | 'light';       // default: 'dark' (light sonra eklenebilir)
    accentColor: string;           // default: '#7B68EE'
    dynamicColors: boolean;        // default: false (albüm rengine göre)
    customCSS: string;             // default: '' (ileri kullanıcılar için)
  };
  playback: {
    notifications: boolean;         // default: true
    notificationStyle: 'native' | 'custom'; // default: 'native'
  };
  discord: {
    enabled: boolean;              // default: false
    applicationId: string;         // default: ''
    showTimestamp: boolean;        // default: true
    showButtons: boolean;         // default: true
  };
  shortcuts: {
    playPause: string;            // default: 'MediaPlayPause'
    next: string;                 // default: 'MediaNextTrack'
    previous: string;             // default: 'MediaPreviousTrack'
    toggleMiniPlayer: string;     // default: 'Ctrl+M'
    volumeUp: string;             // default: 'Ctrl+Up'
    volumeDown: string;           // default: 'Ctrl+Down'
    toggleMute: string;           // default: 'Ctrl+Shift+M'
    showApp: string;              // default: 'Ctrl+Shift+L'
  };
  miniPlayer: {
    position: { x: number; y: number } | null; // null = default position
    opacity: number;              // default: 1.0
  };
  window: {
    width: number;
    height: number;
    x: number | null;
    y: number | null;
    isMaximized: boolean;
  };
}
```

### 2. Ayarlar Penceresi
Yeni bir `BrowserWindow` — veya ana pencerede bir overlay/modal olarak.

**Öneri:** Modal overlay daha modern ve Cider-like. Ana pencerenin üstünde blur arka planlı bir panel.

Ayarlar UI yapısı:
```
┌──────────────────────────────────────────────┐
│  ⚙️ Settings                           ✕    │
│ ─────────────────────────────────────────── │
│                                              │
│  [General]  [Appearance]  [Playback]         │
│  [Discord]  [Shortcuts]   [About]            │
│                                              │
│  ┌────────────────────────────────────────┐  │
│  │ Start with Windows          [toggle]   │  │
│  │ Start minimized             [toggle]   │  │
│  │ Close to tray               [toggle]   │  │
│  └────────────────────────────────────────┘  │
│                                              │
└──────────────────────────────────────────────┘
```

Tab'lar:
1. **General:** Başlangıç ayarları, dil
2. **Appearance:** Tema, accent rengi (color picker), özel CSS
3. **Playback:** Bildirimler, bildirim stili
4. **Discord:** Etkinleştir/devre dışı, Application ID, gösterim ayarları
5. **Shortcuts:** Tüm kısayollar (editable, shortcut recorder)
6. **About:** Versiyon, GitHub linki, lisans, kredi

### 3. Ayarlar UI Komponentleri
Luna tasarım diline uygun komponentler:

- **Toggle Switch:** iOS-style, smooth transition, accent rengi
- **Color Picker:** Önceden tanımlı renkler + custom hex input
- **Shortcut Recorder:** Input'a tıkla → tuş kombinasyonu yakala → kaydet
- **Section Headers:** Subtle, uppercase, secondary renk
- **Input Fields:** Rounded, border on focus (accent glow)

### 4. Kısayol Yönetimi
`src/main/shortcuts.ts`:

- Uygulama başlatıldığında `electron-store`'dan kısayolları oku
- `globalShortcut.register()` ile kaydet
- Ayarlar değiştiğinde eski kısayolu kaldır, yenisini kaydet
- Çakışma kontrolü yap (aynı tuş iki yere atanmış mı?)

### 5. Ayarlar IPC
```typescript
// Main → Renderer
ipcMain.handle('get-settings', () => store.store);
ipcMain.handle('get-setting', (_, key: string) => store.get(key));

// Renderer → Main
ipcMain.handle('set-setting', (_, key: string, value: any) => {
  store.set(key, value);
  // İlgili modülü güncelle (discord, shortcuts, vb.)
  applySettingChange(key, value);
});

ipcMain.handle('reset-settings', () => {
  store.clear();
  // Tüm modülleri varsayılanlara döndür
});
```

### 6. Ayar Değişikliklerinin Anlık Uygulanması
Her ayar değiştiğinde ilgili modülü hemen güncelle:
- Discord toggle → Discord RPC başlat/durdur
- Accent color → CSS variable güncelle
- Shortcut → globalShortcut güncelle
- Close to tray → Window close davranışı güncelle
- Start with Windows → `app.setLoginItemSettings` güncelle

### 7. Pencere Durumu Hatırlama
- Uygulama kapanırken pencere boyutu ve pozisyonunu kaydet
- Açılırken geri yükle
- Maximize durumunu da kaydet/yükle

## Başarı Kriterleri
- [ ] Ayarlar penceresi/modal açılıyor
- [ ] Tüm ayarlar kaydediliyor ve yeniden başlatmada korunuyor
- [ ] Toggle'lar ve input'lar çalışıyor
- [ ] Kısayollar değiştirilebiliyor
- [ ] Ayar değişiklikleri anlık uygulanıyor
- [ ] Pencere durumu hatırlanıyor
- [ ] UI Luna tasarım diline uygun

## Notlar
- `electron-store` otomatik olarak `%APPDATA%/luna-music/config.json`'a kayıt yapar
- Ayarlar penceresi için ayrı bir React entry point oluşturabilirsin
- Settings modal tercih edilirse, overlay animation ekle (fade + slide up)
- Custom CSS textarea'sı ileri kullanıcılar için — YouTube Music'e ek CSS enjekte eder
