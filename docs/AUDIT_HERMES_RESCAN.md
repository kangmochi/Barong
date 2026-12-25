# Barong — Re-Scan Menyeluruh Hermes (Read-Only)

- **Tanggal scan:** 2026-12-25 (WIB)
- **Repo:** `C:\Users\Ness\.gemini\antigravity\scratch\barong`
- **HEAD:** `8e335a7` (`security: lock seed/reset as internalMutation, ...`)
- **Live:** https://barong-nu.vercel.app
- **Mode:** Read-only — tidak ada write/patch/edit kode atau data oleh Hermes.

> **Catatan working tree:** Saat scan berjalan, `git status` menunjukkan 5 file berubah pukul 09:03 WIB:
> `convex/actions.ts`, `convex/pins.ts`, `convex/rooms.ts`, `src/components/product/url.ts`, `src/lib/ai/firecrawl.ts`.
> Perubahan tersebut bukan dibuat oleh tool Hermes dan isinya fix tambahan yang belum di-commit/deploy.
> Laporan ini membedakan status **HEAD/live** dan **working tree**.

---

## 1. Ringkasan Verdict

**Status: BELUM 100% GO untuk klaim “security & anti-false-live selesai”.**

Live/HEAD masih memiliki:

- **1 P1** — jalur `runMastraSourcing` bisa menandai produk “Verified live” tanpa sinyal harga/stok nyata.
- **2 P2** — belum ada validasi MIME/ukuran upload di server (`createRoom` HEAD/live), dan room guest tanpa `ownerId` masih editable siapa saja.
- **1 P2/P3** — data live Joglo masih menyimpan 1 URL katalog Wayfair `/sb2/` lama.
- **Beberapa P3** — vote stuffing, orphan storage screenshot, timestamp verifikasi lama di modal gagal.

Working tree lokal sudah memuat sebagian fix (MIME upload, `hasLiveSignal` workflow, pemisahan social-host filter, batch cleanup), tetapi **belum di-commit/deploy** sehingga belum terbukti di live.

Demo inti (landing, 3 demo room, halaman upload, WorkOS redirect, CSP) berjalan normal secara read-only.

---

## 2. Temuan Detail

| Prio | Temuan | Status | Bukti / Lokasi |
|---|---|---|---|
| **P1** | `runMastraSourcing` di HEAD/live memanggil `markProductVerified` tanpa mengecek `hasLiveSignal`; produk bisa mendapat `verifiedAt` dan badge “Verified live” meski `livePriceUsd`/`inStock` tidak ada. Jalur `verifyProductLive` langsung sudah aman. | **OPEN di HEAD/live**; fix ada di working tree, belum commit/deploy | `convex/actions.ts` sekitar baris 810–860 pada `HEAD`; diff lokal menambah `hasLiveSignal` |
| **P2** | `createRoom` HEAD/live menerima `imageStorageId` tanpa validasi MIME/ukuran server-side. `UploadDropzone` hanya membatasi client, sehingga validasi bisa dilewati dengan upload langsung ke storage. | **OPEN di HEAD/live**; validasi MIME/size ada di working tree | `git show HEAD:convex/rooms.ts`; diff lokal `convex/rooms.ts` |
| **P2** | Room guest memiliki `ownerId === undefined`; `canEditPins` mengizinkan siapa saja, dan `assertRoomAccess` mengizinkan room ownerless publik untuk aksi AI. Siapa pun yang tahu `roomId`/slug bisa mengubah pin/produk atau memicu AI. | **OPEN** di HEAD maupun working tree | `convex/pins.ts:29-31`, `convex/actions.ts:71-95` |
| **P2/P3** | Di HEAD, pengecekan social host tercampur di `isBlockedCategoryPage`; `isLikelyProductPage` dapat meng-override blokir sosial jika URL memiliki pola produk (`/p/`, `/products/`, dll.). Working tree sudah memisahkan `isBlockedSocialHost`. | **OPEN di HEAD/live**; fix lokal belum commit | `src/lib/ai/firecrawl.ts` bagian `isBlockedCategoryPage` vs diff lokal |
| **P3** | Data live Joglo masih menyimpan URL katalog Wayfair `/sb2/light-wood-linen-sofas...` dari sourcing lama sebelum filter diterapkan. Filter kode baru mencegah hasil baru, tetapi tidak membersihkan data lama. | **OPEN data live** | Query live `products` room `joglo-jawa-pendopo` |
| **P3** | `toggleVote` tidak memiliki rate limit; `voterKey` berasal dari client dan bisa dirotasi untuk vote stuffing. `listRoomVotes` sudah privacy-safe. | **OPEN minor** | `convex/votes.ts` |
| **P3** | `applyScanResult` / `resetDemoRooms` menghapus row `browserVerifications` tanpa menghapus blob screenshot lama di `_storage`. | **OPEN minor** | `convex/pins.ts`, `convex/seed.ts` |
| **P3** | `LiveProofModal` memakai `verification.checkedAt ?? product.verifiedAt`; setelah percobaan gagal dapat menampilkan timestamp verifikasi lama. Badge “In stock (live)” sendiri sudah dijaga. | **OPEN minor** | `src/components/studio/LiveProofModal.tsx` |

