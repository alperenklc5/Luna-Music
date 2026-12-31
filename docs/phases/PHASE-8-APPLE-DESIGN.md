# PHASE 8 — Apple Design UI Enhancement

> **Referans:** Cider (Apple Music masaustü istemcisi)  
> **Skill Zinciri:** `apple-design` → `emil-design-eng` → `impeccable` → `output-skill`  
> **Durum:** Planlandı  

---

## Hedef

Luna Music'in mevcut UI'ını Cider seviyesine çıkarmak. Apple Design felsefesi: spring motion, translucent materials, generous spacing, invisible details. Mor accent (#7C5CFF) korunacak.

**3 Cider referans ekran görüntüsü** `docs/phases/` klasöründe:
1. `Ekran görüntüsü 2026-07-20 191509.png` — Home View + Lyrics paneli
2. `Ekran görüntüsü 2026-07-20 191547.png` — Album Detail (yan yana art + meta)
3. `Ekran görüntüsü 2026-07-20 191604.png` — Fullscreen Now Playing (sinematik)

---

## Phase 8.1: Typography & Spacing Overhaul

**Etki:** Yüksek | **Tip:** CSS-Only | **Risk:** Sıfır

### tokens.css

```
Yeni token'lar:
  --luna-text-4xl-size:      48px
  --luna-text-4xl-lh:        1.05
  --luna-text-4xl-ls:        -0.035em
  --luna-space-14:           56px
  --luna-ease-spring-soft:   cubic-bezier(0.22, 1.2, 0.36, 1)
```

### MainContent.css

| Selector | Eski | Yeni | Neden |
|----------|------|------|-------|
| `.main-content` padding | `32px 40px` | `40px 48px` | Daha fazla nefes alanı |
| `.main-content__greeting` font-size | `40px` | `48px` | Apple display typography |
| `.main-content__greeting` font-weight | `600` | `700` | Daha bold, daha etkili |
| `.main-content__greeting` letter-spacing | `-0.025em` | `-0.035em` | Tighter tracking |
| `.main-content__section` margin-bottom | `40px` | `56px` | Section'lar arası boşluk |
| `.main-content__section-title` font-size | `16px` | `20px` | Başlıklar daha belirgin |

### Sidebar.css

| Selector | Eski | Yeni |
|----------|------|------|
| `.sidebar` padding | `16px 12px` | `20px 16px` |
| `.sidebar__nav-item` height | `40px` | `44px` |
| `.sidebar__playlist-item` height | `32px` | `36px` |
| Section header margin-top | `24px` | `32px` |

---

## Phase 8.2: Album Detail View Redesign

**Etki:** Cok Yüksek | **Tip:** Component + CSS | **Risk:** Orta

### Mevcut Layout (kaldırılacak)

```
browse-detail__hero (full-width)
├── browse-detail__art-wrap (16:9 rectangle, aspect-ratio)
├── browse-detail__overlay (gradient + title + buttons overlaid on art)
```

### Yeni Layout (Cider tarzı yan yana)

```
browse-detail__hero-row (flex, gap: 32px, align-items: flex-start)
├── browse-detail__art-square
│   └── img (220×220, border-radius: 20px, box-shadow: 0 12px 40px rgba(0,0,0,0.45))
└── browse-detail__meta (flex-column, justify: center)
    ├── h1.browse-detail__title (28px, font-weight: 700, letter-spacing: -0.02em)
    ├── .browse-detail__artist-row (flex, gap: 8px, align-items: center)
    │   ├── artist avatar (24×24 circle, fallback: colored initial)
    │   ├── artist name (16px, font-weight: 500)
    │   └── type badge ("ALBUM" veya "PLAYLIST", 10px, uppercase, tertiary)
    ├── .browse-detail__meta-line (13px, tertiary, "Electronic · 2024 · 12 tracks")
    └── .browse-detail__btn-row (flex, gap: 12px, margin-top: 20px)
        ├── Play pill (accent bg, white text, radius-full, padding: 10px 24px)
        └── Shuffle pill (rgba(255,255,255,0.08) bg, border, radius-full)
```

### CSS Değerleri

```css
.browse-detail__art-square {
  width: 220px;
  height: 220px;
  border-radius: var(--luna-radius-xl);     /* 20px */
  object-fit: cover;
  flex-shrink: 0;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45);
}

.browse-detail__play-btn {
  background: var(--luna-accent);
  color: #ffffff;
  border-radius: var(--luna-radius-full);
  padding: 10px 24px;
  font-weight: 600;
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 8px;
  transition: background 150ms, transform 150ms;
}

.browse-detail__play-btn:hover {
  background: var(--luna-accent-hover);
  transform: scale(1.03);
}

.browse-detail__shuffle-btn {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: var(--luna-text-primary);
  border-radius: var(--luna-radius-full);
  padding: 10px 24px;
  font-weight: 600;
  font-size: 14px;
}
```

### Koşullu Layout

- `detail.type === 'album'` → yan yana layout (yeni)
- `detail.type === 'playlist'` → playlist'lerin cover'ları geniş olabilir, aynı layout kullanılacak ama art boyutu adaptive olabilir

### Track Row İyileştirme

- Hover'da sol kenar accent bar: `border-left: 2px solid var(--luna-accent)`
- Track numarası ve play ikonu arasında hover toggle (numara → play icon)

---

## Phase 8.3: Lyrics Panel Polish

**Etki:** Orta-Yüksek | **Tip:** CSS + Minor TSX | **Risk:** Düşük

### LyricsPanel.css Değişiklikleri

| Özellik | Eski | Yeni |
|---------|------|------|
| Background | `var(--luna-bg-elevated)` (#14141C opaque) | `rgba(20, 20, 28, 0.55)` + `backdrop-filter: blur(40px) saturate(160%)` |
| Border-left | `rgba(255,255,255,0.06)` | `rgba(255,255,255,0.04)` |
| Line font-size | `15px` | `18px` |
| Line font-family | body (Inter) | display (Instrument Sans) |
| Line color | `var(--luna-text-secondary)` (#A0A0B0) | `rgba(255, 255, 255, 0.28)` |
| Active line font-size | `18px` | `22px` |
| Active line font-weight | `600` | `700` |
| Active line transform | `scale(1.02)` | `none` (Apple size değiştirir, scale yapmaz) |
| Active line color | `var(--luna-text-primary)` | `#ffffff` |
| Past line color | `var(--luna-text-tertiary)` (#6B6B7D) | `rgba(255, 255, 255, 0.18)` |
| Text-align | `center` | `left` + `padding-left: 16px` |

### Yeni CSS Eklemeleri

```css
/* Scroll area fade mask — üst ve alt kenar yumuşak geçiş */
.lyrics-panel__content {
  mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    black 8%,
    black 90%,
    transparent 100%
  );
  -webkit-mask-image: /* aynısı */;
}
```

### LyricsPanel.tsx Değişiklikleri

- Active satır güncelleme: 1000ms IPC tick → local 250ms interval (NowPlayingFS pattern'ından kopyala)
- `nowPlayingRef` + `setInterval(250)` ile daha akıcı lyrics scroll

---

## Phase 8.4: Fullscreen Now Playing Immersion

**Etki:** Orta | **Tip:** CSS-Ağırlıklı | **Risk:** Düşük

### NowPlayingFS.css Değişiklikleri

| Özellik | Eski | Yeni | Neden |
|---------|------|------|-------|
| `.npfs__bg-blur` filter | `blur(60px) saturate(140%)` | `blur(80px) saturate(180%) brightness(0.7)` | Daha yoğun renk |
| `.npfs__overlay` background | `rgba(0,0,0,0.72)` | `rgba(0,0,0,0.50)` | Renk daha belirgin |
| `.npfs__center-art` max-width | `340px` | `400px` | Art daha büyük |
| Controls hidden art max-width | `380px` | `440px` | Art "nefes alır" |
| Lyrics satır font-size | `26px` | `30px` | Daha immersive |
| Active lyrics font-size | `28px` | `34px` | Daha büyük, daha bold |

### Yeni CSS Eklemeleri

```css
/* Art giriş animasyonu — layered reveal */
@keyframes npfs-art-in {
  from { opacity: 0; transform: scale(0.92); }
  to   { opacity: 1; transform: scale(1); }
}
.npfs__center-art {
  animation: npfs-art-in 600ms var(--luna-ease-decelerate) 120ms both;
}

/* Vignette efekti — kenarlar derinlik kazanır */
.npfs::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 3;
  background: radial-gradient(ellipse, transparent 50%, rgba(0,0,0,0.4) 100%);
  pointer-events: none;
}
```

### NowPlayingFS.tsx Değişiklikleri

Yeni keyboard shortcuts:
- `Space` → play/pause
- `L` → lyrics toggle
- `Q` → queue toggle

---

## Phase 8.5: PlayerBar & Sidebar Micro-Interactions

**Etki:** Detay (polish) | **Tip:** CSS + Minor TSX | **Risk:** Düşük

### PlayerBar.css

```css
/* Progress fill glow — çalarken "alive" hissiyatı */
.player-bar__progress-fill {
  box-shadow: 0 0 8px 2px rgba(255, 255, 255, 0.15);
}
.player-bar__progress:hover .player-bar__progress-fill {
  box-shadow: 0 0 8px 2px var(--luna-accent-glow);
}

/* Album art breathing shadow — çalarken subtle nefes */
@keyframes pb-art-breathe {
  0%, 100% { box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
  50%      { box-shadow: 0 4px 16px rgba(0,0,0,0.45); }
}
.luna-app--playing .player-bar__album-art {
  animation: pb-art-breathe 6s ease-in-out infinite;
}

/* Play button spring */
.player-bar__play-btn {
  transition: transform 300ms var(--luna-ease-spring-soft);
}
```

### Sidebar.css

```css
/* Active nav bar spring animasyonu */
@keyframes sidebar-bar-in {
  from { height: 0; opacity: 0; }
  to   { height: 20px; opacity: 1; }
}
.sidebar__nav-item--active::before {
  animation: sidebar-bar-in 300ms var(--luna-ease-spring-soft);
}
```

### App.tsx

```tsx
// Root div'e playing state class'ı
<div className={`luna-app ${nowPlaying?.isPlaying ? 'luna-app--playing' : ''}`}>
```

### global.css

```css
/* Müzik çalarken ambient gradient daha canlı */
.luna-app--playing .luna-ambient-gradient {
  opacity: 0.7;
}
```

---

## Dosya Değişiklik Matrisi

| Dosya | 8.1 | 8.2 | 8.3 | 8.4 | 8.5 |
|-------|-----|-----|-----|-----|-----|
| `src/renderer/styles/tokens.css` | ✏️ | | | | |
| `src/renderer/styles/global.css` | | | | | ✏️ |
| `src/renderer/App.tsx` | | | | | ✏️ |
| `src/renderer/components/MainContent/MainContent.css` | ✏️ | ✏️ | | | |
| `src/renderer/components/MainContent/MainContent.tsx` | | ✏️ | | | |
| `src/renderer/components/Sidebar/Sidebar.css` | ✏️ | | | | ✏️ |
| `src/renderer/components/LyricsPanel/LyricsPanel.css` | | | ✏️ | | |
| `src/renderer/components/LyricsPanel/LyricsPanel.tsx` | | | ✏️ | | |
| `src/renderer/components/NowPlayingFS/NowPlayingFS.css` | | | | ✏️ | |
| `src/renderer/components/NowPlayingFS/NowPlayingFS.tsx` | | | | ✏️ | |
| `src/renderer/components/PlayerBar/PlayerBar.css` | | | | | ✏️ |

---

## Doğrulama Kontrol Listesi

Her sub-phase sonunda:

- [ ] `npm run build` hatasız tamamlanıyor
- [ ] Uygulama `npm run dev` ile başlıyor
- [ ] Önceki işlevsellik bozulmadı (play/pause, skip, queue, search, lyrics)

### Phase 8.1 Testleri
- [ ] Home sayfasında greeting daha büyük ve bold
- [ ] Section'lar arası boşluk artmış
- [ ] Sidebar item'ları daha rahat

### Phase 8.2 Testleri
- [ ] Albüm açınca yan yana layout (art sol, meta sağ)
- [ ] Play/Shuffle butonları pill şeklinde, accent renkte
- [ ] Track hover'da sol kenar accent bar

### Phase 8.3 Testleri
- [ ] Lyrics paneli translucent (arka plan görünüyor)
- [ ] Active satır büyük ve bold, diğerleri soluk
- [ ] Scroll yumuşak (250ms interval)
- [ ] Üst/alt fade mask görünüyor

### Phase 8.4 Testleri
- [ ] Fullscreen'de renkler daha yoğun
- [ ] Art daha büyük, giriş animasyonu var
- [ ] Vignette kenar efekti
- [ ] Space/L/Q kısayolları çalışıyor

### Phase 8.5 Testleri
- [ ] Progress bar çalarken hafif glow
- [ ] Album art çalarken breathing shadow
- [ ] Ambient gradient çalarken daha canlı

---

## Notlar

- **Bağımlılık yok:** Hiçbir yeni npm paketi gerekmiyor. Tüm değişiklikler mevcut CSS + React ile yapılacak.
- **Spring animasyonlar:** CSS `cubic-bezier` ile yapılacak, framer-motion veya react-spring eklenmeyecek.
- **Koşullu layout:** Album detail redesign hem `album` hem `playlist` tipleri için çalışmalı.
- **Performans:** `backdrop-filter` büyük scrollable alanlarda performans sorunu yaratabilir. Gerekirse sadece header'a uygulanıp scroll area'ya opaque bg verilebilir.
- **Reduced motion:** Yeni animasyonlar `prefers-reduced-motion: reduce` medya sorgusuna uymalı.
