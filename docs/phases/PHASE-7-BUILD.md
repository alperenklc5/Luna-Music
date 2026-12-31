# PHASE 7 — Build, Paketleme & Son Polish

## Amaç
Luna Music'i dağıtılabilir bir Windows uygulamasına dönüştürmek, son hataları düzeltmek ve kalite kontrolü yapmak.

## Kullanılacak Skill'ler
- `pipeline` → Build pipeline kurulumu
- `security-scan` → Güvenlik taraması
- `cs-fullstack-review` → Son kod incelemesi
- `karpathy-check` → Kalite kontrolü
- `output-skill` → Tam kod çıktısı

## Ön Koşul
- Phase 0-6 tamamlanmış

## Görevler

### 1. Electron Builder Konfigürasyonu
`electron-builder.yml`:
```yaml
appId: com.lunamusic.app
productName: Luna Music
copyright: Copyright © 2025 Luna Music

directories:
  output: release
  buildResources: assets

win:
  target:
    - target: nsis
      arch: [x64]
  icon: assets/icons/icon.ico
  artifactName: "Luna-Music-Setup-${version}.${ext}"

nsis:
  oneClick: false
  allowToChangeInstallationDirectory: true
  installerIcon: assets/icons/icon.ico
  uninstallerIcon: assets/icons/icon.ico
  installerHeaderIcon: assets/icons/icon.ico
  createDesktopShortcut: true
  createStartMenuShortcut: true
  shortcutName: Luna Music

# Portable versiyon da oluştur
  - target: portable
    arch: [x64]
```

### 2. Uygulama İkonu
`assets/icons/` klasörüne ikonlar oluştur:
- `icon.ico` — Windows ikon (256x256, 128, 64, 48, 32, 16 boyutlarında)
- `icon.png` — 512x512 PNG
- `tray.png` — 16x16 ve 32x32 tray ikonu (basit ay sembolü)

İkon tasarımı: Ay (crescent moon) + müzik nota kombinasyonu, minimalist, mor/mavi tonlarda.

Eğer ikon oluşturamıyorsan, placeholder olarak basit bir SVG'den PNG üret.

### 3. Vite Production Build
Build scriptleri:
```json
{
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "preview": "electron-vite preview",
    "package": "electron-vite build && electron-builder",
    "package:portable": "electron-vite build && electron-builder --win portable"
  }
}
```

Build optimizasyonları:
- Tree-shaking etkin
- CSS minification
- Source map'ler production'da kapalı
- Asset'ler optimize edilmiş

### 4. Performans Optimizasyonu
- **Startup süresi:** Lazy import kullan, ağır modülleri (Discord RPC) uygulama açıldıktan sonra yükle
- **Bellek:** DevTools'u production'da devre dışı bırak
- **CSS injection:** Cache'le, her sayfa yüklemesinde dosyadan okuma
- **IPC:** Gereksiz mesajları throttle et (özellikle currentTime güncellemeleri)

### 5. Error Handling & Logging
`src/main/logger.ts`:
- `electron-log` veya basit dosya logger
- Log dosyası: `%APPDATA%/luna-music/logs/`
- Uncaught exception handler
- Unhandled rejection handler
- Kritik hataları kullanıcıya dialog ile göster

### 6. Auto Updater (Hazırlık)
GitHub Releases ile otomatik güncelleme altyapısı:
- `electron-updater` kurulumu
- `publish` config'i electron-builder'a ekle
- Güncelleme kontrol mantığı (uygulama başlatıldığında)
- Güncelleme bildirimi (dialog veya in-app notification)

Şimdilik sadece altyapıyı kur, GitHub'a push etmeden çalışmaz.

### 7. Son Kontroller

#### Security Scan (`security-scan` skill)
- Dependency vulnerability taraması: `npm audit`
- CSP (Content Security Policy) header'ları kontrol et
- `nodeIntegration: false` doğrulanmış mı?
- `contextIsolation: true` doğrulanmış mı?
- Preload script'te gereksiz API exposure var mı?

#### Code Review (`cs-fullstack-review` skill)
- Tüm dosyaları gözden geçir
- Dead code temizliği
- TypeScript strict mode hataları
- Console.log temizliği
- Error boundary'ler yerinde mi?

#### Kalite Kontrolü (`karpathy-check` skill)
- Karmaşıklık kontrolü
- Okunabilirlik
- Doğruluk

### 8. README Güncelleme
Projenin README.md'sini son haline getir:
- Proje açıklaması ve screenshot'lar
- Özellik listesi
- Kurulum talimatları
- Geliştirme talimatları (dev setup)
- Build talimatları
- Lisans
- Katkıda bulunma rehberi

## Başarı Kriterleri
- [ ] `npm run package` ile Windows installer (.exe) oluşturuluyor
- [ ] Installer'ı çalıştırınca uygulama düzgün kuruluyor
- [ ] Kurulu uygulama tüm özellikleriyle çalışıyor
- [ ] Portable versiyon oluşturuluyor
- [ ] Security scan temiz
- [ ] Code review tamamlanmış
- [ ] README güncel
- [ ] Log dosyaları düzgün oluşuyor

## Son Kontrol Listesi
```
✅ YouTube Music yükleniyor ve login çalışıyor
✅ Müzik çalınıyor
✅ Media key'ler çalışıyor
✅ System tray çalışıyor
✅ Bildirimler çalışıyor
✅ Mini player çalışıyor
✅ Discord RPC çalışıyor
✅ Ayarlar kaydediliyor
✅ Kısayollar çalışıyor
✅ UI premium görünüyor
✅ Installer çalışıyor
✅ Hata yönetimi yerinde
```