---

## 3. Verifikasi Fitur & Live (Read-Only)

| Area | Status | Hasil |
|---|---|---|
| Landing page | **PASS** | Title benar; hero `hero-bale-bali.jpg` 1344×756; logo SVG tampil; 3 kartu demo termasuk Empty Studio; tidak ada kata “dupe”, “—”, “--”, atau “Built for Build Break”; 0 console error / 0 HTTP error. |
| Bale Bali Living Pavilion | **PASS** | 3 pin, 9 produk, status `ready`, budget `$2,127 / $2,500`, gambar tampil. |
| Joglo Jawa Pendopo | **WARN** | 3 pin, 8 produk, status `ready`; ditemukan 1 URL `/sb2/` lama di data live. |
| Empty Studio Room | **PASS** | Mode `staging`, 0 pin, gambar `/images/demo-empty-room.jpg` tampil. |
| Upload page `/studio/new` | **PASS (render)** | Halaman tampil bersih; E2E upload tidak dijalankan karena mode read-only. |
| WorkOS `/sign-in` | **PASS (redirect)** | HTTP 307 ke WorkOS dengan `redirect_uri=https://barong-nu.vercel.app/callback`; halaman AuthKit “Sign in” tampil. Login penuh tidak diuji karena read-only/tanpa kredensial. |
| `/api/auth/token` | **PASS** | Guest menerima `200 {"token":null}` dengan `Cache-Control: no-store, max-age=0`. |
| CSP & headers production | **PASS** | `script-src 'self' 'unsafe-inline'` tanpa `unsafe-eval`; CSP berlaku di landing, studio, upload, sign-in, dan API token. |
| Typecheck | **PASS** | `npx tsc --noEmit --incremental false` exit 0. |
| Lint | **PASS** | `npx eslint` exit 0. |

---

## 4. Status 6 Partner Build Break

| Partner | Status | Catatan |
|---|---|---|
| **Convex** | **PASS** | Live data, query/mutation, internal mutation, rate limit, storage, dan cache berfungsi; seed/reset internal. |
| **WorkOS** | **PASS*** | Redirect production benar dan halaman AuthKit tampil; *login penuh + identitas Convex belum diuji karena read-only. |
| **Firecrawl** | **WARN** | Kode v2 search/scrape + cache + filter tersedia; masih ada celah override social host di HEAD dan data `/sb2/` lama di live. |
| **Mastra** | **WARN** | Workflow dan serialisasi error ada, typecheck lolos; jalur `runMastraSourcing` di HEAD belum anti-false-live. |
| **Sentry** | **PASS** | SDK/DSN terpasang dan bukti probe production masuk dashboard + email owner telah dikonfirmasi pengguna. |
| **Anchor Browser** | **PASS*** | Verifikasi live terakhir completed: `livePriceUsd: 99.99`, `inStock: true`, screenshot 1280×900 tersimpan; *percobaan pertama pernah timeout dan tidak ada verifikasi baru pada scan read-only ini. |

---

## 5. Security Check Ringkas

**Sudah tertutup di HEAD/live:**

- `seedDemoRooms` dan `resetDemoRooms` adalah `internalMutation`; tidak ada ekspos fungsi public di generated API.
- `generateUploadUrl` memiliki rate limit `upload_url` server-side.
- `imageUrl` room memvalidasi `/images/*` raster atau HTTPS tanpa SVG.
- `UploadDropzone` hanya menerima JPG/PNG/WebP (client-side).
- `assertRoomAccess` membatasi aksi AI pada room ber-`ownerId` hanya untuk owner/collaborator.
- `listRoomVotes` mengembalikan agregasi `counts` + `myVotedProductIds` tanpa `voterKey`/`voterName`.
- `csvCell` menetralkan newline/spasi sebelum formula `= + - @`.
- `sanitizeImageUrl` menolak protocol-relative `//host` dan `.svg` (catatan: handling `/\host` dan `.svg/` baru ada di working tree).
- CSP production tanpa `unsafe-eval`.
- Source scan tidak menemukan secret/env sensitif di file client; tidak ada `dangerouslySetInnerHTML`/`eval` di source.

**Masih perlu perhatian:**

- Guest room ownership (`ownerId` kosong) — lihat P2.
- Server-side upload MIME/size validation belum ada di HEAD/live — lihat P2.
- `toggleVote` belum dibatasi rate limit — lihat P3.

---

## 6. Rekomendasi Sebelum Submit

1. Commit dan deploy working tree yang sudah berisi fix `hasLiveSignal`, validasi MIME upload, social-host filter, dan batch cleanup.
2. Reset/cleanup data demo Joglo agar URL `/sb2/` lama hilang.
3. Putuskan dan tutup risiko guest room ownerless (guest token/owner key atau nonaktifkan edit untuk room tanpa owner).
4. Pertimbangkan rate limit vote dan pembersihan screenshot storage lama (minor).
5. Ulangi verifikasi live setelah deploy, terutama jalur `runMastraSourcing`, upload file non-gambar, dan data Joglo.
