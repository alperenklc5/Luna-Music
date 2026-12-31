# Luna Music — Phase Listesi

Bu dosya tüm geliştirme phase'lerini, durumlarını ve bağlantılarını listeler.

---

| # | Phase | Dosya | Durum | Açıklama |
|---|-------|-------|-------|----------|
| 0 | Proje Kurulumu | [PHASE-0-SETUP.md](phases/PHASE-0-SETUP.md) | ✅ Tamamlandı | Electron + TS + React iskelet, YouTube Music yükleme, title bar |
| 1 | Medya Kontrolü | [PHASE-1-MEDIA.md](phases/PHASE-1-MEDIA.md) | ✅ Tamamlandı | DOM okuma, media keys, oynatma kontrolü, Windows thumbar |
| 2 | Sistem Entegrasyonu | [PHASE-2-SYSTEM.md](phases/PHASE-2-SYSTEM.md) | ⏳ Bekliyor | Tray, bildirimler, arka plan |
| 3 | Mini Player | [PHASE-3-MINIPLAYER.md](phases/PHASE-3-MINIPLAYER.md) | ⏳ Bekliyor | Kompakt oynatıcı penceresi |
| 4 | Discord Rich Presence | [PHASE-4-DISCORD.md](phases/PHASE-4-DISCORD.md) | ⏳ Bekliyor | Discord RPC entegrasyonu |
| 5 | UI Tasarım Devrimi | [PHASE-5-UI.md](phases/PHASE-5-UI.md) | ⏳ Bekliyor | Moonlit Premium design, glassmorphism, animasyonlar |
| 6 | Ayarlar & Kısayollar | [PHASE-6-SETTINGS.md](phases/PHASE-6-SETTINGS.md) | ⏳ Bekliyor | Settings modal, klavye kısayolları |
| 7 | Build & Release | [PHASE-7-BUILD.md](phases/PHASE-7-BUILD.md) | ⏳ Bekliyor | NSIS installer, auto-update, CI/CD |
| 8 | Apple Design UI | [PHASE-8-APPLE-DESIGN.md](phases/PHASE-8-APPLE-DESIGN.md) | ✅ Tamamlandı | Cider tarzı layout, typography, micro-interactions |

---

## Durum Açıklamaları

| İkon | Durum |
|------|-------|
| ✅ | Tamamlandı — çalışıyor ve test edildi |
| 🚧 | Devam ediyor — aktif geliştirme |
| ⏳ | Bekliyor — henüz başlanmadı |
| ❌ | Bloke — bağımlılık bekleniyor |

---

## Phase 0 Sonrası Kontrol Listesi

Bir sonraki phase'e geçmeden önce aşağıdakiler çalışıyor olmalı:

- [x] `npm run dev` uygulamayı açıyor
- [x] YouTube Music yükleniyor ve oynatılabiliyor
- [x] Google hesabıyla giriş yapılabiliyor
- [x] Özel title bar görünüyor (minimize/maximize/close çalışıyor)
- [x] Pencere sürüklenebiliyor
- [x] YTM'nin native header'ı gizlenmiş durumda
